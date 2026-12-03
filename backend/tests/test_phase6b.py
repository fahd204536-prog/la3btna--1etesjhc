# Iteration 16 — Phase 6b: security (strong pw, lockout, OTP signup/login/remember-device, forgot/reset, change pw/email, owner unlock/otp-exempt),
# unlimited participants (hiking), organizer edit/cancel (notifications, system chat msg, venue-linked fee refund note).
import hashlib
import os
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
SECRET = os.environ.get("JWT_SECRET")
CODE = "123456"
TS = str(int(time.time()))
T = {"email": f"delivered+t6b{TS}@resend.dev", "pw": "TestPass1"}
H, S = {}, {"acts": [], "users": [], "bookings": [], "emails": []}

# INPROC=1 → run against the FastAPI app in-process with send_email stubbed (provider rate-limit 429 workaround).
if os.environ.get("INPROC"):
    import sys
    sys.path.insert(0, "/app/backend")
    from fastapi.testclient import TestClient
    import server  # noqa: E402
    import security  # noqa: E402
    SENT = []

    async def _fake_send(*, to, subject, html):
        security._assert_safe_email(subject, html)
        SENT.append(to)

    security.send_email = _fake_send
    requests = TestClient(server.app).__enter__()  # noqa: F811


def nap(s):
    if not os.environ.get("INPROC"):
        time.sleep(s)


def hh(c):
    return hashlib.sha256(f"{c}:{SECRET}".encode()).hexdigest()


def set_code(flt):
    nap(1.2)
    r = mdb.otps.update_one(flt, {"$set": {"code_hash": hh(CODE), "tries": 0}})
    assert r.matched_count == 1, f"no otp doc for {flt}"


def login(email, pw, **kw):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": pw, **kw})


def auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def future(days=3, hour=17):
    return (datetime.now(timezone.utc) + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0).isoformat()


def act_body(game="football", **kw):
    b = {"game_key": game, "title": f"TEST_6b {game} {TS}", "mode": "in_person", "region": "الرياض", "city": "الرياض",
         "district": "الملقا", "lat": 24.8, "lng": 46.6, "starts_at": future(), "max_participants": 4, "audience": "men"}
    if game in ("hiking", "running"):
        b.pop("audience")
    b.update(kw)
    return b


def create_act(h, **kw):
    r = requests.post(f"{API}/activities", headers=h, json=act_body(**kw))
    assert r.status_code == 200, r.text
    S["acts"].append(r.json()["id"])
    return r.json()


def join_and_accept(aid, ph, accept=True):
    r = requests.post(f"{API}/activities/{aid}/join", headers=ph)
    assert r.status_code == 200, r.text
    jr = mdb.join_requests.find_one({"activity_id": aid, "status": "pending"})
    if accept:
        r = requests.post(f"{API}/requests/{jr['_id']}/accept", headers=H["org"])
        assert r.status_code == 200, r.text
    return str(jr["_id"])


@pytest.fixture(scope="module", autouse=True)
def setup():
    for k, e, p in [("owner", "owner@leabatna.com", "Owner123"), ("org", "organizer@leabatna.com", "Organizer123"),
                    ("p1", "player@leabatna.com", "Player123"), ("p2", "player2@leabatna.com", "Player123")]:
        r = login(e, p)
        assert r.status_code == 200 and "token" in r.json(), r.text
        H[k] = auth(r.json()["token"])
    snap = {u["_id"]: (u.get("dues", 0), u.get("credit", 0)) for u in mdb.users.find({"email": {"$in": ["organizer@leabatna.com", "player@leabatna.com"]}})}
    games = {g["key"]: g.get("allow_unlimited") for g in mdb.games.find()}
    yield
    # cleanup — only what we created
    for b in S["bookings"]:
        requests.post(f"{API}/bookings/{b}/cancel", headers=H["org"])
    refs = S["acts"] + S["bookings"]
    mdb.fee_ledger.delete_many({"ref_id": {"$in": refs}})
    mdb.venue_fees.delete_many({"booking_id": {"$in": S["bookings"]}})
    mdb.bookings.delete_many({"_id": {"$in": [ObjectId(b) for b in S["bookings"]]}})
    for uid, (d, c) in snap.items():
        mdb.users.update_one({"_id": uid}, {"$set": {"dues": d, "credit": c}})
    oids = [ObjectId(a) for a in S["acts"]]
    mdb.messages.delete_many({"activity_id": {"$in": S["acts"]}})
    mdb.join_requests.delete_many({"activity_id": {"$in": S["acts"]}})
    mdb.notifications.delete_many({"activity_id": {"$in": refs}})
    mdb.notifications.delete_many({"body": {"$regex": f"TEST_6b .* {TS}"}})
    mdb.activities.delete_many({"_id": {"$in": oids}})
    for k, v in games.items():
        mdb.games.update_one({"key": k}, {"$set": {"allow_unlimited": v}})
    uids = [u["_id"] for u in mdb.users.find({"email": {"$in": S["emails"] + [T["email"]]}})]
    mdb.trusted_devices.delete_many({"user_id": {"$in": [str(u) for u in uids]}})
    mdb.otps.delete_many({"email": {"$in": S["emails"] + [T["email"]]}})
    mdb.login_attempts.delete_many({"email": {"$in": S["emails"] + [T["email"]]}})
    mdb.users.delete_many({"_id": {"$in": uids}})
    mdb.users.update_one({"role": "owner", "name": "مالك لعبتنا"}, {"$set": {"email": "owner@leabatna.com", "otp_exempt": True}})
    mdb.otps.delete_many({"user_id": {"$in": [str(u["_id"]) for u in mdb.users.find({"email": "owner@leabatna.com"})]}})


# ---------- Signup OTP ----------
class TestSignupLogin:
    def test_weak_password_rejected(self):
        r = requests.post(f"{API}/auth/register", json={"name": "TEST_6b", "email": T["email"], "password": "abcdefgh",
                                                       "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
        assert r.status_code == 422, r.text
        assert "8" in r.text

    def test_signup_requires_otp(self):
        r = requests.post(f"{API}/auth/register", json={"name": "TEST_6b user", "email": T["email"], "password": T["pw"],
                                                       "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["otp_required"] is True and d["purpose"] == "signup" and "token" not in d
        u = mdb.users.find_one({"email": T["email"]})
        assert u["email_verified"] is False
        T["uid"] = str(u["_id"])

    def test_login_unverified_asks_signup_otp(self):
        r = login(T["email"], T["pw"])
        assert r.status_code == 200 and r.json().get("purpose") == "signup", r.text

    def test_verify_wrong_then_right(self):
        set_code({"email": T["email"], "purpose": "signup"})
        r = requests.post(f"{API}/auth/otp/verify", json={"email": T["email"], "purpose": "signup", "code": "000000"})
        assert r.status_code == 400 and "4" in r.json()["detail"], r.text
        r = requests.post(f"{API}/auth/otp/verify", json={"email": T["email"], "purpose": "signup", "code": CODE})
        assert r.status_code == 200 and "token" in r.json(), r.text
        assert mdb.users.find_one({"email": T["email"]})["email_verified"] is True

    def test_login_otp_and_remember_device(self):
        nap(25)
        r = login(T["email"], T["pw"])
        assert r.status_code == 200 and r.json().get("purpose") == "login" and "token" not in r.json(), r.text
        r2 = requests.post(f"{API}/auth/otp/resend", json={"email": T["email"], "purpose": "login"})
        assert r2.status_code == 429, r2.text
        set_code({"email": T["email"], "purpose": "login"})
        r = requests.post(f"{API}/auth/otp/verify", json={"email": T["email"], "purpose": "login", "code": CODE, "remember_device": True})
        assert r.status_code == 200 and r.json().get("device_token"), r.text
        T["dev"] = r.json()["device_token"]
        T["tok"] = r.json()["token"]
        r = login(T["email"], T["pw"], device_token=T["dev"])
        assert r.status_code == 200 and "token" in r.json(), r.text
        r = login(T["email"], T["pw"], device_token="bogus")
        assert r.json().get("otp_required") is True

    def test_lockout_and_owner_unlock(self):
        codes = [login(T["email"], "WrongPass9").status_code for _ in range(5)]
        assert codes == [401, 401, 401, 401, 429], codes
        r = login(T["email"], T["pw"], device_token=T["dev"])
        assert r.status_code == 429 and "دقيقة" in r.json()["detail"], r.text
        det = requests.get(f"{API}/admin/users/{T['uid']}", headers=H["owner"])
        assert det.status_code == 200 and det.json()["locked_until"], det.text
        assert requests.post(f"{API}/admin/users/{T['uid']}/unlock", headers=H["p1"]).status_code == 403
        r = requests.post(f"{API}/admin/users/{T['uid']}/unlock", headers=H["owner"])
        assert r.status_code == 200, r.text
        r = login(T["email"], T["pw"], device_token=T["dev"])
        assert r.status_code == 200 and "token" in r.json(), r.text

    def test_success_resets_fail_count(self):
        login(T["email"], "WrongPass9")
        login(T["email"], T["pw"], device_token=T["dev"])
        assert mdb.login_attempts.find_one({"email": T["email"]}) is None

    def test_otp_exempt_toggle(self):
        r = requests.put(f"{API}/admin/users/{T['uid']}/otp-exempt", headers=H["owner"], json={"on": True})
        assert r.status_code == 200, r.text
        r = login(T["email"], T["pw"])
        assert "token" in r.json(), r.text
        requests.put(f"{API}/admin/users/{T['uid']}/otp-exempt", headers=H["owner"], json={"on": False})
        assert mdb.users.find_one({"email": T["email"]})["otp_exempt"] is False


# ---------- Forgot / change password / change email ----------
class TestPasswordEmail:
    def test_forgot_reset(self):
        assert requests.post(f"{API}/auth/forgot", json={"email": "nobody_x@leabatna.com"}).json()["ok"] is True
        nap(25)
        r = requests.post(f"{API}/auth/forgot", json={"email": T["email"]})
        assert r.status_code == 200, r.text
        set_code({"email": T["email"], "purpose": "reset"})
        r = requests.post(f"{API}/auth/reset", json={"email": T["email"], "code": CODE, "new_password": "short1"})
        assert r.status_code == 422
        r = requests.post(f"{API}/auth/reset", json={"email": T["email"], "code": CODE, "new_password": "Reset1234"})
        assert r.status_code == 200, r.text
        T["pw"] = "Reset1234"
        assert mdb.trusted_devices.count_documents({"user_id": T["uid"]}) == 0
        r = requests.post(f"{API}/auth/reset", json={"email": T["email"], "code": CODE, "new_password": "Reset1234"})
        assert r.status_code == 400  # code consumed

    def test_change_password(self):
        requests.put(f"{API}/admin/users/{T['uid']}/otp-exempt", headers=H["owner"], json={"on": True})
        h = auth(login(T["email"], T["pw"]).json()["token"])
        T["h"] = h
        assert requests.post(f"{API}/auth/change-password", headers=h, json={"current_password": "x", "new_password": "Change123"}).status_code == 400
        assert requests.post(f"{API}/auth/change-password", headers=h, json={"current_password": T["pw"], "new_password": "nodigits"}).status_code == 422
        r = requests.post(f"{API}/auth/change-password", headers=h, json={"current_password": T["pw"], "new_password": "Change123"})
        assert r.status_code == 200, r.text
        T["pw"] = "Change123"
        assert "token" in login(T["email"], T["pw"]).json()

    def test_change_email_user(self):
        new = f"delivered+t6bn{TS}@resend.dev"
        S["emails"].append(new)
        assert requests.post(f"{API}/auth/email/change", headers=T["h"], json={"new_email": new, "password": "bad"}).status_code == 400
        assert requests.post(f"{API}/auth/email/change", headers=T["h"], json={"new_email": "player@leabatna.com", "password": T["pw"]}).status_code == 400
        nap(25)
        r = requests.post(f"{API}/auth/email/change", headers=T["h"], json={"new_email": new, "password": T["pw"]})
        assert r.status_code == 200 and r.json()["otp_required"], r.text
        set_code({"user_id": T["uid"], "purpose": "email"})
        r = requests.post(f"{API}/auth/email/verify", headers=T["h"], json={"code": CODE})
        assert r.status_code == 200 and r.json()["email"] == new, r.text
        S["emails"].append(T["email"])
        T["email"] = new

    def test_change_email_owner_disables_exempt(self):
        nap(30)
        new = f"delivered+t6bo{TS}@resend.dev"
        S["emails"].append(new)
        r = requests.post(f"{API}/auth/email/change", headers=H["owner"], json={"new_email": new, "password": "Owner123"})
        assert r.status_code == 200, r.text
        own = mdb.users.find_one({"email": "owner@leabatna.com"})
        set_code({"user_id": str(own["_id"]), "purpose": "email"})
        r = requests.post(f"{API}/auth/email/verify", headers=H["owner"], json={"code": CODE})
        try:
            assert r.status_code == 200, r.text
            u = mdb.users.find_one({"_id": own["_id"]})
            assert u["email"] == new and u["otp_exempt"] is False
            assert login(new, "Owner123").json().get("otp_required") is True
        finally:
            mdb.users.update_one({"_id": own["_id"]}, {"$set": {"email": "owner@leabatna.com", "otp_exempt": True}})
            mdb.otps.delete_many({"email": new})
        assert "token" in login("owner@leabatna.com", "Owner123").json()


# ---------- Unlimited ----------
class TestUnlimited:
    def test_unlimited_not_allowed_for_football(self):
        r = requests.post(f"{API}/activities", headers=H["org"], json=act_body(unlimited=True))
        assert r.status_code == 400, r.text

    def test_unlimited_hiking_join_confirm(self):
        a = create_act(H["org"], game="hiking", unlimited=True, max_participants=2)
        assert a["unlimited"] is True and a["is_full"] is False
        join_and_accept(a["id"], H["p1"])
        join_and_accept(a["id"], H["p2"])
        g = requests.get(f"{API}/activities/{a['id']}", headers=H["org"]).json()
        assert g["is_full"] is False and len(g["participants"]) == 3
        r = requests.post(f"{API}/activities/{a['id']}/confirm", headers=H["org"], json={})
        assert r.status_code == 200 and r.json()["status"] == "confirmed", r.text

    def test_admin_toggle_allow_unlimited(self):
        g = [x for x in requests.get(f"{API}/admin/games", headers=H["owner"]).json() if x["key"] == "football"][0]
        body = {k: g[k] for k in ("name", "icon", "image", "gender_policy", "hidden")}
        r = requests.put(f"{API}/admin/games/football", headers=H["owner"], json={**body, "allow_unlimited": True})
        assert r.status_code == 200 and r.json()["allow_unlimited"] is True, r.text
        a = create_act(H["org"], unlimited=True)
        assert a["unlimited"] is True
        requests.put(f"{API}/admin/games/football", headers=H["owner"], json={**body, "allow_unlimited": False})
        assert mdb.games.find_one({"key": "football"})["allow_unlimited"] is False


# ---------- Organizer edit / cancel ----------
class TestOrganizer:
    def test_edit_rules_and_notify(self):
        a = create_act(H["org"])
        aid = a["id"]
        assert requests.put(f"{API}/activities/{aid}", headers=H["p1"], json={"title": "TEST_6b hack"}).status_code == 403
        # audience change w/o participants but different from organizer gender
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"audience": "women"})
        assert r.status_code == 400, r.text
        join_and_accept(aid, H["p1"])
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"audience": "women"})
        assert r.status_code == 400 and "قبول" in r.json()["detail"], r.text
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"unlimited": True})
        assert r.status_code == 400
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"max_participants": 2})
        assert r.status_code == 200, r.text
        new_start = future(days=4, hour=18)
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"starts_at": new_start, "max_participants": 6})
        assert r.status_code == 200, r.text
        ch = r.json()["changes"]
        assert any("تغيّر الموعد إلى" in c for c in ch) and any("6" in c for c in ch), ch
        p1 = mdb.users.find_one({"email": "player@leabatna.com"})
        n = mdb.notifications.find_one({"user_id": str(p1["_id"]), "activity_id": aid, "type": "activity_update", "body": {"$regex": "تغيّر الموعد"}})
        assert n and "تغيّر الموعد" in n["body"], n
        m = mdb.messages.find_one({"activity_id": aid, "system": True})
        assert m and "عدّل المنظم" in m["text"]
        msgs = requests.get(f"{API}/activities/{aid}/messages", headers=H["org"])
        assert msgs.status_code == 200 and any(x.get("system") for x in (msgs.json() if isinstance(msgs.json(), list) else msgs.json().get("messages", [])))
        S["edit_aid"] = aid

    def test_count_below_accepted(self):
        aid = S["edit_aid"]
        requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"max_participants": 2})
        # 2 participants -> 2 ok; can't test <2 via ge=2 → validate with accepted=3
        r = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"max_participants": 1})
        assert r.status_code == 422

    def test_cancel_hidden_and_pending_rejected(self):
        a = create_act(H["org"])
        aid = a["id"]
        jr = join_and_accept(aid, H["p1"], accept=False)
        assert requests.post(f"{API}/activities/{aid}/cancel", headers=H["org"], json={"reason": "x"}).status_code == 422
        r = requests.post(f"{API}/activities/{aid}/cancel", headers=H["org"], json={"reason": "TEST_6b سبب"})
        assert r.status_code == 200 and r.json()["note"] is None, r.text
        assert mdb.join_requests.find_one({"_id": ObjectId(jr)})["status"] == "rejected"
        ex = requests.get(f"{API}/activities", headers=H["p1"]).json()
        ex = ex if isinstance(ex, list) else ex.get("items", [])
        assert aid not in [x["id"] for x in ex]
        assert mdb.notifications.find_one({"activity_id": aid, "type": "activity_cancelled"})
        assert mdb.messages.find_one({"activity_id": aid, "system": True, "text": {"$regex": "أُلغي"}})
        assert requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"title": "TEST_6b z"}).status_code == 400
        assert requests.post(f"{API}/activities/{aid}/join", headers=H["p1"]).status_code == 400
        g = requests.get(f"{API}/activities/{aid}", headers=H["org"]).json()
        assert g["status"] == "cancelled"

    def test_cancel_venue_linked_refund(self):
        vs = requests.get(f"{API}/venues").json()
        v = requests.get(f"{API}/venues/{[x for x in vs if 'النخبة' in x['name']][0]['id']}").json()
        c = [x for x in v["courts"] if x["sport"] == "football" and x["gender"] == "men"][0]
        day = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=5)
        while day.weekday() == 4:
            day += timedelta(days=1)
        slots = requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day.isoformat()}).json()
        start = [s for s in slots if s.get("available", True)][-1]["start"]
        r = requests.post(f"{API}/bookings", headers=H["org"], json={"court_id": c["id"], "date": day.isoformat(), "start": start,
                                                                    "payment_method": "venue", "return_url": BASE_URL})
        if r.status_code != 200:
            pytest.skip(f"booking failed: {r.text}")
        bid = r.json()["booking"]["id"]
        S["bookings"].append(bid)
        a = create_act(H["org"], booking_id=bid, starts_at=future(days=5))
        join_and_accept(a["id"], H["p1"])
        assert mdb.fee_ledger.find_one({"ref_id": a["id"], "kind": "fee"})
        r = requests.post(f"{API}/activities/{a['id']}/cancel", headers=H["org"], json={"reason": "TEST_6b ملعب"})
        assert r.status_code == 200 and r.json()["note"], r.text
        assert mdb.fee_ledger.find_one({"ref_id": a["id"], "kind": "fee"})["refunded"] is True
        assert mdb.fee_ledger.find_one({"ref_id": a["id"], "kind": "refund"})
