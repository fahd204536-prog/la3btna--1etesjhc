# Iteration 11 — Phase 5 part 1: featured venue (+fee accrual/owed/paid), multi-hour bookings, featured women events.
# Creates TEST_ users (ids appended to /tmp/p5_users.txt); cleanup: python tests/p5_cleanup.py. Restores seed state it touches.
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
KSA = timezone(timedelta(hours=3))
RUN = uuid.uuid4().hex[:6]
U = {}
MONTH = datetime.now(KSA).strftime("%Y-%m")


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def reg(key, gender="male"):
    email = f"test_p5{key}_{RUN}@leabatna.com"
    r = requests.post(f"{API}/auth/register", json={"name": f"TEST_p5{key}", "email": email, "password": "Test1234",
                                                     "dob": "1995-01-01", "gender": gender, "pledge_accepted": True})
    assert r.status_code == 200, r.text
    d = r.json()
    U[key] = {"id": d["user"]["id"], "h": {"Authorization": f"Bearer {d['token']}"}}
    open("/tmp/p5_users.txt", "a").write(d["user"]["id"] + "\n")


def demo():
    return mdb.venues.find_one({"is_demo": True})


def men_court():
    v = requests.get(f"{API}/venues/{demo()['_id']}").json()
    return [x for x in v["courts"] if x["sport"] == "football" and x["gender"] == "men"][0]


def free_day(days, need=4):
    """A non-Friday day with >= need consecutive free slots; returns (date, [starts])."""
    c = men_court()
    day = datetime.now(KSA).date() + timedelta(days=days)
    while day.weekday() == 4:
        day += timedelta(days=1)
    slots = [s["start"] for s in requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day.isoformat()}).json()]
    return c, day.isoformat(), slots


def book(h, cid, day, start, hours=1):
    return requests.post(f"{API}/bookings", headers=h, json={"court_id": cid, "date": day, "start": start, "hours": hours, "payment_method": "venue"})


@pytest.fixture(scope="module", autouse=True)
def setup():
    for k, g in (("a", "male"), ("b", "male"), ("c", "male"), ("f", "female")):
        reg(k, g)
    U["owner"] = {"h": login("owner@leabatna.com", "Owner123")}
    U["venue"] = {"h": login("venue@leabatna.com", "Venue123")}
    U["p1"] = {"h": login("player@leabatna.com", "Player123")}
    U["p2"] = {"h": login("player2@leabatna.com", "Player123")}
    v = demo()
    saved = {k: v.get(k) for k in ("featured_from", "featured_until", "featured_women")}
    month_existed = mdb.venue_fee_months.find_one({"venue_id": str(v["_id"]), "month": MONTH})
    fee_doc = mdb.settings.find_one({"key": "app"})
    yield
    mdb.venues.update_one({"_id": v["_id"]}, {"$set": saved})  # restore featured state
    if not month_existed:
        mdb.venue_fee_months.delete_one({"venue_id": str(v["_id"]), "month": MONTH})
    else:
        mdb.venue_fee_months.replace_one({"_id": month_existed["_id"]}, month_existed)
    if "featured_fee" not in fee_doc:
        mdb.settings.update_one({"key": "app"}, {"$unset": {"featured_fee": ""}})
    else:
        mdb.settings.update_one({"key": "app"}, {"$set": {"featured_fee": fee_doc["featured_fee"]}})
    mdb.notifications.delete_many({"user_id": str(v["owner_user_id"]), "created_at": {"$gte": START}})


START = datetime.now(timezone.utc).isoformat()


class TestFeaturedAdmin:
    def test_empty_body_400(self):
        r = requests.put(f"{API}/admin/venues/{demo()['_id']}/featured", headers=U["owner"]["h"], json={})
        assert r.status_code == 400

    def test_non_owner_403(self):
        r = requests.put(f"{API}/admin/venues/{demo()['_id']}/featured", headers=U["a"]["h"], json={"days": 5})
        assert r.status_code == 403

    def test_unknown_venue_404(self):
        r = requests.put(f"{API}/admin/venues/000000000000000000000000/featured", headers=U["owner"]["h"], json={"days": 5})
        assert r.status_code == 404

    def test_days_bounds_422(self):
        for d in (-1, 366):
            assert requests.put(f"{API}/admin/venues/{demo()['_id']}/featured", headers=U["owner"]["h"], json={"days": d}).status_code == 422

    def test_unfeature_and_refeature(self):
        vid = str(demo()["_id"])
        assert requests.put(f"{API}/admin/venues/{vid}/featured", headers=U["owner"]["h"], json={"days": 0}).status_code == 200
        vs = requests.get(f"{API}/venues").json()
        assert [x for x in vs if x["id"] == vid][0]["is_featured"] is False
        assert requests.get(f"{API}/manage/venue/owed", headers=U["venue"]["h"]).json()["is_featured"] is False
        assert requests.put(f"{API}/admin/venues/{vid}/featured", headers=U["owner"]["h"], json={"days": 30, "women": True}).status_code == 200
        vs = requests.get(f"{API}/venues").json()
        assert vs[0]["id"] == vid and vs[0]["is_featured"] is True

    def test_featured_fee_upsert_and_validation(self):
        assert requests.put(f"{API}/admin/featured-fee", headers=U["owner"]["h"], json={"featured_fee": -1}).status_code == 422
        assert requests.put(f"{API}/admin/featured-fee", headers=U["a"]["h"], json={"featured_fee": 1}).status_code == 403
        r = requests.put(f"{API}/admin/featured-fee", headers=U["owner"]["h"], json={"featured_fee": 0.5})
        assert r.status_code == 200
        assert requests.get(f"{API}/admin/featured", headers=U["owner"]["h"]).json()["featured_fee"] == 0.5
        assert mdb.settings.count_documents({"key": "app"}) == 1


class TestMultiHourAndAccrual:
    ctx = {}

    def test_book_3_hours(self):
        c, day, slots = free_day(7)
        start = None
        for s in slots:
            h = int(s[:2])
            if all(f"{x:02d}:00" in slots for x in range(h - 1, h + 4)):
                start = s
                break
        assert start, slots
        r = book(U["a"]["h"], c["id"], day, start, 3)
        assert r.status_code == 200, r.text
        b = r.json()["booking"]
        h = int(start[:2])
        assert b["hours"] == 3 and b["price"] == c["price_per_hour"] * 3 and b["end"] == f"{h + 3:02d}:00"
        self.ctx.update(c=c, day=day, h=h, bid=b["id"])
        left = [s["start"] for s in requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day}).json()]
        assert all(f"{x:02d}:00" not in left for x in range(h, h + 3))
        assert f"{h - 1:02d}:00" in left

    def test_overlap_409(self):
        c, day, h = self.ctx["c"], self.ctx["day"], self.ctx["h"]
        assert book(U["b"]["h"], c["id"], day, f"{h + 1:02d}:00", 1).status_code == 409
        assert book(U["b"]["h"], c["id"], day, f"{h - 1:02d}:00", 2).status_code == 409  # tail overlaps

    def test_hours_validation(self):
        c, day = self.ctx["c"], self.ctx["day"]
        assert book(U["b"]["h"], c["id"], day, "16:00", 5).status_code == 422
        assert book(U["b"]["h"], c["id"], day, "16:00", 0).status_code == 422
        assert book(U["b"]["h"], c["id"], day, "23:00", 2).status_code == 400  # past closing

    def test_booker_fee_accrued(self):
        rows = list(mdb.venue_fees.find({"booking_id": self.ctx["bid"]}))
        assert len(rows) == 1 and rows[0]["user_id"] == U["a"]["id"] and rows[0]["amount"] == 0.5 and rows[0]["month"] == MONTH

    def test_participants_fee_accrued(self):
        c, day, h = self.ctx["c"], self.ctx["day"], self.ctx["h"]
        starts = datetime(*map(int, day.split("-")), h, tzinfo=KSA).astimezone(timezone.utc).isoformat()
        body = {"game_key": "football", "title": f"TEST_P5 {RUN}", "mode": "in_person", "region": "منطقة الرياض", "city": "الرياض",
                "district": "الملقا", "lat": 24.8, "lng": 46.6, "starts_at": starts, "max_participants": 4, "audience": "men",
                "booking_id": self.ctx["bid"]}
        r = requests.post(f"{API}/activities", headers=U["a"]["h"], json=body)
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        self.ctx["aid"] = aid
        for k in ("b", "c"):
            assert requests.post(f"{API}/activities/{aid}/join", headers=U[k]["h"]).status_code == 200
            rid = [x for x in requests.get(f"{API}/requests/incoming", headers=U["a"]["h"]).json() if x["user_id"] == U[k]["id"]][0]["id"]
            assert requests.post(f"{API}/requests/{rid}/accept", headers=U["a"]["h"]).status_code == 200
        users = {r["user_id"] for r in mdb.venue_fees.find({"booking_id": self.ctx["bid"]})}
        assert users == {U["a"]["id"], U["b"]["id"], U["c"]["id"]}

    def test_owed_visible_to_venue_and_owner(self):
        r = requests.get(f"{API}/manage/venue/owed", headers=U["venue"]["h"])
        assert r.status_code == 200
        d = r.json()
        m = [x for x in d["months"] if x["month"] == MONTH][0]
        assert d["is_featured"] is True and m["players"] >= 3 and m["amount"] >= 1.5 and "_id" not in str(d)
        assert requests.get(f"{API}/manage/venue/owed", headers=U["a"]["h"]).status_code in (403, 404)
        a = requests.get(f"{API}/admin/featured", headers=U["owner"]["h"]).json()
        v = [x for x in a["venues"] if x["id"] == str(demo()["_id"])][0]
        assert [x for x in v["months"] if x["month"] == MONTH][0]["amount"] == m["amount"]
        assert requests.get(f"{API}/admin/featured", headers=U["a"]["h"]).status_code == 403

    def test_mark_paid_validation_and_success(self):
        vid = str(demo()["_id"])
        for bad in ("2026-13", "abc", "2026-1", "202612"):
            assert requests.post(f"{API}/admin/venues/{vid}/owed/{bad}/paid", headers=U["owner"]["h"]).status_code == 400, bad
        assert requests.post(f"{API}/admin/venues/000000000000000000000000/owed/{MONTH}/paid", headers=U["owner"]["h"]).status_code == 404
        assert requests.post(f"{API}/admin/venues/{vid}/owed/{MONTH}/paid", headers=U["a"]["h"]).status_code == 403
        assert requests.post(f"{API}/admin/venues/{vid}/owed/{MONTH}/paid", headers=U["owner"]["h"]).status_code == 200
        m = [x for x in requests.get(f"{API}/manage/venue/owed", headers=U["venue"]["h"]).json()["months"] if x["month"] == MONTH][0]
        assert m["paid"] is True and m["paid_at"]

    def test_user_cancel_removes_fees(self):
        c, day, h = self.ctx["c"], self.ctx["day"], self.ctx["h"]
        r = book(U["b"]["h"], c["id"], day, f"{h - 1:02d}:00", 1)
        assert r.status_code == 200, r.text
        bid = r.json()["booking"]["id"]
        assert mdb.venue_fees.count_documents({"booking_id": bid}) == 1
        assert requests.post(f"{API}/bookings/{bid}/cancel", headers=U["b"]["h"]).status_code == 200
        assert mdb.venue_fees.count_documents({"booking_id": bid}) == 0

    def test_venue_cancel_removes_fees(self):
        bid = self.ctx["bid"]
        r = requests.post(f"{API}/manage/venue/bookings/{bid}/cancel", headers=U["venue"]["h"], json={"reason": "TEST"})
        assert r.status_code == 200, r.text
        assert mdb.venue_fees.count_documents({"booking_id": bid}) == 0
        left = [s["start"] for s in requests.get(f"{API}/courts/{self.ctx['c']['id']}/slots", params={"date": self.ctx["day"]}).json()]
        assert f"{self.ctx['h'] + 1:02d}:00" in left  # all 3 hours released


class TestNotFeaturedNoAccrual:
    def test_no_fee_when_unfeatured(self):
        vid = str(demo()["_id"])
        assert requests.put(f"{API}/admin/venues/{vid}/featured", headers=U["owner"]["h"], json={"days": 0}).status_code == 200
        try:
            c, day, slots = free_day(9)
            r = book(U["c"]["h"], c["id"], day, slots[0], 1)
            assert r.status_code == 200, r.text
            bid = r.json()["booking"]["id"]
            assert mdb.venue_fees.count_documents({"booking_id": bid}) == 0
            requests.post(f"{API}/bookings/{bid}/cancel", headers=U["c"]["h"])
        finally:
            requests.put(f"{API}/admin/venues/{vid}/featured", headers=U["owner"]["h"], json={"days": 30})


class TestFeaturedWomen:
    def test_female_sees_featured(self):
        d = requests.get(f"{API}/featured/women", headers=U["p2"]["h"]).json()
        assert len(d["activities"]) >= 2 and all(a["audience"] == "women" for a in d["activities"])
        assert any(v["id"] == str(demo()["_id"]) for v in d["venues"])
        d2 = requests.get(f"{API}/featured/women", headers=U["f"]["h"]).json()
        assert len(d2["activities"]) == len(d["activities"])

    def test_male_gets_empty(self):
        for k in ("p1", "a"):
            assert requests.get(f"{API}/featured/women", headers=U[k]["h"]).json() == {"activities": [], "venues": []}

    def test_unauth_401(self):
        assert requests.get(f"{API}/featured/women").status_code in (401, 403)

    def test_owner_toggle(self):
        aid = str(mdb.activities.find_one({"featured_women": True, "seed": True})["_id"])
        men = str(mdb.activities.find_one({"audience": "men"})["_id"])
        assert requests.put(f"{API}/admin/activities/{men}/featured-women", headers=U["owner"]["h"], json={"on": True}).status_code == 400
        assert requests.put(f"{API}/admin/activities/{aid}/featured-women", headers=U["a"]["h"], json={"on": False}).status_code == 403
        try:
            assert requests.put(f"{API}/admin/activities/{aid}/featured-women", headers=U["owner"]["h"], json={"on": False}).status_code == 200
            ids = [a["id"] for a in requests.get(f"{API}/featured/women", headers=U["p2"]["h"]).json()["activities"]]
            assert aid not in ids
            adm = requests.get(f"{API}/admin/featured", headers=U["owner"]["h"]).json()
            assert [x for x in adm["women_activities"] if x["id"] == aid][0]["featured_women"] is False
        finally:
            assert requests.put(f"{API}/admin/activities/{aid}/featured-women", headers=U["owner"]["h"], json={"on": True}).status_code == 200
        assert aid in [a["id"] for a in requests.get(f"{API}/featured/women", headers=U["p2"]["h"]).json()["activities"]]
