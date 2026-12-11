# Offline tests for the Moyasar payment provider (hosted invoices), on an in-memory MongoDB with a fake Moyasar API.
# Run: cd backend && pytest tests/test_moyasar.py -n 0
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

from fastapi import HTTPException  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402
import store  # noqa: E402

USER = SimpleNamespace(id="u1", role="user")


def run(coro):
    return asyncio.run(coro)


class FakeMoyasar:
    """Stands in for api.moyasar.com: keeps invoices in memory and records calls."""

    def __init__(self):
        self.invoices, self.calls = {}, []

    def client(self, *a, **k):
        fake = self

        class Resp:
            def __init__(self, data, code=200):
                self.data, self.status_code = data, code

            def raise_for_status(self):
                if self.status_code >= 400:
                    raise RuntimeError(f"HTTP {self.status_code}")

            def json(self):
                return self.data

        class Client:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, json, auth):
                fake.calls.append(("POST", url, json, auth))
                inv = {"id": f"inv{len(fake.invoices) + 1}", "status": "initiated", "url": f"https://checkout.moyasar.com/invoices/inv{len(fake.invoices) + 1}", **json}
                fake.invoices[inv["id"]] = inv
                return Resp(inv, 201)

            async def get(self, url, auth):
                fake.calls.append(("GET", url, None, auth))
                inv = fake.invoices.get(url.rsplit("/", 1)[-1])
                return Resp(inv or {"type": "record_not_found"}, 200 if inv else 404)

        return Client()


@pytest.fixture
def env(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    fake = FakeMoyasar()
    monkeypatch.setattr(store.httpx, "AsyncClient", fake.client)
    monkeypatch.setenv("MOYASAR_SECRET_KEY", "sk_test_unit")
    monkeypatch.delenv("PAYMENT_PROVIDER", raising=False)
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://api.example.test")
    paid, expired = [], []

    async def on_paid(tx):
        paid.append(tx["ref_id"])

    async def on_expired(tx):
        expired.append(tx["ref_id"])

    monkeypatch.setitem(store.PAID_HANDLERS, "booking", on_paid)
    monkeypatch.setitem(store.EXPIRE_HANDLERS, "booking", on_expired)
    return SimpleNamespace(db=mock, fake=fake, paid=paid, expired=expired)


class Req:
    """Minimal request for start_checkout / the callback endpoint."""

    def __init__(self, body=None):
        self.body = body
        self.headers, self.url, self.base_url = {}, SimpleNamespace(scheme="https"), "https://api.example.test/"

    async def json(self):
        if isinstance(self.body, Exception):
            raise self.body
        return self.body


async def checkout(env, amount=25.0, ret="leabatna://payment-result"):
    s = await store.start_checkout(Req(), amount, ret, "booking", "b1", USER.id)
    await store.record_tx(s.session_id, "booking", "b1", USER.id, amount)
    return s


def test_provider_choice(monkeypatch):
    monkeypatch.delenv("PAYMENT_PROVIDER", raising=False)
    monkeypatch.delenv("MOYASAR_SECRET_KEY", raising=False)
    assert store.payment_provider() == "stripe"
    monkeypatch.setenv("MOYASAR_SECRET_KEY", "sk_test_x")
    assert store.payment_provider() == "moyasar"
    monkeypatch.setenv("PAYMENT_PROVIDER", "stripe")
    assert store.payment_provider() == "stripe"


def test_checkout_creates_invoice(env):
    async def go():
        s = await checkout(env)
        method, url, body, auth = env.fake.calls[0]
        assert method == "POST" and url.endswith("/v1/invoices") and auth == ("sk_test_unit", "")
        assert body["amount"] == 2500 and body["currency"] == "SAR"
        assert body["callback_url"] == "https://api.example.test/api/webhook/moyasar"
        assert s.session_id.startswith("mys_") and s.session_id in body["success_url"] and "{CHECKOUT_SESSION_ID}" not in body["success_url"]
        assert body["metadata"] == {"kind": "booking", "ref_id": "b1", "user_id": "u1", "session_id": s.session_id}
        assert s.url.startswith("https://checkout.moyasar.com/")
        ref = await env.db.payment_refs.find_one({"session_id": s.session_id})
        assert ref["provider_id"] == "inv1"
    run(go())


def test_status_applies_paid_once(env):
    async def go():
        s = await checkout(env)
        await env.db.bookings.insert_one({"_id": __import__("bson").ObjectId(), "status": "pending_payment"})
        env.fake.invoices["inv1"]["status"] = "paid"
        await store.sync_moyasar(s.session_id)
        await store.sync_moyasar(s.session_id)
        tx = await env.db.payment_transactions.find_one({"session_id": s.session_id})
        assert tx["payment_status"] == "paid" and env.paid == ["b1"]
    run(go())


def test_forged_callback_changes_nothing(env):
    async def go():
        s = await checkout(env)
        # Someone posts "paid" for our invoice, but Moyasar's API still says initiated.
        r = await store.moyasar_callback(Req({"id": "inv1", "status": "paid"}))
        assert r == {"status": "ok"} and env.paid == []
        tx = await env.db.payment_transactions.find_one({"session_id": s.session_id})
        assert tx["payment_status"] == "pending"
        # Unknown invoice ids are ignored, bad bodies rejected.
        assert (await store.moyasar_callback(Req({"id": "nope"}))) == {"status": "ignored"}
        with pytest.raises(HTTPException):
            await store.moyasar_callback(Req(ValueError("not json")))
    run(go())


def test_real_callback_marks_paid(env):
    async def go():
        await checkout(env)
        env.fake.invoices["inv1"]["status"] = "paid"
        await store.moyasar_callback(Req({"type": "payment_paid", "data": {"id": "pay1", "invoice_id": "inv1", "status": "paid"}}))
        assert env.paid == ["b1"]
    run(go())


def test_overdue_invoice_expires_and_sweep(env):
    async def go():
        s = await checkout(env)
        await store.sync_moyasar(s.session_id)  # fresh and unpaid: nothing happens
        assert env.expired == []
        old = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        await env.db.payment_refs.update_one({"session_id": s.session_id}, {"$set": {"expires_at": old}})
        await env.db.payment_transactions.update_one({"session_id": s.session_id}, {"$set": {"created_at": old}})
        assert await store.sweep_moyasar() == 1
        tx = await env.db.payment_transactions.find_one({"session_id": s.session_id})
        assert tx["payment_status"] == "expired" and env.expired == ["b1"]
        # A payment that lands after expiry is never applied to the freed booking.
        env.fake.invoices["inv1"]["status"] = "paid"
        await store.sync_moyasar(s.session_id)
        await store.sync_moyasar(s.session_id)
        tx = await env.db.payment_transactions.find_one({"session_id": s.session_id})
        assert env.paid == [] and tx["payment_status"] == "expired" and tx["refund_required"] is True
        assert await env.db.notifications.count_documents({"title": "دفعة بعد انتهاء المهلة"}) <= 1
    run(go())


def test_moyasar_failure_is_friendly(env, monkeypatch):
    monkeypatch.setenv("MOYASAR_SECRET_KEY", "sk_test_unit")

    def broken(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(store.httpx, "AsyncClient", broken)
    with pytest.raises(HTTPException) as e:
        run(store.start_checkout(Req(), 10, "leabatna://x", "booking", "b1", "u1"))
    assert e.value.status_code == 400
