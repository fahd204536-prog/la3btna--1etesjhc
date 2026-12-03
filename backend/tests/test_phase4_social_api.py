# Phase 4 (coordination & trust): pledge, chat, confirmation, cost split, photo privacy, ratings, complaints/moderation, settings
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
STATE_FILE = "/tmp/phase4_state.json"
RUN = uuid.uuid4().hex[:6]
U = {}  # key -> {"id", "h", "email", "token"}
CREATED = {"activities": [], "bookings": [], "users": []}
DEFAULT_PLEDGE = None


def reg(key, gender="male"):
    email = f"test_{key}_{RUN}@leabatna.com"
    r = requests.post(f"{API}/auth/register", json={"name": f"TEST_{key}", "email": email, "password": "Test1234",
                                                     "dob": "1995-01-01", "gender": gender, "pledge_accepted": True})
    assert r.status_code == 200, r.text
    d = r.json()
    CREATED["users"].append(d["user"]["id"])
    U[key] = {"id": d["user"]["id"], "h": {"Authorization": f"Bearer {d['token']}"}, "email": email, "token": d["token"]}
    return U[key]


def login_seed(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def notes(h):
    n = requests.get(f"{API}/notifications", headers=h).json()
    return n.get("items", n) if isinstance(n, dict) else n


def future(days=5, hour=18):
    d = datetime.now(timezone.utc) + timedelta(days=days)
    return d.replace(hour=hour, minute=0, second=0, microsecond=0).isoformat()


def make_activity(h, maxp=3, **extra):
    body = {"game_key": "football", "title": f"TEST_P4 {RUN}", "mode": "in_person", "region": "منطقة الرياض", "city": "الرياض",
            "district": "الملقا", "lat": 24.8, "lng": 46.6, "starts_at": future(), "max_participants": maxp, "audience": "men", **extra}
    r = requests.post(f"{API}/activities", headers=h, json=body)
    assert r.status_code == 200, r.text
    CREATED["activities"].append(r.json()["id"])
    return r.json()


def join_accept(org, member, aid):
    r = requests.post(f"{API}/activities/{aid}/join", headers=member["h"])
    assert r.status_code == 200, r.text
    reqs = requests.get(f"{API}/requests/incoming", headers=org["h"]).json()
    rid = [x for x in reqs if x["activity_id"] == aid and x["user_id"] == member["id"]][0]["id"]
    r = requests.post(f"{API}/requests/{rid}/accept", headers=org["h"])
    assert r.status_code == 200, r.text
    return reqs


@pytest.fixture(scope="module")
def owner():
    return login_seed("owner@leabatna.com", "Owner123")


@pytest.fixture(scope="module", autouse=True)
def setup_users(owner):
    global DEFAULT_PLEDGE
    DEFAULT_PLEDGE = requests.get(f"{API}/admin/settings", headers=owner).json()
    for k in ("org", "b", "c", "d", "e", "f"):
        reg(k)
    yield
    # restore settings
    requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 3, "pledge_text": DEFAULT_PLEDGE["pledge_text"]})
    st = json.load(open(STATE_FILE)) if os.path.exists(STATE_FILE) else {}
    keep_cost = st.get("keep_cost")  # cost-split activity kept for UI Stripe payment; cleaned later
    for aid in CREATED["activities"]:
        if aid == keep_cost:
            continue
        for coll in ("messages", "chat_reads", "ratings", "share_payments", "join_requests", "notifications"):
            mdb[coll].delete_many({"activity_id": aid})
        mdb.activities.delete_one({"_id": ObjectId(aid)})
    if not keep_cost:
        for uid in CREATED["users"]:
            mdb.complaints.delete_many({"$or": [{"target_id": uid}, {"complainant_id": uid}]})
            mdb.notifications.delete_many({"$or": [{"user_id": uid}, {"activity_id": uid}]})
            u = mdb.users.find_one({"_id": ObjectId(uid)})
            if u:
                mdb.banned_emails.delete_many({"email": u["email"]})
            mdb.users.delete_one({"_id": ObjectId(uid)})
        for bid in CREATED["bookings"]:
            mdb.bookings.delete_one({"_id": ObjectId(bid)})
    with open(STATE_FILE, "w") as f:
        json.dump({**st, "users": CREATED["users"], "activities": CREATED["activities"], "bookings": CREATED["bookings"]}, f)


# ---------- Pledge ----------
class TestPledge:
    def test_register_without_pledge_400(self):
        r = requests.post(f"{API}/auth/register", json={"name": "TEST_np", "email": f"test_np_{RUN}@leabatna.com", "password": "Test1234",
                                                         "dob": "1995-01-01", "gender": "male"})
        assert r.status_code == 400

    def test_new_version_requires_reaccept(self, owner):
        me = requests.get(f"{API}/auth/me", headers=U["b"]["h"]).json()
        assert me["pledge_required"] is False
        new = DEFAULT_PLEDGE["pledge_text"] + " TEST"
        r = requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 3, "pledge_text": new})
        assert r.status_code == 200 and r.json()["pledge_version"] == DEFAULT_PLEDGE["pledge_version"] + 1
        me = requests.get(f"{API}/auth/me", headers=U["b"]["h"]).json()
        assert me["pledge_required"] is True and me["pledge_text"] == new
        assert requests.post(f"{API}/auth/pledge", headers=U["b"]["h"]).status_code == 200
        assert requests.get(f"{API}/auth/me", headers=U["b"]["h"]).json()["pledge_required"] is False
        # restore text (version bumps again) and accept for all test users
        requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 3, "pledge_text": DEFAULT_PLEDGE["pledge_text"]})
        for k in U:
            requests.post(f"{API}/auth/pledge", headers=U[k]["h"])

    def test_settings_owner_only(self):
        assert requests.get(f"{API}/admin/settings", headers=U["b"]["h"]).status_code == 403


# ---------- Chat + full + confirm ----------
@pytest.fixture(scope="module")
def act():
    a = make_activity(U["org"]["h"], 3)
    join_accept(U["org"], U["b"], a["id"])
    join_accept(U["org"], U["c"], a["id"])
    return a


class TestChatConfirm:
    def test_full_notification(self, act):
        n = [x for x in notes(U["org"]["h"]) if x["type"] == "activity_full" and x.get("activity_id") == act["id"]]
        assert len(n) == 1
        ex = requests.get(f"{API}/activities/{act['id']}/extras", headers=U["org"]["h"]).json()
        assert ex["is_full"] is True and ex["is_member"] is True and ex["cost"] is None

    def test_chat_access(self, act):
        assert requests.get(f"{API}/activities/{act['id']}/messages", headers=U["d"]["h"]).status_code == 403
        assert requests.post(f"{API}/activities/{act['id']}/messages", headers=U["d"]["h"], json={"text": "hi"}).status_code == 403
        assert requests.get(f"{API}/activities/{act['id']}/extras", headers=U["d"]["h"]).json()["is_member"] is False
        for k in ("org", "b"):
            r = requests.post(f"{API}/activities/{act['id']}/messages", headers=U[k]["h"], json={"text": f"TEST_msg {k}"})
            assert r.status_code == 200, r.text
        assert r.json()["is_organizer"] is False
        msgs = requests.get(f"{API}/activities/{act['id']}/messages", headers=U["c"]["h"]).json()
        assert [m["text"] for m in msgs][-2:] == ["TEST_msg org", "TEST_msg b"]
        assert msgs[-2]["is_organizer"] is True
        assert requests.post(f"{API}/activities/{act['id']}/messages", headers=U["b"]["h"], json={"text": "   "}).status_code in (400, 422)

    def test_unread_and_batching(self, act):
        for i in range(3):
            requests.post(f"{API}/activities/{act['id']}/messages", headers=U["b"]["h"], json={"text": f"TEST_batch {i}"})
        unread_chat = [x for x in notes(U["org"]["h"]) if x["type"] == "chat" and x.get("activity_id") == act["id"] and not x["read"]]
        assert len(unread_chat) == 1
        ex = requests.get(f"{API}/activities/{act['id']}/extras", headers=U["org"]["h"]).json()
        assert ex["unread"] == 4  # 1 from b before + 3 batch (org's own excluded, org's post updated read marker)
        requests.get(f"{API}/activities/{act['id']}/messages", headers=U["org"]["h"])
        assert requests.get(f"{API}/activities/{act['id']}/extras", headers=U["org"]["h"]).json()["unread"] == 0
        assert not [x for x in notes(U["org"]["h"]) if x["type"] == "chat" and x.get("activity_id") == act["id"] and not x["read"]]

    def test_after_param(self, act):
        msgs = requests.get(f"{API}/activities/{act['id']}/messages", headers=U["b"]["h"]).json()
        r = requests.get(f"{API}/activities/{act['id']}/messages", headers=U["b"]["h"], params={"after": msgs[-1]["created_at"]})
        assert r.json() == []

    def test_confirm(self, act):
        other = make_activity(U["org"]["h"], 3)
        assert requests.post(f"{API}/activities/{other['id']}/confirm", headers=U["org"]["h"], json={}).status_code == 400
        assert requests.post(f"{API}/activities/{act['id']}/confirm", headers=U["b"]["h"], json={}).status_code == 403
        past = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        assert requests.post(f"{API}/activities/{act['id']}/confirm", headers=U["org"]["h"], json={"starts_at": past}).status_code == 400
        new = future(7, 19)
        r = requests.post(f"{API}/activities/{act['id']}/confirm", headers=U["org"]["h"], json={"starts_at": new})
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "confirmed" and r.json()["starts_at"][:16] == new[:16]
        for k in ("b", "c"):
            assert [x for x in notes(U[k]["h"]) if x["type"] == "activity_confirmed" and x.get("activity_id") == act["id"]]
        lst = requests.get(f"{API}/activities/{act['id']}", headers=U["d"]["h"]).json()
        assert lst["status"] == "confirmed"

    def test_removed_user_loses_access(self, act):
        mdb.activities.update_one({"_id": ObjectId(act["id"])}, {"$pull": {"participants": U["c"]["id"]}})
        try:
            assert requests.get(f"{API}/activities/{act['id']}/messages", headers=U["c"]["h"]).status_code == 403
        finally:
            mdb.activities.update_one({"_id": ObjectId(act["id"])}, {"$addToSet": {"participants": U["c"]["id"]}})


# ---------- Photo privacy ----------
class TestPhoto:
    PHOTO = "leabatna/avatars/TEST_photo.jpg"

    def _p(self, viewer, target):
        return requests.get(f"{API}/users/{U[target]['id']}/profile", headers=U[viewer]["h"]).json()["photo"]

    def test_visibility(self, act, owner):
        for vis, exp_c, exp_d in (("all", True, True), ("shared", True, False), ("none", False, False)):
            r = requests.put(f"{API}/me/photo", headers=U["b"]["h"], json={"photo": self.PHOTO, "photo_visibility": vis})
            assert r.status_code == 200
            assert (self._p("c", "b") == self.PHOTO) is exp_c, vis
            assert (self._p("d", "b") == self.PHOTO) is exp_d, vis
            assert self._p("b", "b") == self.PHOTO
            ex = requests.get(f"{API}/activities/{act['id']}/extras", headers=U["d"]["h"]).json()
            assert (ex["people"][U["b"]["id"]]["photo"] == self.PHOTO) is exp_d, vis
            msgs = requests.get(f"{API}/activities/{act['id']}/messages", headers=U["c"]["h"]).json()
            bm = [m for m in msgs if m["user_id"] == U["b"]["id"]][0]
            assert (bm["photo"] == self.PHOTO) is exp_c, vis
        assert requests.put(f"{API}/me/photo", headers=U["b"]["h"], json={"photo": "x", "photo_visibility": "bad"}).status_code == 422

    def test_shared_join_request_viewers(self):
        # d (shared) requests to join org2's activity -> org2 sees d's photo in incoming requests; e (outsider) doesn't
        requests.put(f"{API}/me/photo", headers=U["d"]["h"], json={"photo": self.PHOTO, "photo_visibility": "shared"})
        a2 = make_activity(U["e"]["h"], 4)
        assert self._p("e", "d") == ""
        requests.post(f"{API}/activities/{a2['id']}/join", headers=U["d"]["h"])
        assert self._p("e", "d") == self.PHOTO
        assert self._p("f", "d") == ""
        reqs = requests.get(f"{API}/requests/incoming", headers=U["e"]["h"]).json()
        dr = [x for x in reqs if x["user_id"] == U["d"]["id"]][0]
        print("join request payload keys:", list(dr.keys()))
        assert dr.get("photo") == self.PHOTO or dr.get("user_photo") == self.PHOTO
        assert "rating" in dr or "user_rating" in dr


# ---------- Ratings ----------
class TestRatings:
    def test_ratings_flow(self, act):
        aid = act["id"]
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["c"]["id"], "stars": 5}).status_code == 400
        past = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
        mdb.activities.update_one({"_id": ObjectId(aid)}, {"$set": {"starts_at": past}})
        tr = requests.get(f"{API}/me/to-rate", headers=U["b"]["h"]).json()
        assert aid in [x["id"] for x in tr]
        r = requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["c"]["id"], "stars": 4, "comment": "TEST_ممتاز"})
        assert r.status_code == 200, r.text
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["c"]["id"], "stars": 1}).status_code == 400
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["org"]["h"], json={"ratee_id": U["c"]["id"], "stars": 2}).status_code == 200
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["d"]["h"], json={"ratee_id": U["c"]["id"], "stars": 5}).status_code == 400
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["b"]["id"], "stars": 5}).status_code == 400
        assert requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["org"]["id"], "stars": 6}).status_code == 422
        p = requests.get(f"{API}/users/{U['c']['id']}/profile", headers=U["d"]["h"]).json()
        assert p["rating"] == {"avg": 3.0, "count": 2} and p["played"] == 1
        assert [c["comment"] for c in p["comments"]] == ["TEST_ممتاز"]
        ex = requests.get(f"{API}/activities/{aid}/extras", headers=U["b"]["h"]).json()
        assert ex["ended"] is True and ex["rated_ids"] == [U["c"]["id"]]
        requests.post(f"{API}/activities/{aid}/ratings", headers=U["b"]["h"], json={"ratee_id": U["org"]["id"], "stars": 5})
        assert aid not in [x["id"] for x in requests.get(f"{API}/me/to-rate", headers=U["b"]["h"]).json()]


# ---------- Complaints & moderation ----------
class TestModeration:
    def test_complaints_threshold_alert(self, owner, act):
        tid = U["f"]["id"]
        assert requests.post(f"{API}/complaints", headers=U["f"]["h"], json={"target_id": tid, "reason": "late"}).status_code == 400
        assert requests.post(f"{API}/complaints", headers=U["b"]["h"], json={"target_id": tid, "reason": "bad"}).status_code == 422
        # iteration 7: complainant must share an activity / join-request with the target
        assert requests.post(f"{API}/complaints", headers=U["b"]["h"], json={"target_id": tid, "reason": "late"}).status_code == 403
        shared = make_activity(U["org"]["h"], 5)
        for k in ("b", "c", "d", "f"):
            join_accept(U["org"], U[k], shared["id"])
        for i, k in enumerate(("b", "c", "c", "d")):
            aid = None if i == 2 else shared["id"]  # c's 2nd complaint without activity (same activity twice -> 400)
            if i == 2:
                dup = requests.post(f"{API}/complaints", headers=U[k]["h"], json={"target_id": tid, "reason": "late", "activity_id": shared["id"]})
                assert dup.status_code == 400, dup.text
            r = requests.post(f"{API}/complaints", headers=U[k]["h"], json={"target_id": tid, "reason": ["no_show", "behavior", "late", "other"][i],
                                                                             "description": "TEST_desc", "activity_id": aid})
            assert r.status_code == 200, r.text
            alerts = [x for x in notes(owner) if x["type"] == "complaint_alert" and x.get("activity_id") == tid]
            assert len(alerts) == (1 if k == "d" else 0), (k, len(alerts))
        g = [x for x in requests.get(f"{API}/admin/complaints", headers=owner).json()["users"] if x["target_id"] == tid][0]
        assert g["distinct_open"] == 3 and g["over_threshold"] is True and len(g["complaints"]) == 4
        assert g["complaints"][0]["activity_title"].startswith("TEST_P4")
        assert requests.get(f"{API}/admin/complaints", headers=U["b"]["h"]).status_code == 403

    def test_actions(self, owner):
        t = U["f"]
        base = f"{API}/admin/users/{t['id']}/action"
        assert requests.post(base, headers=U["b"]["h"], json={"action": "warn"}).status_code == 403
        assert requests.post(base, headers=owner, json={"action": "warn", "note": "TEST"}).status_code == 200
        assert [x for x in notes(t["h"]) if x["type"] == "warning"]
        g = [x for x in requests.get(f"{API}/admin/complaints", headers=owner).json()["users"] if x["target_id"] == t["id"]][0]
        assert g["distinct_open"] == 0
        # suspend
        assert requests.post(base, headers=owner, json={"action": "suspend", "days": 3}).status_code == 200
        r = requests.post(f"{API}/auth/login", json={"email": t["email"], "password": "Test1234"})
        assert r.status_code == 403 and (datetime.now(timezone.utc) + timedelta(days=3)).date().isoformat() in r.json()["detail"]
        assert requests.get(f"{API}/auth/me", headers=t["h"]).status_code == 403
        assert requests.post(base, headers=owner, json={"action": "reactivate"}).status_code == 200
        assert requests.post(f"{API}/auth/login", json={"email": t["email"], "password": "Test1234"}).status_code == 200
        # ban
        assert requests.post(base, headers=owner, json={"action": "ban"}).status_code == 200
        assert requests.post(f"{API}/auth/login", json={"email": t["email"], "password": "Test1234"}).status_code == 403
        assert requests.get(f"{API}/auth/me", headers=t["h"]).status_code == 403
        r = requests.post(f"{API}/auth/register", json={"name": "TEST_re", "email": t["email"].upper(), "password": "Test1234",
                                                         "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
        assert r.status_code == 403
        assert requests.post(base, headers=owner, json={"action": "reactivate"}).status_code == 200
        assert not mdb.banned_emails.find_one({"email": t["email"]})
        assert requests.get(f"{API}/auth/me", headers=t["h"]).status_code == 200
        # owner can't be actioned
        oid_ = requests.get(f"{API}/auth/me", headers=owner).json()["id"]
        assert requests.post(f"{API}/admin/users/{oid_}/action", headers=owner, json={"action": "ban"}).status_code == 400

    def test_dismiss_and_threshold_setting(self, owner):
        tid = U["e"]["id"]
        r = requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 1, "pledge_text": DEFAULT_PLEDGE["pledge_text"]})
        assert r.status_code == 200 and r.json()["complaint_threshold"] == 1
        assert requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 0, "pledge_text": DEFAULT_PLEDGE["pledge_text"]}).status_code == 422
        ea = make_activity(U["e"]["h"], 4)  # join request = relation allowing a complaint
        requests.post(f"{API}/activities/{ea['id']}/join", headers=U["b"]["h"])
        assert requests.post(f"{API}/complaints", headers=U["b"]["h"], json={"target_id": tid, "reason": "other"}).status_code == 200
        assert [x for x in notes(owner) if x["type"] == "complaint_alert" and x.get("activity_id") == tid]
        assert requests.post(f"{API}/admin/users/{tid}/action", headers=owner, json={"action": "dismiss"}).status_code == 200
        g = [x for x in requests.get(f"{API}/admin/complaints", headers=owner).json()["users"] if x["target_id"] == tid][0]
        assert g["distinct_open"] == 0 and g["complaints"][0]["status"] == "dismissed"
        requests.put(f"{API}/admin/settings", headers=owner, json={"complaint_threshold": 3, "pledge_text": DEFAULT_PLEDGE["pledge_text"]})


# ---------- Cost split ----------
class TestCostSplit:
    def test_cost_split_setup(self):
        vs = requests.get(f"{API}/venues").json()
        v = requests.get(f"{API}/venues/{[x for x in vs if 'النخبة' in x['name']][0]['id']}").json()
        c = [x for x in v["courts"] if x["sport"] == "football" and x["gender"] == "men"][0]
        day = (datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=11))
        while day.weekday() == 4:
            day += timedelta(days=1)
        slots = requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day.isoformat()}).json()
        start = [s for s in slots if s.get("available", True)][-1]["start"]
        r = requests.post(f"{API}/bookings", headers=U["org"]["h"], json={"court_id": c["id"], "date": day.isoformat(), "start": start,
                                                                          "payment_method": "venue", "return_url": BASE_URL})
        assert r.status_code == 200, r.text
        b = r.json()["booking"]
        CREATED["bookings"].append(b["id"])
        # non-owner of booking can't attach
        r = requests.post(f"{API}/activities", headers=U["b"]["h"], json={"game_key": "football", "title": "TEST_x", "mode": "remote",
                                                                          "starts_at": future(), "max_participants": 3, "audience": "men", "booking_id": b["id"]})
        assert r.status_code == 400
        a = make_activity(U["org"]["h"], 3, booking_id=b["id"])
        assert a["cost_total"] == b["price"] and a["share_amount"] == round(b["price"] / 3, 2)
        r = requests.post(f"{API}/activities", headers=U["org"]["h"], json={"game_key": "football", "title": "TEST_dup", "mode": "remote",
                                                                            "starts_at": future(), "max_participants": 3, "audience": "men", "booking_id": b["id"]})
        assert r.status_code == 400
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["b"]["h"], json={"amount": 50}).status_code == 403
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": 0}).status_code == 422
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": 70}).status_code == 200
        join_accept(U["org"], U["b"], a["id"])
        join_accept(U["org"], U["c"], a["id"])
        # iteration 9: in-app share payments removed (rent is cash at venue) → pay-share not routed; accepted players get the confirmation fee
        assert requests.post(f"{API}/activities/{a['id']}/pay-share", headers=U["b"]["h"], json={"return_url": BASE_URL}).status_code in (404, 405)
        sessions = {}
        for k in ("b", "c"):
            assert requests.get(f"{API}/me/dues", headers=U[k]["h"]).json()["dues"] == 0.5
        ex = requests.get(f"{API}/activities/{a['id']}/extras", headers=U["b"]["h"]).json()
        assert ex["cost"]["total"] == b["price"] and ex["cost"]["share"] == 70 and ex["cost"]["paid_total"] == 0
        with open(STATE_FILE, "w") as f:
            json.dump({"keep_cost": a["id"], "cost_activity": a["id"], "booking_id": b["id"], "sessions": sessions,
                       "org_token": U["org"]["token"]}, f)
