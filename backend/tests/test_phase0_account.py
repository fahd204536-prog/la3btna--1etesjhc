# Offline tests for account deletion and blocking (store requirements), on an in-memory MongoDB (mongomock-motor).
# Run: cd backend && pytest tests/test_phase0_account.py -n 0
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
import account  # noqa: E402
import security  # noqa: E402
import social  # noqa: E402

PW = "Str0ng!Pass"
FUTURE = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):  # every module that did `from server import db`
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    return mock


async def make_user(db, email, role="user", **extra):
    doc = server.User(name=email.split("@")[0], email=email, password_hash=server.hash_password(PW), role=role,
                      gender="male", dob="1999-01-01").to_mongo()
    doc.update(extra)
    res = await db.users.insert_one(doc)
    return server.User.from_mongo(await db.users.find_one({"_id": res.inserted_id}))


async def make_activity(db, organizer, participants=(), **extra):
    doc = server.Activity(game_key="football", title="مباراة", mode="in_person", starts_at=FUTURE, max_participants=10,
                          organizer_id=organizer.id, organizer_name=organizer.name, participants=[organizer.id, *participants]).to_mongo()
    doc.update(extra)
    res = await db.activities.insert_one(doc)
    return str(res.inserted_id)


# ---------- Blocking ----------
def test_block_unblock_and_list(db):
    async def go():
        a, b = await make_user(db, "a@x.com"), await make_user(db, "b@x.com")
        await account.block_user(b.id, a)
        await account.block_user(b.id, a)  # idempotent
        assert [x["id"] for x in await account.my_blocks(a)] == [b.id]
        assert (await social.user_profile(b.id, a))["blocked"] is True
        await account.unblock_user(b.id, a)
        assert await account.my_blocks(a) == []
        with pytest.raises(HTTPException) as e:
            await account.block_user(a.id, a)
        assert e.value.status_code == 400
    run(go())


def test_blocked_user_cannot_join_either_way(db):
    async def go():
        org, p = await make_user(db, "org@x.com"), await make_user(db, "p@x.com")
        aid = await make_activity(db, org)
        await account.block_user(p.id, org)  # organizer blocked the player
        with pytest.raises(HTTPException) as e:
            await server.request_join(aid, p)
        assert e.value.status_code == 403
        await account.unblock_user(p.id, org)
        await account.block_user(org.id, p)  # player blocked the organizer
        with pytest.raises(HTTPException) as e:
            await server.request_join(aid, p)
        assert e.value.status_code == 403
    run(go())


def test_messages_from_blocked_users_are_hidden(db):
    async def go():
        a, b = await make_user(db, "a@x.com"), await make_user(db, "b@x.com")
        aid = await make_activity(db, a, [b.id])
        for u, text in ((a, "hi"), (b, "spam")):
            await db.messages.insert_one(social.Message(activity_id=aid, user_id=u.id, user_name=u.name, text=text).to_mongo())
        assert {m["text"] for m in await social.get_messages(aid, a)} == {"hi", "spam"}
        await account.block_user(b.id, a)
        assert [m["text"] for m in await social.get_messages(aid, a)] == ["hi"]
        assert {m["text"] for m in await social.get_messages(aid, b)} == {"hi", "spam"}  # only the blocker's view changes
    run(go())


# ---------- Deletion ----------
def _delete(user, pw=PW):
    return account.delete_account(account.DeleteIn(password=pw), user)


def test_delete_refuses_wrong_password_owner_partner(db):
    async def go():
        u = await make_user(db, "u@x.com")
        for user, pw in ((u, "nope"), (await make_user(db, "o@x.com", role="owner"), PW), (await make_user(db, "pt@x.com", role="partner"), PW)):
            with pytest.raises(HTTPException) as e:
                await _delete(user, pw)
            assert e.value.status_code == 400
        assert (await db.users.find_one({"email": "u@x.com"}))["status"] == "active"
    run(go())


def test_delete_refuses_with_upcoming_booking(db):
    async def go():
        u = await make_user(db, "u@x.com")
        await db.bookings.insert_one({"user_id": u.id, "user_name": u.name, "status": "confirmed", "starts_at": FUTURE})
        with pytest.raises(HTTPException) as e:
            await _delete(u)
        assert "حجوزات" in e.value.detail
    run(go())


def test_delete_anonymises_and_cleans_up(db):
    async def go():
        u = await make_user(db, "u@x.com", dues=2.5, credit=1)
        other = await make_user(db, "o@x.com")
        own = await make_activity(db, u, [other.id])
        joined = await make_activity(db, other, [u.id])
        await db.messages.insert_one(social.Message(activity_id=joined, user_id=u.id, user_name=u.name, text="x").to_mongo())
        await account.block_user(other.id, u)
        await db.trusted_devices.insert_one({"user_id": u.id, "token_hash": "h"})
        assert await _delete(u) == {"ok": True}

        d = await db.users.find_one({"_id": ObjectId(u.id)})
        assert d["status"] == "deleted" and d["name"] == account.DELETED_NAME and d["password_hash"] == ""
        assert d["email"].endswith("@deleted.invalid") and d["dues"] == 0 and d["credit"] == 0
        assert (await db.activities.find_one({"_id": ObjectId(own)}))["status"] == "cancelled"
        assert u.id not in (await db.activities.find_one({"_id": ObjectId(joined)}))["participants"]
        assert (await db.messages.find_one({"user_id": u.id}))["user_name"] == account.DELETED_NAME
        assert await db.blocks.count_documents({}) == 0 and await db.trusted_devices.count_documents({}) == 0
        assert (await db.deleted_dues.find_one({"email": "u@x.com"}))["dues"] == 2.5
        with pytest.raises(HTTPException) as e:  # old tokens stop working
            server.check_status(d)
        assert e.value.status_code == 401
    run(go())


def test_dues_follow_the_email_to_a_new_signup(db, monkeypatch):
    async def go():
        u = await make_user(db, "u@x.com", dues=3)
        await _delete(u)

        async def fake_otp(user, purpose, *a, **kw):
            return {"otp_required": True, "purpose": purpose, "email": user["email"], "resend_in": 60}

        monkeypatch.setattr(security, "start_otp", fake_otp)
        monkeypatch.setattr(security, "EMAIL_VERIFICATION_DISABLED", False)
        body = server.RegisterIn(name="New", email="u@x.com", password=PW, dob="1999-01-01", gender="male", pledge_accepted=True)
        assert (await server.register(body, SimpleNamespace(headers={}, client=SimpleNamespace(host="127.0.0.1"))))["otp_required"]
        assert (await db.users.find_one({"email": "u@x.com"}))["dues"] == 3
        assert await db.deleted_dues.count_documents({}) == 0
    run(go())


# ---------- Legal pages ----------
def test_legal_pages_served_in_both_languages():
    from fastapi.testclient import TestClient
    c = TestClient(server.app)
    for kind in ("privacy", "terms", "delete-account"):
        ar, en = c.get(f"/api/legal/{kind}"), c.get(f"/api/legal/{kind}?lang=en")
        assert ar.status_code == en.status_code == 200 and ar.headers["content-type"].startswith("text/html")
        assert 'dir="rtl"' in ar.text and 'dir="ltr"' in en.text
    assert c.get("/api/legal/nope").status_code == 404
