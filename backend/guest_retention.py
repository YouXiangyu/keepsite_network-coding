"""Expire only trial accounts while holding the same auth write lock as verified linking."""

OWNED_TABLES = (
    "ticket_processing", "processing_artifacts", "processing_jobs", "poster_sources",
    "tickets", "ticket_changes", "operations", "upload_receipts", "upload_intents",
    "asset_grants", "sync_baselines", "account_preferences",
)


def expire_guests(auth, store, limit=16):
    """Bound each pass. A crash after business commit safely replays an empty account."""
    with auth.db() as db:
        candidates = db.execute("SELECT account_id FROM guest_accounts WHERE expires<=? ORDER BY expires LIMIT ?",
                                (auth.clock(), limit)).fetchall()
    count = 0
    for candidate in candidates:
        owner = candidate["account_id"]
        with auth.db() as db:
            db.execute("BEGIN IMMEDIATE")
            guest = db.execute("""SELECT sid_hash FROM guest_accounts WHERE account_id=? AND expires<=?
                AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id=guest_accounts.account_id)
                AND NOT EXISTS (SELECT 1 FROM account_profiles WHERE account_id=guest_accounts.account_id)""",
                               (owner, auth.clock())).fetchone()
            if not guest:
                continue
            with store.transaction(True) as data:
                data.execute("""INSERT OR IGNORE INTO guest_media_cleanup
                    SELECT a.object_key FROM assets a JOIN asset_grants g ON g.asset_id=a.id WHERE g.user_id=?
                    UNION SELECT object_key FROM upload_intents WHERE user_id=?
                    UNION SELECT json_extract(descriptor,'$.path') FROM processing_artifacts WHERE user_id=?""",
                             (owner, owner, owner))
                for table in OWNED_TABLES:
                    data.execute(f"DELETE FROM {table} WHERE user_id=?", (owner,))
                data.execute("DELETE FROM users WHERE id=?", (owner,))
            sid = guest["sid_hash"]
            db.execute("DELETE FROM account_password_pending WHERE sid_hash=?", (sid,))
            db.execute("DELETE FROM account_oauth WHERE account_id=?", (owner,))
            db.execute("DELETE FROM sessions WHERE sid_hash=?", (sid,))
            db.execute("DELETE FROM guest_accounts WHERE account_id=?", (owner,))
            db.commit()
        auth._notify_revoked(sid)
        count += 1
    return count
