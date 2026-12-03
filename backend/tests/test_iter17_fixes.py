# Iteration 17 — re-verify iter-16 fixes: email 429 → HTTP 429 Arabic, change-password revokes trusted devices,
# per-user email-change OTP key (chg:<uid>), activity PUT without starts_at keeps the original time.
# Run: INPROC=1 pytest tests/test_iter17_fixes.py -n 0   (send_email stubbed in-process; no real emails)
import asyncio
import hashlib
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import bcrypt
import httpx
import pytest
from bson import ObjectId
from fastapi import HTTPException
from pymongo import MongoClient

sys.path.insert(0, "/app/backend")
from fastapi.testclient import TestClient  # noqa: E402
import server  # noqa: E402
import security  # noqa: E402

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
SECRET = os.environ["JWT_SECRET"]
TS = str(int(time.time()))
REAL_SEND = security.send_email
SENT = []


async def _fake_send(*, to, subject, html):
    security._assert_safe_email(subject, html)
    SENT.append(to)


security.send_email = _fake_send
C = TestClient(server.app).__enter__()
API = "/api"
CREATED = {"users": [], "acts": []}


def hh(c):
    return hashlib.sha256(f"{c}:{SECRET}".encode()).hexdigest()


def mk_user(tag, exempt=True):
    email = f"delivered+t17{tag}{TS}@resend.dev"
    now = datetime.now(timezone.utc).isoformat()
    pv = (mdb.settings.find_one({}, {"pledge_version": 1}) or {}).get("pledge_version", 1)
    uid = mdb.users.insert_one({"name": f"TEST_17 {tag}", "email": email, "password_hash": bcrypt.hashpw(b"TestPass1", bcrypt.gensalt()).decode(),
                                "role": "user", "status": "active", "email_verified": True, "otp_exempt": exempt, "dob": "1995-01-01",
                                "gender": "male", "pledge_version": pv, "pledge_accepted_at": now, "created_at": now}).inserted_id
    CREATED["users"].append(uid)
    return str(uid), email


def auth(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    uids = [str(u) for u in CREATED["users"]]
    emails = [u["email"] for u in mdb.users.find({"_id": {"$in": CREATED["users"]}})]
    mdb.trusted_devices.delete_many({"user_id": {"$in": uids}})
    mdb.otps.delete_many({"$or": [{"user_id": {"$in": uids}}, {"email": {"$in": emails + [f"chg:{u}" for u in uids]}}]})
    mdb.login_attempts.delete_many({"email": {"$in": emails}})
    mdb.users.delete_many({"_id": {"$in": CREATED["users"]}})
    aids = CREATED["acts"]
    mdb.messages.delete_many({"activity_id": {"$in": aids}})
    mdb.notifications.delete_many({"activity_id": {"$in": aids}})
    mdb.join_requests.delete_many({"activity_id": {"$in": aids}})
    mdb.activities.delete_many({"_id": {"$in": [ObjectId(a) for a in aids]}})
    C.__exit__(None, None, None)


# ---------- send_email: provider 429 → HTTP 429 ----------
def _run_send(handler):
    orig = httpx.AsyncClient

    class Patched(orig):
        def __init__(self, *a, **kw):
            kw["transport"] = httpx.MockTransport(handler)
            super().__init__(*a, **kw)

    security.httpx.AsyncClient = Patched
    try:
        asyncio.run(REAL_SEND(to="delivered@resend.dev", subject="رمز — لعبتنا", html=security.otp_html("x", "123456", "login")))
    finally:
        security.httpx.AsyncClient = orig


class TestEmail429:
    def test_429_with_retry_after(self):
        with pytest.raises(HTTPException) as e:
            _run_send(lambda r: httpx.Response(429, json={"code": "rate_limited"}, headers={"retry-after": "30"}))
        assert e.value.status_code == 429
        assert "خدمة البريد مزدحمة حالياً" in e.value.detail and "30 ثانية" in e.value.detail and "ثم أعد المحاولة" in e.value.detail, e.value.detail

    def test_429_no_retry_after(self):
        with pytest.raises(HTTPException) as e:
            _run_send(lambda r: httpx.Response(429, text="slow down"))
        assert e.value.status_code == 429 and "انتظر دقيقة" in e.value.detail, e.value.detail

    def test_rate_limited_code_other_status(self):
        with pytest.raises(HTTPException) as e:
            _run_send(lambda r: httpx.Response(400, json={"code": "rate_limited"}))
        assert e.value.status_code == 429

    def test_500_still_503(self):
        with pytest.raises(HTTPException) as e:
            _run_send(lambda r: httpx.Response(500, json={"code": "x"}))
        assert e.value.status_code == 503

    def test_endpoint_forgot_returns_429(self):
        _, email = mk_user("rl")

        async def rl(**kw):
            raise HTTPException(429, "خدمة البريد مزدحمة حالياً — انتظر 30 ثانية ثم أعد المحاولة")
        security.send_email = rl
        try:
            r = C.post(f"{API}/auth/forgot", json={"email": email})
        finally:
            security.send_email = _fake_send
        assert r.status_code == 429 and "مزدحمة" in r.json()["detail"], r.text


# ---------- change-password revokes trusted devices ----------
class TestChangePwDevices:
    def test_change_password_revokes_devices(self):
        uid, email = mk_user("cp", exempt=False)
        r = C.post(f"{API}/auth/login", json={"email": email, "password": "TestPass1"})
        assert r.status_code == 200 and r.json().get("otp_required"), r.text
        mdb.otps.update_one({"email": email, "purpose": "login"}, {"$set": {"code_hash": hh("123456"), "tries": 0}})
        r = C.post(f"{API}/auth/otp/verify", json={"email": email, "purpose": "login", "code": "123456", "remember_device": True})
        assert r.status_code == 200 and r.json().get("device_token"), r.text
        dev, tok = r.json()["device_token"], r.json()["token"]
        assert mdb.trusted_devices.count_documents({"user_id": uid}) == 1
        assert "token" in C.post(f"{API}/auth/login", json={"email": email, "password": "TestPass1", "device_token": dev}).json()
        r = C.post(f"{API}/auth/change-password", headers=auth(tok), json={"current_password": "TestPass1", "new_password": "Change123"})
        assert r.status_code == 200, r.text
        assert mdb.trusted_devices.count_documents({"user_id": uid}) == 0
        r = C.post(f"{API}/auth/login", json={"email": email, "password": "Change123", "device_token": dev})
        assert r.status_code == 200 and r.json().get("otp_required") is True and "token" not in r.json(), r.text


# ---------- email change keyed per user ----------
class TestEmailChangePerUser:
    def test_two_users_same_new_email(self):
        ua, ea = mk_user("ea")
        ub, eb = mk_user("eb")
        ta = C.post(f"{API}/auth/login", json={"email": ea, "password": "TestPass1"}).json()["token"]
        tb = C.post(f"{API}/auth/login", json={"email": eb, "password": "TestPass1"}).json()["token"]
        new = f"delivered+t17new{TS}@resend.dev"
        for t in (ta, tb):
            r = C.post(f"{API}/auth/email/change", headers=auth(t), json={"new_email": new, "password": "TestPass1"})
            assert r.status_code == 200 and r.json()["otp_required"] and r.json()["email"] == new, r.text
        da = mdb.otps.find_one({"email": f"chg:{ua}", "purpose": "email"})
        db_ = mdb.otps.find_one({"email": f"chg:{ub}", "purpose": "email"})
        assert da and db_ and da["new_email"] == new and db_["new_email"] == new and da["user_id"] == ua and db_["user_id"] == ub
        assert mdb.otps.count_documents({"email": new}) == 0
        # resend within 60 s → 429
        r = C.post(f"{API}/auth/email/change", headers=auth(ta), json={"new_email": new, "password": "TestPass1"})
        assert r.status_code == 429, r.text
        mdb.otps.update_one({"_id": da["_id"]}, {"$set": {"code_hash": hh("111111")}})
        mdb.otps.update_one({"_id": db_["_id"]}, {"$set": {"code_hash": hh("222222")}})
        assert C.post(f"{API}/auth/email/verify", headers=auth(ta), json={"code": "222222"}).status_code == 400  # B's code doesn't work for A
        r = C.post(f"{API}/auth/email/verify", headers=auth(ta), json={"code": "111111"})
        assert r.status_code == 200 and r.json()["email"] == new, r.text
        assert mdb.users.find_one({"_id": ObjectId(ua)})["email"] == new
        r = C.post(f"{API}/auth/email/verify", headers=auth(tb), json={"code": "222222"})
        assert r.status_code == 400 and "مستخدم" in r.json()["detail"], r.text
        assert mdb.users.find_one({"_id": ObjectId(ub)})["email"] == eb
        assert "token" in C.post(f"{API}/auth/login", json={"email": new, "password": "TestPass1"}).json()


# ---------- activity PUT without starts_at keeps off-grid time ----------
class TestEditKeepsTime:
    def test_put_without_starts_at(self):
        tok = C.post(f"{API}/auth/login", json={"email": "organizer@leabatna.com", "password": "Organizer123"}).json()["token"]
        st = (datetime.now(timezone.utc) + timedelta(days=3)).replace(hour=14, minute=13, second=0, microsecond=0).isoformat()
        r = C.post(f"{API}/activities", headers=auth(tok), json={"game_key": "football", "title": f"TEST_17 edit {TS}", "mode": "in_person",
                                                                 "region": "الرياض", "city": "الرياض", "district": "الملقا", "lat": 24.8, "lng": 46.6,
                                                                 "starts_at": st, "max_participants": 6, "audience": "men"})
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        CREATED["acts"].append(aid)
        orig = mdb.activities.find_one({"_id": ObjectId(aid)})["starts_at"]
        r = C.put(f"{API}/activities/{aid}", headers=auth(tok), json={"title": f"TEST_17 edit2 {TS}", "max_participants": 6})
        assert r.status_code == 200, r.text
        a = mdb.activities.find_one({"_id": ObjectId(aid)})
        assert a["starts_at"] == orig and a["title"].startswith("TEST_17 edit2")
        assert not any("الموعد" in c for c in r.json()["changes"]), r.json()["changes"]
