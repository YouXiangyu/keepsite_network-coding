"""Atomic field updates, operation replay, and deletion tombstones."""
import hashlib
import json
from ..state import present_ticket
from ..store import StoreError, encode, now_ms
from ..processing_repository import enqueue, cancel_current


def receipt(store, db, user_id, operation_id):
    server = db.execute("SELECT value FROM meta WHERE key='server_id'").fetchone()[0]
    return {"serverId": server, "operationId": operation_id, "committedCursor": store.require_user(db, user_id)["revision"]}


def apply(store, user_id, identifier, action, body):
    fingerprint = hashlib.sha256(encode({"action": action, "ticketId": identifier,
                                       "body": body.model_dump(exclude_unset=True)}).encode()).hexdigest()
    with store.transaction(True) as db:
        store.require_user(db, user_id)
        operation = db.execute("SELECT fingerprint FROM operations WHERE user_id=? AND id=?", (user_id, body.operationId)).fetchone()
        if operation:
            if operation[0] != fingerprint:
                raise StoreError(409, "操作标识已用于不同请求，请使用新的操作标识。")
            return receipt(store, db, user_id, body.operationId)
        stamp = now_ms()
        should_process = False
        changed_ids = body.ticketIds if action == "batch-delete" else [identifier]
        if action == "create":
            if db.execute("SELECT 1 FROM tickets WHERE user_id=? AND id=?", (user_id, identifier)).fetchone():
                raise StoreError(409, "电影票已创建或已删除，不能重复创建。")
            store.attach_asset(db, user_id, body.originalAssetId)
            fields = body.fields.model_dump()
            sources = {key: "user" if key in body.fields.model_fields_set else "empty" for key in fields}
            db.execute("INSERT INTO tickets VALUES (?,?,?,?,?,?,1,1,?,?,NULL,?)",
                       (user_id, identifier, encode(fields), encode(sources), body.originalAssetId, None, stamp, stamp, body.operationId))
            should_process = store.processing_enabled
        elif action == "update":
            row = store.ticket(db, user_id, identifier)
            if "note" in body.model_fields_set:
                saved = db.execute("SELECT note FROM ticket_notes WHERE user_id=? AND ticket_id=?",
                                   (user_id, identifier)).fetchone()
                if (saved["note"] if saved else "") != body.expectedNote:
                    raise StoreError(412, "备注已在另一台设备更新。草稿已保留，请核对后再保存。")
            fields, sources = json.loads(row["fields"]), json.loads(row["field_sources"])
            changes = body.fields.model_dump(exclude_unset=True)
            fields.update(changes)
            sources.update({key: "user" for key in changes})
            original = body.originalAssetId or row["original_asset_id"]
            if body.originalAssetId is not None:
                store.attach_asset(db, user_id, original)
            input_changed = original != row["original_asset_id"] or any(key in changes for key in ("title", "showtime"))
            if original != row["original_asset_id"]:
                for name in fields:
                    if sources[name] == "ocr" and name not in changes:
                        fields[name], sources[name] = "", "empty"
            db.execute("UPDATE tickets SET fields=?,field_sources=?,original_asset_id=?,poster_asset_id=?,version=version+1,input_version=input_version+?,updated_at=?,operation_id=? WHERE user_id=? AND id=?",
                       (encode(fields), encode(sources), original, row["poster_asset_id"], int(input_changed), stamp, body.operationId, user_id, identifier))
            if original != row["original_asset_id"]:
                store.retire_original(db, user_id, row["original_asset_id"])
            if input_changed:
                cancel_current(db, user_id, identifier)
                should_process = store.processing_enabled
        elif action in ("delete", "batch-delete"):
            # A missing or unauthorized row rolls back the whole selection.
            versions = (body.expectedVersions or {}) if action == "batch-delete" else {identifier: body.expectedVersion}
            for ticket_id in changed_ids:
                row = store.ticket(db, user_id, ticket_id)
                expected = versions.get(ticket_id)
                if expected is not None and expected != row["version"]:
                    raise StoreError(412, "电影票已在另一台设备更新，请刷新票夹后重新确认删除。")
                db.execute("UPDATE tickets SET deleted_at=?,updated_at=?,version=version+1,input_version=input_version+1,operation_id=? WHERE user_id=? AND id=?",
                           (stamp, stamp, body.operationId, user_id, ticket_id))
                db.execute("DELETE FROM ticket_notes WHERE user_id=? AND ticket_id=?", (user_id, ticket_id))
                store.retire_original(db, user_id, row["original_asset_id"])
                cancel_current(db, user_id, ticket_id)
        elif action == "process":
            store.ticket(db, user_id, identifier)
            if not store.processing_enabled:
                raise StoreError(503, store.processing_unavailable_reason or "处理服务暂不可用。")
            db.execute("UPDATE tickets SET version=version+1,updated_at=?,operation_id=? WHERE user_id=? AND id=?",
                       (stamp, body.operationId, user_id, identifier))
            should_process = True
        else:
            raise ValueError("Unknown ticket action")
        if "note" in body.model_fields_set:
            if body.note:
                db.execute("""INSERT INTO ticket_notes VALUES (?,?,?) ON CONFLICT(user_id,ticket_id)
                              DO UPDATE SET note=excluded.note""", (user_id, identifier, body.note))
            else:
                db.execute("DELETE FROM ticket_notes WHERE user_id=? AND ticket_id=?", (user_id, identifier))
        if should_process:
            enqueue(store, db, user_id, identifier)
        db.execute("INSERT INTO operations VALUES (?,?,?,?)", (user_id, body.operationId, fingerprint, stamp))
        store.ensure_sync_baseline(db, user_id)
        for ticket_id in changed_ids:
            store.bump(db, user_id)
            changed = db.execute("SELECT * FROM tickets WHERE user_id=? AND id=?", (user_id, ticket_id)).fetchone()
            store.record_ticket_change(db, user_id, present_ticket(store, db, user_id, changed))
        result = receipt(store, db, user_id, body.operationId)
    store.processing_wake()
    return result
