# Offline tests for customer support tickets, on an in-memory MongoDB (mongomock-motor).
# Run: cd backend && pytest tests/test_support.py -n 0
import asyncio
import os
import sys
from pathlib import Path

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402
import support  # noqa: E402


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    monkeypatch.setattr(sys.modules["push"], "push_later", lambda *a, **k: None)
    return mock


async def make_user(db, email, role="user"):
    doc = server.User(name=email.split("@")[0], email=email, password_hash="x", role=role, gender="male", dob="1999-01-01").to_mongo()
    res = await db.users.insert_one(doc)
    return server.User.from_mongo(await db.users.find_one({"_id": res.inserted_id}))


def ticket(subject="ما وصلني الرمز", message="سجلت وما وصلني رمز التحقق"):
    return support.TicketIn(category="account", subject=subject, message=message)


def test_ticket_conversation_and_notifications(db):
    async def go():
        owner, u = await make_user(db, "o@x.com", "owner"), await make_user(db, "u@x.com")
        t = await support.create_ticket(ticket(), u)
        assert t["status"] == "open" and t["unread_owner"] and len(t["messages"]) == 1
        assert await db.notifications.count_documents({"user_id": owner.id, "type": "support_admin"}) == 1
        assert [x["id"] for x in await support.admin_tickets(owner)] == [t["id"]]

        r = await support.add_message(t["id"], support.MessageIn(text="جرّب الحين"), owner)
        assert r["status"] == "answered" and r["unread_user"] and r["messages"][-1]["from"] == "support"
        assert await db.notifications.count_documents({"user_id": u.id, "type": "support"}) == 1
        assert (await support.get_ticket(t["id"], u))["unread_user"] is False

        r = await support.add_message(t["id"], support.MessageIn(text="وصل شكراً"), u)
        assert r["status"] == "open" and r["messages"][-1]["from"] == "user"
        await support.close_ticket(t["id"], u)
        with pytest.raises(HTTPException):
            await support.add_message(t["id"], support.MessageIn(text="؟"), u)
        assert await support.admin_tickets(owner) == []
        assert len(await support.admin_tickets(owner, status="closed")) == 1
    run(go())


def test_other_users_cannot_see_ticket_and_admin_is_owner_only(db):
    async def go():
        a, b = await make_user(db, "a@x.com"), await make_user(db, "b@x.com")
        t = await support.create_ticket(ticket(), a)
        for call in (support.get_ticket(t["id"], b), support.add_message(t["id"], support.MessageIn(text="hi"), b),
                     support.close_ticket(t["id"], b), support.admin_tickets(b)):
            with pytest.raises(HTTPException):
                await call
        assert await support.my_tickets(b) == []
    run(go())


def test_open_ticket_cap(db):
    async def go():
        u = await make_user(db, "c@x.com")
        for i in range(support.MAX_OPEN):
            await support.create_ticket(ticket(subject=f"مشكلة {i}"), u)
        with pytest.raises(HTTPException) as e:
            await support.create_ticket(ticket(), u)
        assert e.value.status_code == 400
    run(go())


def test_validation_and_faq():
    with pytest.raises(ValueError):
        support.TicketIn(subject="   ", message="رسالة طويلة")
    with pytest.raises(ValueError):
        support.MessageIn(text="   ")
    assert len(run(support.faq("ar"))) == len(run(support.faq("en"))) > 5
