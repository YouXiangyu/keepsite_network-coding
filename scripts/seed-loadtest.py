"""Plan or verify a synthetic batch with temporary databases and offline Cognito."""
import argparse
from collections import Counter
import json
import random
import re
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
GROUPS = ((10, 0, 0), (70, 1, 10), (15, 11, 30), (5, 31, 100))


def plan(batch, count):
    sizes = [count * percent // 100 for percent, _, _ in GROUPS]
    order = sorted(range(len(GROUPS)), key=lambda i: (count * GROUPS[i][0] % 100, i), reverse=True)
    for i in order[:count - sum(sizes)]:
        sizes[i] += 1
    rng = random.Random(batch)
    accounts = [rng.randint(low, high) for size, (_, low, high) in zip(sizes, GROUPS)
                for _ in range(size)]
    tickets = sum(accounts)
    nonempty = sum(bool(n) for n in accounts)
    rows = {
        "users": count, "sync_baselines": count, "account_profiles": count,
        "account_identities": count, "sessions": count, "tickets": tickets,
        "ticket_changes": tickets, "operations": tickets, "assets": int(nonempty > 0),
        "asset_grants": nonempty, "upload_intents": nonempty, "upload_receipts": 0,
    }
    return accounts, {
        "batch": batch, "accounts": count, "tickets": tickets,
        "groups": {f"{low}-{high}": size for size, (_, low, high) in zip(sizes, GROUPS)},
        "expected_rows_before_cleanup": rows, "expected_total_rows": sum(rows.values()),
    }


def verify(batch, counts, expected_rows):
    import hashlib
    import hmac
    import secrets
    from tempfile import TemporaryDirectory
    import time

    from cryptography.fernet import Fernet
    from cryptography.hazmat.primitives.asymmetric import rsa
    from fastapi.testclient import TestClient
    from httpx import Cookies

    sys.path[:0] = [str(ROOT), str(ROOT / "backend/tests")]
    from backend.app import create_app
    from backend.auth import AuthConfig, AuthError, install_auth
    from backend.object_storage import LocalObjectStore
    from backend.shared_state import RedisSharedState
    from account_fixtures import image_bytes
    from test_auth import FakeProvider

    origin = "https://keepsite.test"
    cookie_name = "__Host-keepsite_session"
    headers = {"Origin": origin, "X-Keepsite-Client": "web"}
    config = AuthConfig("ap-northeast-1", "ap-northeast-1_fixture", "loadtestfixture",
                        "https://fixture.invalid", origin, Fernet.generate_key().decode(),
                        google_enabled=False)
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    seed = secrets.token_bytes(32)
    clock_offset = 0
    names = [f"loadtest-{batch}-{i:04}" for i in range(1, len(counts) + 1)]
    allowed = {name + "@example.test": name for name in names}

    def clock():
        return time.time() + clock_offset

    def password(email):
        return hmac.new(seed, email.encode(), hashlib.sha256).hexdigest()

    class OfflineProvider(FakeProvider):
        def _issue(self, email):
            provider = FakeProvider(config, clock, key)
            provider.subject, provider.email = allowed[email], email
            token = secrets.token_urlsafe(32)
            self.refresh_accounts[token] = email
            return {**provider.tokens(), "refresh_token": token}

        def login(self, email, candidate):
            if email not in allowed or not hmac.compare_digest(candidate, password(email)):
                raise AuthError(401, "Invalid fixture credentials", "authentication_failed")
            return self._issue(email)

        def refresh(self, token):
            email = self.refresh_accounts.pop(token, None)
            if email is None:
                raise AuthError(401, "Fixture token expired", "invalid_session")
            self.refresh_calls += 1
            return self._issue(email)

        def revoke(self, token):
            self.refresh_accounts.pop(token, None)

    provider = OfflineProvider(config, clock, key)
    provider.refresh_accounts = {}

    def authentication(app, root, *, on_authenticated):
        return install_auth(app, root, on_authenticated=on_authenticated,
                            config=config, provider=provider, clock=clock)

    def expect(response, status, action):
        if response.status_code != status:
            raise RuntimeError(f"{action}: expected HTTP {status}, obtained {response.status_code}")
        return response

    scratch = ROOT / ".cache"
    scratch.mkdir(exist_ok=True)
    if scratch.resolve() != scratch:
        raise RuntimeError("Fixture directory must be local to this checkout")
    with TemporaryDirectory(prefix=f"loadtest-{batch}-", dir=scratch) as directory:
        root = Path(directory)
        app = create_app(root / "data", auth_provider=authentication,
                         object_store=LocalObjectStore(root / "objects"),
                         shared_state=RedisSharedState(),
                         run_recovery=False, run_processing=False)
        snapshot = "/api/sync/snapshot?limit=100"
        jars = {}
        session_ids = set()
        photo = image_bytes()
        with TestClient(app, base_url=origin) as client:
            expect(client.get(snapshot), 401, "anonymous snapshot")
            bad = {"email": next(iter(allowed)), "password": "Wrong-fixture-password-1"}
            expect(client.post("/api/auth/login", headers=headers, json=bad), 401, "invalid login")
            for index, (name, amount) in enumerate(zip(names, counts)):
                if index and index % 50 == 0:
                    time.sleep(61)
                client.cookies.clear()
                email = name + "@example.test"
                response = expect(client.post("/api/auth/login", headers=headers,
                                             json={"email": email, "password": password(email)}),
                                  200, "login")
                auth = response.json()
                sid = client.cookies.get(cookie_name)
                attributes = response.headers.get("set-cookie", "").lower()
                if not sid or sid in session_ids or "secure" not in attributes or "httponly" not in attributes:
                    raise RuntimeError("Expected a unique Secure HttpOnly session cookie")
                session_ids.add(sid)
                write = {**headers, "X-CSRF-Token": auth["csrfToken"]}
                if amount:
                    asset = expect(client.post("/api/media", headers=write, data={"uploadId": name},
                                               files={"file": ("synthetic.png", photo, "image/png")}),
                                   200, "local image upload").json()["assetId"]
                    for ticket in range(1, amount + 1):
                        identifier = f"{name}-{ticket:03}"
                        expect(client.post("/api/tickets", headers=write, json={
                            "id": identifier, "operationId": "create-" + identifier,
                            "originalAssetId": asset,
                            "fields": {"title": f"{identifier} synthetic", "cinema": "Fixture cinema"},
                        }), 200, "create ticket")
                jars[name] = (Cookies(client.cookies), auth["user"]["id"], write, amount)

            # Trigger normal AuthService token renewal without waiting 15 minutes.
            clock_offset = 15 * 60
            totals = Counter()
            for name, (jar, user_id, write, amount) in jars.items():
                client.cookies = jar
                data = expect(client.get(snapshot), 200, "authenticated snapshot").json()
                if data["userId"] != user_id or data["total"] != amount or len(data["tickets"]) != amount:
                    raise RuntimeError("Snapshot account or ticket count mismatch")
                if any(not ticket["id"].startswith(name + "-") for ticket in data["tickets"]):
                    raise RuntimeError("Snapshot crossed account boundary")
                totals["verified_accounts"] += 1
                totals["verified_tickets"] += amount
            if provider.refresh_calls != len(counts):
                raise RuntimeError("Expected an independent token renewal for each account")
            totals["verified_renewals"] = provider.refresh_calls

            auth_tables = {"sessions", "account_profiles", "account_identities"}
            with app.state.store.transaction() as db, app.state.auth.db() as auth_db:
                for table, expected in expected_rows.items():
                    connection = auth_db if table in auth_tables else db
                    observed = connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                    if observed != expected:
                        raise RuntimeError(f"{table}: expected {expected} rows, observed {observed}")
                if db.execute("PRAGMA foreign_key_check").fetchone() is not None:
                    raise RuntimeError("Fixture foreign-key check failed")
            revoked_cookie = Cookies(client.cookies)
            expect(client.post("/api/auth/logout", headers=write), 200, "logout")
            client.cookies = revoked_cookie
            expect(client.get(snapshot), 401, "snapshot with revoked cookie")
    return dict(totals)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch", required=True, help="Unique batch label, 1–24 lowercase letters/digits/hyphens")
    parser.add_argument("--accounts", type=int, default=10)
    parser.add_argument("--dry-run", action="store_true", help="Report expected data without creating any")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,23}", args.batch):
        parser.error("invalid batch label")
    if not 1 <= args.accounts <= 2000:
        parser.error("--accounts must be between 1 and 2000")
    counts, result = plan(args.batch, args.accounts)
    if not args.dry_run:
        result["isolated_verification"] = verify(args.batch, counts, result["expected_rows_before_cleanup"])
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
