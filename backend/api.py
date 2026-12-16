"""HTTP adapters for authenticated movie tickets and referenced private media."""
import os
from typing import Annotated

from fastapi import FastAPI, File, Form, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from .backups import create_account_backup
from .contracts import CreateTicket, DeleteTicket, DeleteTickets, Identifier, Operation, UpdateTicket
from .media import MAX_IMAGE_BYTES, persist_image, upload_status
from .object_storage import S3ObjectStore
from .services import tickets
from .store import StoreError, now_ms


def current_user(request):
    user = getattr(request.state, "user", None)
    if not isinstance(user, dict) or not isinstance(user.get("id"), str):
        raise StoreError(401, "请先登录。")
    return user["id"]


def install_routes(app: FastAPI, store, sync_http):
    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/account/cover-preference")
    def get_cover_preference(request: Request):
        user_id = current_user(request)
        with store.transaction() as db:
            store.require_user(db, user_id)
            row = db.execute("SELECT cover_preference FROM account_preferences WHERE user_id=?", (user_id,)).fetchone()
        return {"coverPreference": row[0] if row else "poster"}

    @app.put("/api/account/cover-preference")
    def set_cover_preference(request: Request, body: dict):
        preference = body.get("coverPreference")
        if set(body) != {"coverPreference"} or preference not in ("poster", "original"):
            raise StoreError(422, "封面显示偏好无效。")
        user_id = current_user(request)
        with store.transaction(True) as db:
            store.require_user(db, user_id)
            db.execute("INSERT INTO account_preferences VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET cover_preference=excluded.cover_preference",
                       (user_id, preference))
        return {"coverPreference": preference}

    @app.get("/api/sync/snapshot")
    def snapshot(request: Request, limit: int = Query(100, ge=1, le=200), pageToken: str | None = None):
        return sync_http.snapshot(current_user(request), limit=limit, page_token=pageToken)

    @app.get("/api/sync/changes")
    def changes(request: Request, serverId: str, after: int = Query(ge=0), limit: int = Query(100, ge=1, le=200)):
        return sync_http.changes(current_user(request), serverId, after, limit=limit)

    @app.get("/api/operations/{operationId}")
    def operation_status(request: Request, operationId: Identifier):
        user_id = current_user(request)
        with store.transaction() as db:
            user = store.require_user(db, user_id)
            applied = db.execute("SELECT 1 FROM operations WHERE user_id=? AND id=?",
                                 (user_id, operationId)).fetchone() is not None
            cursor = user["revision"] if applied else None
            server = db.execute("SELECT value FROM meta WHERE key='server_id'").fetchone()[0]
        return {"serverId": server, "operationId": operationId, "applied": applied, "committedCursor": cursor}

    @app.post("/api/media")
    async def upload(request: Request, uploadId: Annotated[Identifier, Form()], file: UploadFile = File()):
        try:
            raw = await file.read(MAX_IMAGE_BYTES + 1)
            return await run_in_threadpool(persist_image, store, current_user(request), uploadId, raw)
        finally:
            await file.close()

    @app.get("/api/uploads/{uploadId}")
    def upload_detail(request: Request, uploadId: Identifier):
        return upload_status(store, current_user(request), uploadId)

    @app.get("/api/media/{asset_id}/download")
    def download(request: Request, asset_id: str):
        with store.transaction() as db:
            asset = dict(store.referenced_asset(db, current_user(request), asset_id))
        url, expires_at, transport = f"/api/media/{asset['id']}", now_ms() + 60_000, "server"
        if ("guestExpiresAt" not in request.state.user and isinstance(store.storage, S3ObjectStore)
                and os.environ.get("KEEPSITE_DIRECT_DOWNLOAD") == "1"):
            url, expires_at = store.storage.download_url(asset["object_key"])
            transport = "s3"
        return {"url": url, "expiresAt": expires_at, "transport": transport,
                "sha256": asset["id"], "size": asset["size"], "mimeType": asset["mime"]}

    @app.get("/api/media/{asset_id}")
    def media(request: Request, asset_id: str):
        with store.transaction() as db:
            asset = dict(store.referenced_asset(db, current_user(request), asset_id))
        reader = store.storage.open(asset["object_key"])
        return StreamingResponse(reader.chunks(), media_type=asset["mime"],
                                 headers={"Content-Length": str(reader.size), "Cache-Control": "no-store, private"},
                                 background=BackgroundTask(reader.close))

    @app.post("/api/tickets")
    def create(request: Request, body: CreateTicket):
        return tickets.apply(store, current_user(request), body.id, "create", body)

    @app.post("/api/tickets/batch-delete")
    def batch_delete(request: Request, body: DeleteTickets):
        return tickets.apply(store, current_user(request), None, "batch-delete", body)

    @app.patch("/api/tickets/{identifier}")
    def update(request: Request, identifier: str, body: UpdateTicket):
        return tickets.apply(store, current_user(request), identifier, "update", body)

    @app.delete("/api/tickets/{identifier}")
    def delete(request: Request, identifier: str, body: DeleteTicket):
        return tickets.apply(store, current_user(request), identifier, "delete", body)

    @app.post("/api/tickets/{identifier}/process")
    def process(request: Request, identifier: str, body: Operation):
        return tickets.apply(store, current_user(request), identifier, "process", body)

    @app.get("/api/backup")
    def backup(request: Request):
        archive = create_account_backup(store, current_user(request))
        return FileResponse(archive, media_type="application/zip", filename="keepsite-account-backup.zip",
                            background=BackgroundTask(archive.unlink, missing_ok=True))
