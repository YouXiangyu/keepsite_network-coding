"""Guest login, retention and proof-based conversion against isolated storage and signed provider fixtures."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from urllib.parse import parse_qs, urlsplit

import hashlib
import sqlite3

import pytest

from backend.guest_retention import expire_guests
from backend.guest_examples import ART, EXAMPLES
from backend.object_storage import S3ObjectStore
from account_fixtures import account_snapshot, image_bytes
from test_auth import PASSWORD
from test_account_auth import GOOGLE
from test_auth_integration import HEADERS, integrated, signing_key, login
from test_object_storage import FakeS3Client


def guest(client):
    response = client.post("/api/auth/guest", headers=HEADERS, json={})
    assert response.is_success and "HttpOnly" in response.headers["set-cookie"]
    payload = response.json()
    return payload, {**HEADERS, "X-CSRF-Token": payload["csrfToken"]}


def ticket(client, headers, name, color):
    response = client.post("/api/media", headers=headers, data={"uploadId": name},
                           files={"file": ("photo.png", image_bytes(color), "image/png")})
    assert response.is_success
    media = response.json()
    response = client.post("/api/tickets", headers=headers,
                           json={"id": name, "operationId": name, "originalAssetId": media["assetId"], "fields": {"title": name}})
    assert response.is_success
    return media


def test_only_fresh_guests_receive_six_real_independent_tickets(integrated):
    client, app, provider, _ = integrated
    trial, headers = guest(client)
    original = account_snapshot(client)
    tickets = sorted(original["tickets"], key=lambda item: -item["createdAt"])
    assert len(tickets) == 6 and original["cursor"] == 6
    assert [item["fields"]["title"] for item in tickets] == [entry[0] for entry in EXAMPLES]
    for i, record in enumerate(tickets, 1):
        asset = record["media"]["original"]
        raw = (ART / f"{i}.png").read_bytes()
        assert asset["sha256"] == hashlib.sha256(raw).hexdigest()
        assert client.get(asset["url"]).content == raw
        assert record["processing"]["status"] == "not_started"
    with app.state.store.transaction() as db:
        assert db.execute("SELECT COUNT(*) FROM tickets WHERE user_id=?", (trial["user"]["id"],)).fetchone()[0] == 6
        assert not db.execute("SELECT 1 FROM processing_jobs").fetchone()
    resumed = client.post("/api/auth/guest", headers=HEADERS, json={})
    assert resumed.json() == trial and "set-cookie" not in resumed.headers
    assert account_snapshot(client) == original
    assert client.patch("/api/tickets/" + tickets[0]["id"], headers=headers,
                        json={"note": "我的备注", "operationId": "sample-note"}).is_success
    assert client.request("DELETE", "/api/tickets/" + tickets[1]["id"], headers=headers,
                          json={"operationId": "sample-delete"}).is_success
    assert client.post("/api/auth/guest", headers=HEADERS, json={}).json() == trial
    assert client.get("/api/auth/session").json()["user"] == trial["user"]
    remaining = account_snapshot(client)["tickets"]
    assert len(remaining) == 5 and any(item.get("note") == "我的备注" for item in remaining)
    assert client.get(tickets[1]["media"]["original"]["url"]).status_code == 404
    client.cookies.clear()
    other, _ = guest(client)
    assert other["user"]["id"] != trial["user"]["id"]
    records = account_snapshot(client)["tickets"]
    assert len(records) == 6 and all("note" not in r for r in records)
    assert {r["id"] for r in records}.isdisjoint(r["id"] for r in tickets)
    client.cookies.clear()
    normal = login(client, provider, "normal")
    # A second tab may still show the guest button after a regular sign-in.
    refused = client.post("/api/auth/guest", headers=HEADERS, json={})
    assert refused.status_code == 409 and "set-cookie" not in refused.headers
    assert client.get("/api/auth/session").json()["user"] == normal["user"]
    assert account_snapshot(client)["tickets"] == []
    assert client.get(tickets[0]["media"]["original"]["url"]).status_code == 404


def test_delayed_anonymous_responses_cannot_erase_a_new_guest_session(integrated):
    client, _, _, _ = integrated
    session = client.get("/api/auth/session")
    snapshot = client.get("/api/sync/snapshot?limit=100")
    assert not session.json()["authenticated"] and snapshot.status_code == 401
    trial, _ = guest(client)
    # Apply the earlier responses last, as a browser with two tabs can do.
    for response in (session, snapshot):
        client.cookies.extract_cookies(response)
        assert client.get("/api/auth/session").json().get("user") == trial["user"]


def test_failure_midway_never_publishes_a_partial_guest_library(integrated, monkeypatch):
    client, app, _, _ = integrated
    store = app.state.store
    insert = store.register_asset
    seen = []

    def interrupted(db, asset):
        seen.append(asset["id"])
        if len(seen) == 4:
            raise sqlite3.IntegrityError("interrupted")
        insert(db, asset)

    monkeypatch.setattr(store, "register_asset", interrupted)
    assert client.post("/api/auth/guest", headers=HEADERS, json={}).status_code == 503
    assert len(seen) == 4
    with store.transaction() as db:
        for table in ("users", "tickets", "asset_grants", "ticket_changes"):
            assert db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0
    with app.state.auth.db() as db:
        assert not db.execute("SELECT 1 FROM guest_accounts").fetchone()
        assert not db.execute("SELECT 1 FROM sessions").fetchone()
    assert not client.get("/api/auth/session").json()["authenticated"]
    guest(client)
    assert len(account_snapshot(client)["tickets"]) == 6


def test_s3_examples_retry_unpublished_uploads_and_survive_another_guests_expiry(integrated, monkeypatch):
    client, app, _, _ = integrated
    auth, store = app.state.auth, app.state.store
    bucket = FakeS3Client()
    storage = S3ObjectStore("guest-test", "ap-northeast-1", client=bucket)
    monkeypatch.setattr(store, "storage", storage)
    write = bucket.put_object

    def fail_third(**request):
        if bucket.writes == 2:
            raise bucket.error(503)
        write(**request)

    monkeypatch.setattr(bucket, "put_object", fail_third)
    assert client.post("/api/auth/guest", headers=HEADERS, json={}).status_code == 503
    assert bucket.writes == 2
    with auth.db() as db:
        assert not db.execute("SELECT 1 FROM guest_accounts").fetchone()
        assert not db.execute("SELECT 1 FROM sessions").fetchone()
    with store.transaction() as db:
        assert not db.execute("SELECT 1 FROM users").fetchone()
    monkeypatch.setattr(bucket, "put_object", write)
    first, _ = guest(client)
    assert bucket.writes == 6
    records = account_snapshot(client)["tickets"]
    assert all(record["media"]["original"]["cloudStatus"] == "saved" for record in records)
    client.cookies.clear()
    started = auth.clock()
    auth.clock = lambda: started + 3600
    second, _ = guest(client)
    assert first["user"]["id"] != second["user"]["id"]
    assert bucket.writes == 6
    auth.clock = lambda: started + 7 * 86400
    assert expire_guests(auth, store) == 1
    assert len(account_snapshot(client)["tickets"]) == 6
    for record in records:
        original = record["media"]["original"]
        assert hashlib.sha256(client.get(original["url"]).content).hexdigest() == original["sha256"]
    assert bucket.writes == len(bucket.objects) == 6


def test_expiry_uses_creation_time_preserves_other_owner_and_retries_cleanup(integrated):
    client, app, provider, _ = integrated
    auth, store = app.state.auth, app.state.store
    member = login(client, provider, "member")
    member_sid = client.cookies.get(auth.cookie_name)
    assert client.put("/api/account/cover-preference", headers={**HEADERS, "X-CSRF-Token": member["csrfToken"]},
                      json={"coverPreference": "original"}).is_success
    member_media = ticket(client, {**HEADERS, "X-CSRF-Token": member["csrfToken"]}, "member-photo", "blue")
    client.cookies.clear()
    start = auth.clock()
    trial, headers = guest(client)
    assert client.put("/api/account/cover-preference", headers=headers, json={"coverPreference": "poster"}).is_success
    assert trial["user"]["guestExpiresAt"] == (start + 7 * 86400) * 1000
    assert member_media["assetId"] == ticket(client, headers, "shared-with-member", "blue")["assetId"]
    private = ticket(client, headers, "trial-only", "red")
    assert client.patch("/api/tickets/trial-only", headers=headers,
                        json={"operationId": "trial-note", "note": "temporary"}).is_success
    auth.clock = lambda: start + 7 * 86400 - 1
    assert client.post("/api/auth/guest", headers=HEADERS, json={}).json() == trial
    assert expire_guests(auth, store) == 0
    auth.clock = lambda: start + 7 * 86400
    assert client.get("/api/sync/snapshot").status_code == 401
    with auth.db() as db:
        db.execute("CREATE TRIGGER fail_expiration BEFORE DELETE ON guest_accounts BEGIN SELECT RAISE(ABORT, 'fixture'); END")
    with pytest.raises(sqlite3.IntegrityError):
        expire_guests(auth, store)
    with auth.db() as db:
        db.execute("DROP TRIGGER fail_expiration")
    assert expire_guests(auth, store) == 1
    assert expire_guests(auth, store) == 0
    with store.transaction() as db:
        assert not db.execute("SELECT 1 FROM users WHERE id=?", (trial["user"]["id"],)).fetchone()
        assert not db.execute("SELECT 1 FROM ticket_notes WHERE user_id=?", (trial["user"]["id"],)).fetchone()
        recorded = {row[0] for row in db.execute("SELECT object_key FROM guest_media_cleanup")}
        assert "media/" + private["assetId"] + ".png" in recorded
        assert not db.execute("SELECT 1 FROM asset_grants WHERE user_id=?", (trial["user"]["id"],)).fetchone()
    assert store.storage._path("media/" + private["assetId"] + ".png").is_file()
    auth.clock = lambda: start
    client.cookies.set(auth.cookie_name, member_sid)
    assert client.get(member_media["url"]).status_code == 200
    assert client.get("/api/account/cover-preference").json()["coverPreference"] == "original"


@pytest.mark.parametrize("method", ["password", "google"])
def test_verified_upgrade_revokes_guest_cookie_and_preserves_owner(integrated, method):
    client, app, provider, _ = integrated
    auth = app.state.auth
    trial, headers = guest(client)
    sid = client.cookies.get(auth.cookie_name)
    media = ticket(client, headers, "guest-ticket", "red")
    assert client.put("/api/account/cover-preference", headers=headers, json={"coverPreference": "original"}).is_success
    before = account_snapshot(client)
    auth.clock = lambda: 1800003600
    if method == "password":
        body = {"email": provider.email, "password": PASSWORD}
        assert client.post("/api/auth/account/password/register", headers=headers, json=body).is_success
        with auth.db() as db:
            assert db.execute("SELECT 1 FROM guest_accounts").fetchone()
        assert client.post("/api/auth/account/password/confirm", headers=headers, json={**body, "code": "123456"}).is_success
        assert auth.session(sid) is None
        assert client.post("/api/auth/login", headers=HEADERS, json=body).is_success
    else:
        launch = client.post("/api/auth/account/google/start", headers=headers, json={}).json()["browserUrl"]
        for target in (launch, "/api/auth/google"):
            params = parse_qs(urlsplit(client.get(target, follow_redirects=False).headers["location"]).query)
            provider.id_changes, provider.nonce = {"identities": GOOGLE}, params["nonce"][0]
            result = client.get("/api/auth/callback", params={"code": "proof", "state": params["state"][0]}, follow_redirects=False)
            assert result.status_code == 303
            assert auth.session(sid) is None
    user = client.get("/api/auth/session").json()["user"]
    assert user["id"] == trial["user"]["id"] and user["email"] == provider.email and "guestExpiresAt" not in user
    assert account_snapshot(client) == before
    assert client.get("/api/account/cover-preference").json()["coverPreference"] == "original"
    assert client.get(media["url"]).status_code == 200
    auth.clock = lambda: 1800000000 + 8 * 86400
    assert expire_guests(auth, app.state.store) == 0


def test_proof_finishing_after_expiry_cannot_restore_guest(integrated, monkeypatch):
    client, app, provider, _ = integrated
    auth, store = app.state.auth, app.state.store
    trial, headers = guest(client)
    verified, release = Event(), Event()
    provider_login = provider.login

    def delayed_login(*args):
        tokens = provider_login(*args)
        verified.set()
        assert release.wait(15)
        return tokens

    monkeypatch.setattr(provider, "login", delayed_login)
    with ThreadPoolExecutor(max_workers=1) as pool:
        request = pool.submit(client.post, "/api/auth/account/password/link", headers=headers,
                              json={"email": provider.email, "password": PASSWORD})
        try:
            assert verified.wait(15)
            auth.clock = lambda: trial["user"]["guestExpiresAt"] / 1000
            assert expire_guests(auth, store) == 1
        finally:
            release.set()
        assert request.result().status_code == 403
    with auth.db() as db:
        assert not db.execute("SELECT 1 FROM account_identities WHERE account_id=?", (trial["user"]["id"],)).fetchone()
