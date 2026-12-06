# Offline tests: rate limits, token_version session invalidation, unverified-signup cleanup, chat pagination.
# Run: cd backend && pytest tests/test_security_hardening.py -n 0
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bson import ObjectId  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402
import security  # noqa: E402
import social  # noqa: E402

PW = "Str0ng!Pass"


def run(coro):
    return asyncio.run(coro)


def req(ip="10.0.0.1", token=None):
    headers = {"x-forwarded-for": f"1.2.3.4, {ip}"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return SimpleNamespace(headers=headers, client=SimpleNamespace(host="127.0.0.1"))


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)

    async def fake_otp(user, purpose, *a, **kw):
        return {"otp_required": True, "purpose": purpose, "email": user["email"], "resend_in": 60}

    monkeypatch.setattr(security, "start_otp", fake_otp)
    monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", False)
    return mock


async def make_user(db, email, **extra):
    doc = server.User(name="U", email=email, password_hash=server.hash_password(PW), gender="male", dob="1999-01-01").to_mongo()
    doc.update(extra)
    res = await db.users.insert_one(doc)
    return server.User.from_mongo(await db.users.find_one({"_id": res.inserted_id}))


# ---------- Rate limits ----------
def test_client_ip_uses_last_forwarded_hop():
    assert security.client_ip(req("9.9.9.9")) == "9.9.9.9"
    assert security.client_ip(SimpleNamespace(headers={}, client=SimpleNamespace(host="5.5.5.5"))) == "5.5.5.5"


def test_register_rate_limited_per_ip(db):
    async def go():
        limit = security.RATE_LIMITS["register"][0]
        for i in range(limit):
            body = server.RegisterIn(name="Tester", email=f"u{i}@x.com", password=PW, dob="1999-01-01", gender="male", pledge_accepted=True)
            assert (await server.register(body, req()))["otp_required"]
        body = server.RegisterIn(name="Tester", email="last@x.com", password=PW, dob="1999-01-01", gender="male", pledge_accepted=True)
        with pytest.raises(HTTPException) as e:
            await server.register(body, req())
        assert e.value.status_code == 429
        assert (await server.register(body, req("10.0.0.2")))["otp_required"]  # another IP is unaffected
    run(go())


def test_forgot_rate_limited_per_email_even_without_account(db):
    async def go():
        limit = security.RATE_LIMITS["forgot_email"][0]
        for i in range(limit):
            assert (await security.forgot(security.ForgotIn(email="ghost@x.com"), req(f"10.1.0.{i}")))["ok"]
        with pytest.raises(HTTPException) as e:
            await security.forgot(security.ForgotIn(email="ghost@x.com"), req("10.1.0.99"))
        assert e.value.status_code == 429
    run(go())


def test_old_hits_do_not_count(db):
    async def go():
        old = datetime.now(timezone.utc) - timedelta(hours=2)
        await db.rate_hits.insert_many([{"bucket": "register", "key": "10.0.0.1", "at": old} for _ in range(10)])
        await security.rate_limit("register", "10.0.0.1")  # does not raise
    run(go())


# ---------- token_version ----------
def test_password_change_signs_out_other_tokens(db):
    async def go():
        u = await make_user(db, "a@x.com")
        old = server.create_token(u.id, 0)
        assert (await server.get_current_user(req(token=old))).id == u.id
        out = await security.change_password(security.ChangeIn(current_password=PW, new_password="N3w!Passw0rd"), u)
        with pytest.raises(HTTPException) as e:
            await server.get_current_user(req(token=old))
        assert e.value.status_code == 401
        assert (await server.get_current_user(req(token=out["token"]))).id == u.id
    run(go())


def test_reset_bumps_token_version(db, monkeypatch):
    async def go():
        u = await make_user(db, "a@x.com")
        old = server.create_token(u.id, 0)

        async def ok_otp(*a):
            return None

        monkeypatch.setattr(security, "check_otp", ok_otp)
        await security.reset(security.ResetIn(email="a@x.com", code="123456", new_password="N3w!Passw0rd"))
        assert (await db.users.find_one({"_id": ObjectId(u.id)}))["token_version"] == 1
        with pytest.raises(HTTPException):
            await server.get_current_user(req(token=old))
    run(go())


def test_tokens_without_tv_still_work_for_untouched_accounts(db):
    async def go():
        import jwt
        u = await make_user(db, "a@x.com")
        legacy = jwt.encode({"sub": u.id, "type": "access", "exp": datetime.now(timezone.utc) + timedelta(days=1)},
                            server.JWT_SECRET, algorithm=server.JWT_ALGORITHM)
        assert (await server.get_current_user(req(token=legacy))).id == u.id
    run(go())


# ---------- Unverified cleanup ----------
def test_cleanup_unverified(db):
    async def go():
        old = (datetime.now(timezone.utc) - timedelta(hours=72)).isoformat()
        await make_user(db, "stale@x.com", email_verified=False, created_at=old, dues=2)
        await make_user(db, "fresh@x.com", email_verified=False)
        await make_user(db, "ok@x.com", created_at=old)
        await make_user(db, "partner@x.com", email_verified=False, created_at=old, role="partner")
        assert await security.cleanup_unverified() == 1
        emails = {d["email"] async for d in db.users.find({}, {"email": 1})}
        assert emails == {"fresh@x.com", "ok@x.com", "partner@x.com"}
        assert (await db.deleted_dues.find_one({"email": "stale@x.com"}))["dues"] == 2
    run(go())


# ---------- Chat pagination ----------
def test_chat_returns_newest_page_and_older_pages(db):
    async def go():
        u = await make_user(db, "a@x.com")
        act = server.Activity(game_key="football", title="t", mode="in_person", starts_at="2030-01-01T00:00:00+00:00", max_participants=10,
                              organizer_id=u.id, organizer_name="U", participants=[u.id]).to_mongo()
        aid = str((await db.activities.insert_one(act)).inserted_id)
        base = datetime(2026, 1, 1, tzinfo=timezone.utc)
        await db.messages.insert_many([social.Message(activity_id=aid, user_id=u.id, user_name="U", text=str(i),
                                                      created_at=(base + timedelta(seconds=i)).isoformat()).to_mongo() for i in range(250)])
        page = await social.get_messages(aid, u)
        assert len(page) == social.CHAT_PAGE and page[0]["text"] == "50" and page[-1]["text"] == "249"
        older = await social.get_messages(aid, u, before=page[0]["created_at"])
        assert [m["text"] for m in older] == [str(i) for i in range(50)]
    run(go())
