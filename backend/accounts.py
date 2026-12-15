"""Verified accounts start with an empty ticket wallet."""
from .guest_examples import add_examples
from .store import StoreError, now_ms


def ensure_account(store, user_id, email, name, *, guest_examples=None):
    if not isinstance(user_id, str) or not user_id or len(user_id) > 512:
        raise StoreError(401, "认证身份无效。")
    with store.transaction() as db:
        row = db.execute("SELECT email FROM users WHERE id=?", (user_id,)).fetchone()
        if row and (row["email"] or not email):
            return
    with store.transaction(True) as db:
        created = db.execute("INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)", (user_id, email, name, 0, now_ms())).rowcount
        if email:
            db.execute("UPDATE users SET email=?,name=? WHERE id=? AND email=''", (email, name, user_id))
        store.ensure_sync_baseline(db, user_id)
        if created and guest_examples is not None:
            add_examples(store, db, user_id, guest_examples)
