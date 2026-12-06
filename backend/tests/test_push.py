# Offline tests for remote push (Expo push API mocked with httpx.MockTransport, MongoDB with mongomock-motor).
# Run: cd backend && pytest tests/test_push.py -n 0
import asyncio
import json
import os
import sys
from pathlib import Path

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402
from pydantic import ValidationError  # noqa: E402

import server  # noqa: E402
import push  # noqa: E402

TOKEN_A, TOKEN_B = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]", "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]"


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    return mock


async def make_user(db, email):
    doc = server.User(name="U", email=email).to_mongo()
    return server.User.from_mongo(await db.users.find_one({"_id": (await db.users.insert_one(doc)).inserted_id}))


def mock_expo(monkeypatch, tickets):
    seen = {}

    def handler(request):
        seen["body"] = json.loads(request.content)
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"data": tickets})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(push.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    return seen


def test_token_format_is_validated():
    push.TokenIn(token=TOKEN_A, platform="ios")
    with pytest.raises(ValidationError):
        push.TokenIn(token="not-a-token")


def test_token_belongs_to_last_user(db):
    async def go():
        a, b = await make_user(db, "a@x.com"), await make_user(db, "b@x.com")
        await push.save_token(push.TokenIn(token=TOKEN_A), a)
        await push.save_token(push.TokenIn(token=TOKEN_A), b)  # same phone, another account
        assert [t["user_id"] async for t in db.push_tokens.find()] == [b.id]
        await push.remove_token(push.TokenIn(token=TOKEN_A), a)  # not a's any more: no effect
        assert await db.push_tokens.count_documents({}) == 1
        await push.remove_token(push.TokenIn(token=TOKEN_A), b)
        assert await db.push_tokens.count_documents({}) == 0
    run(go())


def test_send_push_payload_and_dead_token_cleanup(db, monkeypatch):
    async def go():
        u = await make_user(db, "a@x.com")
        for t in (TOKEN_A, TOKEN_B):
            await push.save_token(push.TokenIn(token=t), u)
        seen = mock_expo(monkeypatch, [{"status": "ok", "id": "1"},
                                       {"status": "error", "message": "gone", "details": {"error": "DeviceNotRegistered"}}])
        assert await push.send_push(u.id, "عنوان", "نص", {"type": "chat", "activity_id": "x"}) == 2
        assert seen["url"] == push.EXPO_PUSH_URL
        assert {m["to"] for m in seen["body"]} == {TOKEN_A, TOKEN_B}
        assert seen["body"][0]["title"] == "عنوان" and seen["body"][0]["data"] == {"type": "chat", "activity_id": "x"}
        assert [t["token"] async for t in db.push_tokens.find()] == [TOKEN_A]
    run(go())


def test_send_push_survives_network_errors(db, monkeypatch):
    async def go():
        u = await make_user(db, "a@x.com")
        await push.save_token(push.TokenIn(token=TOKEN_A), u)

        def boom(request):
            raise httpx.ConnectError("down")

        real_client = httpx.AsyncClient
        monkeypatch.setattr(push.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(boom), **kw))
        assert await push.send_push(u.id, "t", "b", {}) == 0
        assert await db.push_tokens.count_documents({}) == 1  # kept: the error was ours, not the device's
    run(go())


def test_notify_pushes_except_reminders(db, monkeypatch):
    async def go():
        u = await make_user(db, "a@x.com")
        sent = []

        async def fake_send(user_id, title, body, data):
            sent.append((user_id, data["type"]))

        monkeypatch.setattr(push, "send_push", fake_send)
        await server.notify(u.id, "chat", "رسالة جديدة", "نص", "act1")
        await server.notify(u.id, "reminder", "مباراتك بعد ساعة", "نص", "act1")
        await asyncio.sleep(0)  # let the fire-and-forget task run
        assert sent == [(u.id, "chat")]
        assert await db.notifications.count_documents({}) == 2  # both still saved in-app
    run(go())
