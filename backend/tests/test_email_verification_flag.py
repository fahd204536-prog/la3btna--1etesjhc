# Offline tests for EMAIL_VERIFICATION_DISABLED (testing-only switch that skips the email code).
# Run: cd backend && pytest tests/test_email_verification_flag.py -n 0
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bson import ObjectId  # noqa: E402

import server  # noqa: E402
import security  # noqa: E402
import account  # noqa: E402


class FakeColl:
    def __init__(self):
        self.docs = []

    @staticmethod
    def _match(d, q):
        return all(d.get(k) == v for k, v in q.items())

    async def find_one(self, q, *a, **kw):
        return next((dict(d) for d in self.docs if self._match(d, q)), None)

    async def insert_one(self, doc):
        doc = dict(doc)
        doc.setdefault("_id", ObjectId())
        self.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, q, upd, upsert=False):
        for d in self.docs:
            if self._match(d, q):
                d.update(upd.get("$set", {}))
                return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)

    async def delete_one(self, q):
        self.docs = [d for d in self.docs if not self._match(d, q)]

    async def find_one_and_delete(self, q):
        d = await self.find_one(q)
        await self.delete_one(q)
        return d


class FakeDB:
    def __init__(self):
        self._c = {}

    def __getattr__(self, name):
        return self._c.setdefault(name, FakeColl())


@pytest.fixture
def env(monkeypatch):
    db = FakeDB()
    monkeypatch.setattr(server, "db", db)
    monkeypatch.setattr(security, "db", db)
    monkeypatch.setattr(account, "db", db)
    issued, rewarded, otps = [], [], []

    async def fake_issue(doc, remember=False):
        issued.append(doc["email"])
        return {"token": "tok", "user": {"email": doc["email"]}}

    async def fake_otp(user, purpose, *a, **kw):
        otps.append(purpose)
        return {"otp_required": True, "purpose": purpose, "email": user["email"], "resend_in": 60}

    async def fake_reward(doc):
        rewarded.append(doc["email"])

    monkeypatch.setattr(security, "issue", fake_issue)
    monkeypatch.setattr(security, "start_otp", fake_otp)
    monkeypatch.setattr(security.p6c, "reward_referral", fake_reward)

    async def no_limit(*a, **kw):
        return None

    monkeypatch.setattr(security, "rate_limit", no_limit)
    return SimpleNamespace(db=db, issued=issued, rewarded=rewarded, otps=otps)


def _register(email="new@example.com"):
    body = server.RegisterIn(name="Tester", email=email, password="Str0ng!Pass", dob="1999-01-01", gender="male", pledge_accepted=True)
    return asyncio.run(server.register(body, SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))))


def _login(email, password="Str0ng!Pass"):
    req = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
    return asyncio.run(security.login(security.LoginIn(email=email, password=password), req))


def test_register_requires_code_by_default(env, monkeypatch):
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", False)
    out = _register()
    assert out["otp_required"] and env.otps == ["signup"] and not env.issued
    assert env.db.users.docs[0]["email_verified"] is False


def test_register_skips_code_when_disabled(env, monkeypatch):
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", True)
    out = _register()
    assert out["token"] == "tok" and not env.otps
    assert env.db.users.docs[0]["email_verified"] is True
    assert env.rewarded == ["new@example.com"]


def test_login_skips_code_when_disabled(env, monkeypatch):
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", True)
    asyncio.run(env.db.users.insert_one({"email": "u@example.com", "password_hash": server.hash_password("Str0ng!Pass"),
                                         "status": "active", "email_verified": True}))
    assert _login("u@example.com")["token"] == "tok" and not env.otps


def test_login_still_checks_password_when_disabled(env, monkeypatch):
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", True)
    asyncio.run(env.db.users.insert_one({"email": "u@example.com", "password_hash": server.hash_password("Str0ng!Pass"),
                                         "status": "active", "email_verified": True}))
    with pytest.raises(security.HTTPException) as e:
        _login("u@example.com", "wrong-pass")
    assert e.value.status_code == 401 and not env.issued


def test_login_asks_code_by_default(env, monkeypatch):
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", False)
    asyncio.run(env.db.users.insert_one({"email": "u@example.com", "password_hash": server.hash_password("Str0ng!Pass"),
                                         "status": "active", "email_verified": True}))
    assert _login("u@example.com")["otp_required"] and env.otps == ["login"]
