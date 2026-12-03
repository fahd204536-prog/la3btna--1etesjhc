# Iteration 18 — Phase 6c: player levels + activity min_level/age (soft warnings), ads (CRUD/targeting/tracking/report/stats), referrals.
# Run: INPROC=1 pytest tests/test_phase6c.py  (in-process with send_email stubbed) or against public URL.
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
TS = str(int(time.time()))
H, S = {}, {"acts": [], "ads": [], "users": []}
KSA = timezone(timedelta(hours=3))

if os.environ.get("INPROC"):
    import sys
    sys.path.insert(0, "/app/backend")
    from fastapi.testclient import TestClient
    import server  # noqa: E402
    import security  # noqa: E402

    async def _fake_send(*, to, subject, html):
        pass

    security.send_email = _fake_send
    requests = TestClient(server.app).__enter__()  # noqa: F811


def hh(c):
    return hashlib.sha256(f"{c}:{SECRET}".encode()).hexdigest()


def login(e, p):
    return requests.post(f"{API}/auth/login", json={"email": e, "password": p})


def auth(t):
    return {"Authorization": f"Bearer {t}"}


def day(off=0):
    return (datetime.now(KSA) + timedelta(days=off)).strftime("%Y-%m-%d")


def act_body(**kw):
    b = {"game_key": "football", "title": f"TEST_6c {TS}", "mode": "in_person", "region": "الرياض", "city": "الرياض",
         "district": "الملقا", "lat": 24.8, "lng": 46.6, "max_participants": 4, "audience": "men",
         "starts_at": (datetime.now(timezone.utc) + timedelta(days=3)).replace(minute=0, second=0, microsecond=0).isoformat()}
    b.update(kw)
    return b


def ad_body(**kw):
    b = {"advertiser": "TEST_adv", "phone": "0500000000", "image": "https://example.com/a.png", "title": f"TEST_ad {TS}",
         "text": "x", "action": "link", "target": "https://example.com", "placement": "home", "starts_on": day(-1), "ends_on": day(5), "price": 100}
    b.update(kw)
    return b


@pytest.fixture(scope="module", autouse=True)
def setup():
    for k, e, p in [("owner", "owner@leabatna.com", "Owner123"), ("org", "organizer@leabatna.com", "Organizer123"),
                    ("p1", "player@leabatna.com", "Player123"), ("p2", "player2@leabatna.com", "Player123")]:
        r = login(e, p)
        assert r.status_code == 200 and "token" in r.json(), r.text
        H[k] = auth(r.json()["token"])
    seeds = list(mdb.users.find({"email": {"$in": ["organizer@leabatna.com", "player@leabatna.com", "player2@leabatna.com", "owner@leabatna.com"]}}))
    snap = {u["_id"]: {k: u.get(k) for k in ("credit", "levels", "referral_count", "referral_earned")} for u in seeds}
    had_reward = "referral_reward" in (mdb.settings.find_one({"key": "app"}) or {})
    yield
    oids = [ObjectId(a) for a in S["acts"]]
    mdb.messages.delete_many({"activity_id": {"$in": S["acts"]}})
    mdb.join_requests.delete_many({"activity_id": {"$in": S["acts"]}})
    mdb.notifications.delete_many({"activity_id": {"$in": S["acts"]}})
    mdb.activities.delete_many({"_id": {"$in": oids}})
    for a in S["ads"]:
        mdb.ads.delete_one({"_id": ObjectId(a)})
        mdb.ad_views.delete_many({"ad_id": a})
        mdb.ad_clicks.delete_many({"ad_id": a})
    for u in S["users"]:
        mdb.fee_ledger.delete_many({"kind": "referral", "ref_id": u})
        mdb.otps.delete_many({"email": mdb.users.find_one({"_id": ObjectId(u)}, {"email": 1})["email"]})
        mdb.users.delete_one({"_id": ObjectId(u)})
    mdb.notifications.delete_many({"title": "انضم صديقك — ربحت رصيد 🎉", "body": {"$regex": TS}})
    for uid, v in snap.items():
        st = {k: x for k, x in v.items() if x is not None}
        un = {k: "" for k, x in v.items() if x is None}
        upd = {}
        if st:
            upd["$set"] = st
        if un:
            upd["$unset"] = un
        mdb.users.update_one({"_id": uid}, upd)
    if not had_reward:
        mdb.settings.update_one({"key": "app"}, {"$unset": {"referral_reward": ""}})


# ---------- Levels ----------
class TestLevels:
    def test_set_levels(self):
        r = requests.put(f"{API}/me/levels", headers=H["p1"], json={"levels": {"football": "amateur"}})
        assert r.status_code == 200, r.text
        assert r.json()["levels"] == {"football": "amateur"}
        assert requests.get(f"{API}/auth/me", headers=H["p1"]).json()["levels"]["football"] == "amateur"

    def test_bad_level_and_game(self):
        assert requests.put(f"{API}/me/levels", headers=H["p1"], json={"levels": {"football": "god"}}).status_code == 422
        assert requests.put(f"{API}/me/levels", headers=H["p1"], json={"levels": {"nogame": "pro"}}).status_code == 400

    def test_activity_level_age_soft_warning(self):
        r = requests.post(f"{API}/activities", headers=H["org"], json=act_body(min_level="advanced", age_min=10, age_max=20))
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        S["acts"].append(aid)
        a = requests.get(f"{API}/activities/{aid}", headers=H["p1"]).json()
        a = a.get("activity", a)
        assert a["min_level"] == "advanced" and a["age_min"] == 10 and a["age_max"] == 20
        j = requests.post(f"{API}/activities/{aid}/join", headers=H["p1"])
        assert j.status_code == 200, j.text  # NOT blocked
        inc = requests.get(f"{API}/requests/incoming", headers=H["org"]).json()
        rq = [x for x in inc if x.get("activity_id") == aid]
        assert rq, inc[:1]
        assert rq[0]["user_level"] == "amateur"
        assert set(rq[0]["warnings"]) == {"المستوى أقل من المطلوب", "خارج الفئة العمرية"}
        # gender still hard block
        g = requests.post(f"{API}/activities/{aid}/join", headers=H["p2"])
        assert g.status_code in (400, 403), g.text
        # organizer edit: clear level / age
        e = requests.put(f"{API}/activities/{aid}", headers=H["org"], json={"min_level": "", "age_min": 0, "age_max": 0})
        assert e.status_code == 200, e.text
        d = mdb.activities.find_one({"_id": ObjectId(aid)})
        assert d.get("min_level") is None and d.get("age_min") is None and d.get("age_max") is None
        inc = requests.get(f"{API}/requests/incoming", headers=H["org"]).json()
        assert [x for x in inc if x.get("activity_id") == aid][0]["warnings"] == []

    def test_no_level_warning(self):
        mdb.users.update_one({"email": "player@leabatna.com"}, {"$set": {"levels": {}}})
        r = requests.post(f"{API}/activities", headers=H["org"], json=act_body(min_level="beginner", title=f"TEST_6c nolvl {TS}"))
        aid = r.json()["id"]
        S["acts"].append(aid)
        assert requests.post(f"{API}/activities/{aid}/join", headers=H["p1"]).status_code == 200
        inc = requests.get(f"{API}/requests/incoming", headers=H["org"]).json()
        assert [x for x in inc if x.get("activity_id") == aid][0]["warnings"] == ["لم يحدد مستواه"]

    def test_bad_age_range(self):
        r = requests.post(f"{API}/activities", headers=H["org"], json=act_body(age_min=30, age_max=20))
        assert r.status_code == 400


# ---------- Ads ----------
class TestAds:
    def test_validation(self):
        assert requests.post(f"{API}/admin/ads", headers=H["owner"], json=ad_body(target="http://x.com")).status_code == 400
        assert requests.post(f"{API}/admin/ads", headers=H["owner"], json=ad_body(starts_on=day(3), ends_on=day(1))).status_code == 400
        assert requests.post(f"{API}/admin/ads", headers=H["owner"], json=ad_body(starts_on="2026/1/1")).status_code == 422
        assert requests.post(f"{API}/admin/ads", headers=H["p1"], json=ad_body()).status_code == 403

    def test_crud_targeting_tracking_report_stats(self):
        mk = lambda **kw: requests.post(f"{API}/admin/ads", headers=H["owner"], json=ad_body(**kw))  # noqa: E731
        ids = {}
        for k, kw in {"all": {}, "female": {"gender": "female"}, "jeddah": {"regions": ["مكة المكرمة"]},
                      "future": {"starts_on": day(2), "ends_on": day(4)}, "padel": {"games": ["padel"], "placement": "feed"}}.items():
            r = mk(**kw)
            assert r.status_code == 200, r.text
            ids[k] = r.json()["id"]
            S["ads"].append(ids[k])
        got = {a["id"] for a in requests.get(f"{API}/ads", headers=H["p1"], params={"placement": "home", "region": "الرياض"}).json()}
        assert ids["all"] in got and ids["female"] not in got and ids["jeddah"] not in got and ids["future"] not in got
        got2 = {a["id"] for a in requests.get(f"{API}/ads", headers=H["p2"], params={"placement": "home", "region": "مكة المكرمة"}).json()}
        assert ids["female"] in got2 and ids["jeddah"] in got2
        feed = {a["id"] for a in requests.get(f"{API}/ads", headers=H["p1"], params={"placement": "feed", "game": "football"}).json()}
        assert ids["padel"] not in feed
        # tracking
        aid = ids["all"]
        for _ in range(3):
            requests.post(f"{API}/ads/{aid}/impression", headers=H["p1"])
        requests.post(f"{API}/ads/{aid}/impression", headers=H["p2"])
        requests.post(f"{API}/ads/{aid}/click", headers=H["p1"])
        rep = requests.get(f"{API}/admin/ads/{aid}/report", headers=H["owner"]).json()
        assert rep["impressions"] == 2 and rep["unique_users"] == 2 and rep["clicks"] == 1 and rep["ctr"] == 50.0, rep
        assert rep["by_day"][0]["day"] == day(0)
        # paid → stats
        before = requests.get(f"{API}/admin/stats", headers=H["owner"]).json()
        u = requests.put(f"{API}/admin/ads/{aid}", headers=H["owner"], json=ad_body(paid=True, price=123))
        assert u.status_code == 200
        ad = mdb.ads.find_one({"_id": ObjectId(aid)})
        assert ad["paid_at"] and ad["price"] == 123
        after = requests.get(f"{API}/admin/stats", headers=H["owner"]).json()
        S["stats"] = (before, after)
        lst = [a for a in requests.get(f"{API}/admin/ads", headers=H["owner"]).json() if a["id"] == aid][0]
        assert lst["impressions"] == 2 and lst["clicks"] == 1 and lst["active"] is True
        # delete
        assert requests.delete(f"{API}/admin/ads/{ids['future']}", headers=H["owner"]).status_code == 200
        assert requests.get(f"{API}/admin/ads/{ids['future']}/report", headers=H["owner"]).status_code == 404

    def test_stats_ads_revenue(self):
        before, after = S["stats"]
        print("STATS keys", list(after.keys()))
        def ads_amt(s):
            rev = s["revenue"]
            src = rev.get("sources", rev) if isinstance(rev, dict) else rev
            return [x for x in src if x["key"] == "ads"][0]
        assert ads_amt(after)["label"] == "الإعلانات"
        assert round(ads_amt(after)["amount"] - ads_amt(before)["amount"], 2) == 123


# ---------- Referrals ----------
class TestReferrals:
    def test_reward_setting(self):
        assert requests.put(f"{API}/admin/referral-reward", headers=H["owner"], json={"amount": 1.5}).status_code == 200
        assert requests.get(f"{API}/admin/referral-reward", headers=H["owner"]).json()["amount"] == 1.5
        assert requests.put(f"{API}/admin/referral-reward", headers=H["p1"], json={"amount": 9}).status_code == 403
        assert requests.put(f"{API}/admin/referral-reward", headers=H["owner"], json={"amount": -1}).status_code == 422

    def test_register_with_ref_verify_reward_once(self):
        me = requests.get(f"{API}/auth/me", headers=H["p1"]).json()
        code = me["ref_code"]
        assert code and code.startswith("L")
        ref0 = requests.get(f"{API}/me/referrals", headers=H["p1"]).json()
        assert ref0["code"] == code and ref0["reward"] == 1.5
        credit0 = mdb.users.find_one({"email": "player@leabatna.com"}).get("credit", 0)
        email = f"delivered+t6c{TS}@resend.dev"
        r = requests.post(f"{API}/auth/register", json={"name": f"TEST_ref {TS}", "email": email, "password": "TestPass1", "dob": "2000-01-01",
                                                        "gender": "male", "pledge_accepted": True, "ref_code": code.lower()})
        assert r.status_code == 200, r.text
        nu = mdb.users.find_one({"email": email})
        S["users"].append(str(nu["_id"]))
        assert nu["referred_by"] == me["id"]
        assert requests.get(f"{API}/me/referrals", headers=H["p1"]).json()["pending"] == ref0["pending"] + 1
        mdb.otps.update_one({"email": email, "purpose": "signup"}, {"$set": {"code_hash": hh("123456"), "tries": 0}})
        v = requests.post(f"{API}/auth/otp/verify", json={"email": email, "purpose": "signup", "code": "123456"})
        assert v.status_code == 200 and "token" in v.json(), v.text
        p = mdb.users.find_one({"email": "player@leabatna.com"})
        assert round(p.get("credit", 0) - credit0, 2) == 1.5
        assert mdb.fee_ledger.count_documents({"kind": "referral", "ref_id": str(nu["_id"])}) == 1
        assert mdb.notifications.count_documents({"user_id": me["id"], "title": "انضم صديقك — ربحت رصيد 🎉", "body": {"$regex": TS}}) == 1
        # second verify / login: no double reward
        mdb.otps.update_one({"email": email, "purpose": "signup"}, {"$set": {"code_hash": hh("123456"), "tries": 0, "expires_at": "2999"}}, upsert=False)
        requests.post(f"{API}/auth/otp/verify", json={"email": email, "purpose": "signup", "code": "123456"})
        assert mdb.fee_ledger.count_documents({"kind": "referral", "ref_id": str(nu["_id"])}) == 1
        r2 = requests.get(f"{API}/me/referrals", headers=H["p1"]).json()
        assert r2["count"] == ref0["count"] + 1 and r2["pending"] == ref0["pending"]
        st = requests.get(f"{API}/admin/stats", headers=H["owner"]).json()
        assert st["referrals"]["count"] >= 1 and st["referrals"]["credit_given"] >= 1.5, st.get("referrals")

    def test_otp_exempt_first_login_reward(self):
        code = requests.get(f"{API}/auth/me", headers=H["p2"]).json()["ref_code"]
        email = f"delivered+t6cx{TS}@resend.dev"
        r = requests.post(f"{API}/auth/register", json={"name": f"TEST_refx {TS}", "email": email, "password": "TestPass1", "dob": "2000-01-01",
                                                        "gender": "female", "pledge_accepted": True, "ref_code": code})
        assert r.status_code == 200, r.text
        nu = mdb.users.find_one({"email": email})
        S["users"].append(str(nu["_id"]))
        mdb.users.update_one({"_id": nu["_id"]}, {"$set": {"otp_exempt": True}})
        assert "token" in login(email, "TestPass1").json()
        assert "token" in login(email, "TestPass1").json()
        assert mdb.fee_ledger.count_documents({"kind": "referral", "ref_id": str(nu["_id"])}) == 1

    def test_invalid_ref_code_ignored(self):
        email = f"delivered+t6cn{TS}@resend.dev"
        r = requests.post(f"{API}/auth/register", json={"name": f"TEST_refn {TS}", "email": email, "password": "TestPass1", "dob": "2000-01-01",
                                                        "gender": "male", "pledge_accepted": True, "ref_code": "NOPE00"})
        assert r.status_code == 200, r.text
        nu = mdb.users.find_one({"email": email})
        S["users"].append(str(nu["_id"]))
        assert not nu.get("referred_by")
