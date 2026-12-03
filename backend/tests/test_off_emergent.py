# Offline unit tests for the self-hosted integrations (no live server, no network, no real keys):
# Stripe Checkout + webhook signature, S3-compatible storage (boto3), Resend email.
# Run: cd backend && pytest tests/test_off_emergent.py -n 0
import asyncio
import hashlib
import hmac
import json
import os
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import httpx  # noqa: E402
from botocore.stub import Stubber  # noqa: E402
from fastapi import HTTPException  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402,F401  (wires the routers)
import security  # noqa: E402
import store  # noqa: E402

WHSEC = "whsec_unit_test"


# ---------- Stripe ----------
def test_sar_to_halalas():
    assert store.sar_to_halalas(2) == 200
    assert store.sar_to_halalas(0.5) == 50
    assert store.sar_to_halalas(12.35) == 1235


def test_create_session_params(monkeypatch):
    seen = {}

    def fake_create(**kw):
        seen.update(kw)
        return SimpleNamespace(id="cs_test_1", url="https://checkout.stripe.com/c/pay/cs_test_1")

    monkeypatch.setenv("STRIPE_API_KEY", "sk_test_dummy")
    monkeypatch.setattr(store.stripe.checkout.Session, "create", staticmethod(fake_create))
    s = store._create_stripe_session(2.5, "https://ok", "https://cancel", {"kind": "dues", "ref_id": "abc", "user_id": "u1"})
    assert (s.session_id, s.url) == ("cs_test_1", "https://checkout.stripe.com/c/pay/cs_test_1")
    assert seen["api_key"] == "sk_test_dummy" and seen["mode"] == "payment"
    price = seen["line_items"][0]["price_data"]
    assert price["currency"] == "sar" and price["unit_amount"] == 250
    assert seen["metadata"] == {"kind": "dues", "ref_id": "abc", "user_id": "u1"}
    assert seen["client_reference_id"] == "abc"


def _signed(payload: dict, secret: str = WHSEC):
    body = json.dumps(payload)
    ts = int(time.time())
    sig = hmac.new(secret.encode(), f"{ts}.{body}".encode(), hashlib.sha256).hexdigest()
    return body, {"Stripe-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"}


def _event(type_: str, payment_status: str = "paid"):
    return {"id": "evt_1", "object": "event", "type": type_,
            "data": {"object": {"id": "cs_test_1", "object": "checkout.session", "payment_status": payment_status}}}


@pytest.fixture
def hooks(monkeypatch):
    calls = []

    async def paid(sid):
        calls.append(("paid", sid))

    async def expired(sid):
        calls.append(("expired", sid))

    monkeypatch.setattr(store, "mark_paid", paid)
    monkeypatch.setattr(store, "mark_expired", expired)
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", WHSEC)
    return calls


def test_webhook_completed_paid(hooks):
    body, h = _signed(_event("checkout.session.completed"))
    r = TestClient(server.app).post("/api/webhook/stripe", content=body, headers=h)
    assert r.status_code == 200, r.text
    assert hooks == [("paid", "cs_test_1")]


def test_webhook_completed_unpaid_is_ignored(hooks):
    body, h = _signed(_event("checkout.session.completed", "unpaid"))
    assert TestClient(server.app).post("/api/webhook/stripe", content=body, headers=h).status_code == 200
    assert hooks == []


def test_webhook_async_success_and_expired(hooks):
    c = TestClient(server.app)
    for t in ("checkout.session.async_payment_succeeded", "checkout.session.expired"):
        body, h = _signed(_event(t))
        assert c.post("/api/webhook/stripe", content=body, headers=h).status_code == 200
    assert hooks == [("paid", "cs_test_1"), ("expired", "cs_test_1")]


def test_webhook_rejects_bad_signature(hooks):
    body, h = _signed(_event("checkout.session.completed"), secret="whsec_wrong")
    assert TestClient(server.app).post("/api/webhook/stripe", content=body, headers=h).status_code == 400
    assert TestClient(server.app).post("/api/webhook/stripe", content=body).status_code == 400
    assert hooks == []


def test_webhook_rejects_when_secret_missing(hooks, monkeypatch):
    monkeypatch.delenv("STRIPE_WEBHOOK_SECRET")
    body, h = _signed(_event("checkout.session.completed"))
    assert TestClient(server.app).post("/api/webhook/stripe", content=body, headers=h).status_code == 400
    assert hooks == []


# ---------- S3-compatible storage ----------
@pytest.fixture
def s3(monkeypatch):
    for k, v in {"S3_BUCKET": "leabatna-test", "S3_ACCESS_KEY_ID": "AKIATEST", "S3_SECRET_ACCESS_KEY": "secret",
                 "S3_ENDPOINT_URL": "https://example.r2.cloudflarestorage.com", "S3_REGION": "auto"}.items():
        monkeypatch.setenv(k, v)
    client = store.init_storage(force=True)
    with Stubber(client) as stub:
        yield stub
    store._s3 = None


def test_put_object(s3):
    s3.add_response("put_object", {}, {"Bucket": "leabatna-test", "Key": "leabatna/products/u/x.jpg",
                                       "Body": b"img", "ContentType": "image/jpeg"})
    assert store.put_object("leabatna/products/u/x.jpg", b"img", "image/jpeg") == {"path": "leabatna/products/u/x.jpg", "size": 3}


def test_get_object_missing(s3):
    s3.add_client_error("get_object", service_error_code="NoSuchKey", http_status_code=404)
    with pytest.raises(store.ObjectNotFound):
        store.get_object("leabatna/nope.jpg")


def test_init_storage_requires_bucket(monkeypatch):
    monkeypatch.delenv("S3_BUCKET", raising=False)
    store._s3 = None
    with pytest.raises(KeyError):
        store.init_storage()


# ---------- Resend email ----------
def _mock_resend(monkeypatch, handler):
    real = httpx.AsyncClient
    monkeypatch.setattr(security.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    monkeypatch.setattr(security, "RESEND_API_KEY", "re_test")
    monkeypatch.setattr(security, "EMAIL_FROM", "no-reply@example.com")
    monkeypatch.setattr(security, "EMAIL_FROM_NAME", "Leabatna")


def test_send_email_ok(monkeypatch):
    seen = {}

    def handler(req: httpx.Request):
        seen["url"], seen["auth"], seen["json"] = str(req.url), req.headers["authorization"], json.loads(req.content)
        return httpx.Response(200, json={"id": "email_1"})

    _mock_resend(monkeypatch, handler)
    asyncio.run(security.send_email(to="a@example.com", subject="رمز التحقق", html="<p>123456</p>"))
    assert seen["url"] == "https://api.resend.com/emails" and seen["auth"] == "Bearer re_test"
    assert seen["json"] == {"from": "Leabatna <no-reply@example.com>", "to": ["a@example.com"],
                            "subject": "رمز التحقق", "html": "<p>123456</p>"}


def test_send_email_rate_limited(monkeypatch):
    _mock_resend(monkeypatch, lambda req: httpx.Response(429, json={"name": "rate_limit_exceeded"}, headers={"retry-after": "2"}))
    with pytest.raises(HTTPException) as e:
        asyncio.run(security.send_email(to="a@example.com", subject="s", html="<p>x</p>"))
    assert e.value.status_code == 429


def test_send_email_unconfigured(monkeypatch):
    monkeypatch.setattr(security, "RESEND_API_KEY", "")
    with pytest.raises(HTTPException) as e:
        asyncio.run(security.send_email(to="a@example.com", subject="s", html="<p>x</p>"))
    assert e.value.status_code == 503
