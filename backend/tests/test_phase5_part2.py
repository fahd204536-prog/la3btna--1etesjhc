# Iteration 12 — Phase 5 part 2: admin control (games/banners/users/activities), stats + manual revenue,
# featured packages, month-paid fix, academies. Cleans everything it creates (by id) in teardown.
import asyncio
import os
import sys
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
MONTH = datetime.now(KSA).strftime("%Y-%m")
CLEAN = {"banners": [], "games": [], "revenue_entries": [], "academy_registrations": [], "featured_purchases": [], "activities": [],
         "users": [], "venue_fees": [], "payment_transactions": []}
H = {}


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module", autouse=True)
def setup():
    H["owner"] = login("owner@leabatna.com", "Owner123")
    H["venue"] = login("venue@leabatna.com", "Venue123")
    H["academy"] = login("academy@leabatna.com", "Academy123")
    H["male"] = login("player@leabatna.com", "Player123")
    H["female"] = login("player2@leabatna.com", "Player123")
    v = mdb.venues.find_one({"is_demo": True})
    snap = {"venue": {k: v.get(k) for k in ("featured_from", "featured_until", "featured_women")},
            "settings": mdb.settings.find_one({"key": "app"}, {"featured_packages": 1}) or {},
            "fee_months": list(mdb.venue_fee_months.find({"venue_id": str(v["_id"])})),
            "ann": {str(a["_id"]): a["featured"] for a in mdb.academy_announcements.find()},
            "notif_ids": set(str(n["_id"]) for n in mdb.notifications.find({}, {"_id": 1}))}
    yield
    for coll, ids in CLEAN.items():
        if ids:
            mdb[coll].delete_many({"_id": {"$in": [ObjectId(i) if len(str(i)) == 24 else i for i in ids]}})
    for tx in CLEAN["payment_transactions"]:
        mdb.payment_transactions.delete_many({"session_id": tx})
    mdb.venues.update_one({"_id": v["_id"]}, {"$set": snap["venue"]})
    if "featured_packages" not in snap["settings"]:
        mdb.settings.update_one({"key": "app"}, {"$unset": {"featured_packages": ""}})
    mdb.venue_fee_months.delete_many({"venue_id": str(v["_id"])})
    if snap["fee_months"]:
        mdb.venue_fee_months.insert_many(snap["fee_months"])
    for aid, f in snap["ann"].items():
        mdb.academy_announcements.update_one({"_id": ObjectId(aid)}, {"$set": {"featured": f}})
    new_n = [n["_id"] for n in mdb.notifications.find({}, {"_id": 1}) if str(n["_id"]) not in snap["notif_ids"]]
    if new_n:
        mdb.notifications.delete_many({"_id": {"$in": new_n}})
    if CLEAN["activities"]:
        mdb.join_requests.delete_many({"activity_id": {"$in": CLEAN["activities"]}})


# ---------- B) Games ----------
class TestGames:
    def test_games_crud_hide_reorder(self):
        o = H["owner"]
        before = requests.get(f"{API}/admin/games", headers=o).json()
        orig = [g["key"] for g in before]
        r = requests.post(f"{API}/admin/games", headers=o, json={"name": f"TEST_لعبة{RUN}", "icon": "soccer", "image": "https://x.y/z.png", "gender_policy": "open"})
        assert r.status_code == 200, r.text
        g = r.json(); CLEAN["games"].append(g["id"])
        assert g["gender_policy"] == "open" and g["hidden"] is False
        pub = [x["key"] for x in requests.get(f"{API}/games").json()]
        assert g["key"] in pub
        r = requests.put(f"{API}/admin/games/{g['key']}", headers=o, json={"name": f"TEST_لعبة{RUN}", "icon": "soccer", "hidden": True, "gender_policy": "separate"})
        assert r.status_code == 200 and r.json()["hidden"] is True
        pub = [x["key"] for x in requests.get(f"{API}/games").json()]
        assert g["key"] not in pub, "hidden game still public"
        new_order = [g["key"]] + orig
        assert requests.post(f"{API}/admin/games/reorder", headers=o, json={"keys": new_order}).status_code == 200
        assert requests.get(f"{API}/admin/games", headers=o).json()[0]["key"] == g["key"]
        requests.post(f"{API}/admin/games/reorder", headers=o, json={"keys": orig})  # restore (test game deleted in teardown)
        assert [x["key"] for x in requests.get(f"{API}/admin/games", headers=o).json() if x["key"] != g["key"]] == orig
        assert requests.put(f"{API}/admin/games/nope", headers=o, json={"name": "abc", "icon": "ab"}).status_code == 404
        assert requests.get(f"{API}/admin/games", headers=H["male"]).status_code == 403


# ---------- B) Banners ----------
class TestBanners:
    def test_banner_crud(self):
        o = H["owner"]
        r = requests.post(f"{API}/admin/banners", headers=o, json={"image": "https://images.unsplash.com/photo-1", "title": f"TEST_بنر{RUN}", "order": 999})
        assert r.status_code == 200, r.text
        b = r.json(); CLEAN["banners"].append(b["id"])
        assert any(x["id"] == b["id"] for x in requests.get(f"{API}/banners").json())
        r = requests.put(f"{API}/admin/banners/{b['id']}", headers=o, json={"image": b["image"], "title": "TEST_edited", "active": False})
        assert r.status_code == 200 and r.json()["title"] == "TEST_edited"
        assert not any(x["id"] == b["id"] for x in requests.get(f"{API}/banners").json()), "inactive banner public"
        assert any(x["id"] == b["id"] for x in requests.get(f"{API}/admin/banners", headers=o).json())
        assert requests.delete(f"{API}/admin/banners/{b['id']}", headers=o).status_code == 200
        assert not any(x["id"] == b["id"] for x in requests.get(f"{API}/admin/banners", headers=o).json())
        assert requests.post(f"{API}/admin/banners", headers=H["male"], json={"image": "abcd"}).status_code == 403


# ---------- B) Users ----------
class TestUsers:
    def test_search_detail_actions(self):
        o = H["owner"]
        email = f"test_p52_{RUN}@leabatna.com"
        r = requests.post(f"{API}/auth/register", json={"name": f"TEST_p52{RUN}", "email": email, "password": "Test1234", "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
        assert r.status_code == 200, r.text
        uid = r.json()["user"]["id"]; CLEAN["users"].append(uid)
        rows = requests.get(f"{API}/admin/users", headers=o, params={"q": f"p52{RUN}"}).json()
        assert len(rows) == 1 and rows[0]["id"] == uid and rows[0]["age"] >= 30
        assert any(x["email"] == "player@leabatna.com" for x in requests.get(f"{API}/admin/users", headers=o, params={"q": "player@"}).json())
        d = requests.get(f"{API}/admin/users/{uid}", headers=o).json()
        for k in ("age", "gender", "rating", "organized", "joined", "complaints", "dues"):
            assert k in d
        assert requests.post(f"{API}/admin/users/{uid}/action", headers=o, json={"action": "warn", "note": "TEST"}).status_code == 200
        assert requests.post(f"{API}/admin/users/{uid}/action", headers=o, json={"action": "suspend", "days": 3, "note": "TEST"}).status_code == 200
        d = requests.get(f"{API}/admin/users/{uid}", headers=o).json()
        assert d["status"] == "suspended" and d["suspended_until"]
        assert requests.post(f"{API}/auth/login", json={"email": email, "password": "Test1234"}).status_code == 403
        assert requests.post(f"{API}/admin/users/{uid}/action", headers=o, json={"action": "reactivate"}).status_code == 200
        assert requests.post(f"{API}/auth/login", json={"email": email, "password": "Test1234"}).status_code == 200


# ---------- B) Activities ----------
def make_activity(participants):
    org = mdb.users.find_one({"email": "organizer@leabatna.com"})
    doc = {"game_key": "football", "title": f"TEST_فعالية{RUN}", "description": "", "mode": "in_person", "region": "منطقة الرياض", "city": "الرياض",
           "district": "الملقا", "starts_at": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(), "max_participants": 10, "audience": "men",
           "organizer_id": str(org["_id"]), "organizer_name": org["name"], "participants": [str(org["_id"])] + participants, "status": "open",
           "created_at": datetime.now(timezone.utc).isoformat()}
    aid = str(mdb.activities.insert_one(doc).inserted_id)
    CLEAN["activities"].append(aid)
    return aid


class TestActivities:
    def test_filter_edit_cancel_delete(self):
        o = H["owner"]
        player = mdb.users.find_one({"email": "player@leabatna.com"})
        pid = str(player["_id"])
        aid = make_activity([pid])
        rows = requests.get(f"{API}/admin/activities", headers=o, params={"q": f"فعالية{RUN}", "status": "open", "game": "football"}).json()
        assert [x["id"] for x in rows] == [aid]
        assert requests.get(f"{API}/admin/activities", headers=o, params={"q": f"فعالية{RUN}", "status": "past"}).json() == []
        # edit validations
        assert requests.put(f"{API}/admin/activities/{aid}", headers=o, json={"max_participants": 1}).status_code == 422
        r = requests.put(f"{API}/admin/activities/{aid}", headers=o, json={"max_participants": 2})  # 2 participants → ok
        assert r.status_code == 200, r.text
        mdb.activities.update_one({"_id": ObjectId(aid)}, {"$push": {"participants": "x"}})
        assert requests.put(f"{API}/admin/activities/{aid}", headers=o, json={"max_participants": 2}).status_code == 400
        mdb.activities.update_one({"_id": ObjectId(aid)}, {"$pull": {"participants": "x"}})
        assert requests.put(f"{API}/admin/activities/{aid}", headers=o, json={"audience": "open"}).status_code == 400  # football separate
        r = requests.put(f"{API}/admin/activities/{aid}", headers=o, json={"title": f"TEST_معدلة{RUN}", "max_participants": 8})
        assert r.status_code == 200 and r.json()["title"] == f"TEST_معدلة{RUN}" and r.json()["max_participants"] == 8
        # cancel with reason
        assert requests.post(f"{API}/admin/activities/{aid}/cancel", headers=o, json={"reason": "ab"}).status_code == 422
        assert requests.post(f"{API}/admin/activities/{aid}/cancel", headers=o, json={"reason": "TEST سبب الإلغاء"}).status_code == 200
        n = mdb.notifications.find_one({"user_id": pid, "activity_id": aid, "type": "activity_cancelled"}) or \
            mdb.notifications.find_one({"user_id": pid, "body": {"$regex": "TEST سبب الإلغاء"}})
        assert n, "participant not notified"
        pub = requests.get(f"{API}/activities", headers=H["male"]).json()
        pub = pub if isinstance(pub, list) else pub.get("items", pub.get("activities", []))
        assert not any(x["id"] == aid for x in pub)
        r = requests.post(f"{API}/activities/{aid}/join", headers=H["female"])
        assert r.status_code == 400
        assert requests.post(f"{API}/admin/activities/{aid}/cancel", headers=o, json={"reason": "again"}).status_code == 400
        assert requests.delete(f"{API}/admin/activities/{aid}", headers=o).status_code == 200
        assert requests.delete(f"{API}/admin/activities/{aid}", headers=o).status_code == 404


# ---------- F) Stats + manual revenue ----------
class TestStats:
    def test_stats_and_manual_entry(self):
        o = H["owner"]
        s = requests.get(f"{API}/admin/stats", headers=o, params={"month": MONTH})
        assert s.status_code == 200, s.text
        s = s.json()
        for k in ("revenue", "users", "activities", "top_cities", "top_games", "partners", "manual_entries"):
            assert k in s
        assert s["partners"]["academies"] >= 1
        t0 = s["revenue"]["total"]
        other0 = [x for x in s["revenue"]["sources"] if x["key"] == "other"][0]["amount"]
        assert requests.post(f"{API}/admin/revenue-entries", headers=o, json={"month": MONTH, "source": "other", "amount": 0, "reason": "TEST zero"}).status_code == 422
        assert requests.post(f"{API}/admin/revenue-entries", headers=o, json={"month": "2026-13", "source": "other", "amount": 5, "reason": "TEST"}).status_code == 422
        assert requests.post(f"{API}/admin/revenue-entries", headers=o, json={"month": MONTH, "source": "other", "amount": 123.45, "reason": f"TEST_{RUN}"}).status_code == 200
        assert requests.post(f"{API}/admin/revenue-entries", headers=o, json={"month": MONTH, "source": "other", "amount": -23.45, "reason": f"TEST_{RUN}c"}).status_code == 200
        for e in mdb.revenue_entries.find({"reason": {"$in": [f"TEST_{RUN}", f"TEST_{RUN}c"]}}):
            CLEAN["revenue_entries"].append(str(e["_id"]))
        s2 = requests.get(f"{API}/admin/stats", headers=o, params={"month": MONTH}).json()
        assert round(s2["revenue"]["total"] - t0, 2) == 100.0
        assert round([x for x in s2["revenue"]["sources"] if x["key"] == "other"][0]["amount"] - other0, 2) == 100.0
        assert sum(1 for e in s2["manual_entries"] if e["reason"].startswith(f"TEST_{RUN}")) == 2
        assert requests.get(f"{API}/admin/stats", headers=o, params={"month": "bad"}).status_code == 400
        assert requests.get(f"{API}/admin/stats", headers=H["male"]).status_code == 403


# ---------- Featured packages + month-paid fix ----------
class TestFeatured:
    def test_packages_buy_and_extend(self):
        o, v = H["owner"], H["venue"]
        r = requests.get(f"{API}/manage/venue/featured-packages", headers=v)
        assert r.status_code == 200, r.text
        assert {p["days"]: p["price"] for p in r.json()["packages"]} == {7: 50.0, 30: 150.0, 90: 350.0}
        assert requests.put(f"{API}/admin/featured-packages", headers=o, json={"p7": 60, "p30": 160, "p90": 360}).status_code == 200
        assert {p["days"]: p["price"] for p in requests.get(f"{API}/manage/venue/featured-packages", headers=v).json()["packages"]}[7] == 60
        assert requests.put(f"{API}/admin/featured-packages", headers=o, json={"p7": 0, "p30": 1, "p90": 1}).status_code == 422
        assert requests.post(f"{API}/manage/venue/featured-packages/buy", headers=v, json={"days": 14}).status_code == 400
        r = requests.post(f"{API}/manage/venue/featured-packages/buy", headers=v, json={"days": 7, "return_url": BASE_URL})
        assert r.status_code == 200, r.text
        d = r.json(); CLEAN["featured_purchases"].append(d["purchase"]["id"]); CLEAN["payment_transactions"].append(d["session_id"])
        assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["purchase"]["price"] == 60
        # simulate paid via handler
        ven = mdb.venues.find_one({"is_demo": True})
        before = ven.get("featured_until")
        sys.path.insert(0, "/app/backend")
        import server  # noqa
        import featured  # noqa
        asyncio.run(featured.on_featured_paid({"ref_id": d["purchase"]["id"]}))
        after = mdb.venues.find_one({"is_demo": True})["featured_until"]
        if before and before > datetime.now(timezone.utc).isoformat():
            assert abs((datetime.fromisoformat(after) - datetime.fromisoformat(before)).total_seconds() - 7 * 86400) < 5
        hist = requests.get(f"{API}/manage/venue/featured-packages", headers=v).json()["history"]
        assert hist and hist[0]["days"] == 7
        assert requests.get(f"{API}/manage/venue/featured-packages", headers=H["male"]).status_code in (403, 404)

    def test_month_paid_then_new_fee_owed(self):
        o, v = H["owner"], H["venue"]
        ven = mdb.venues.find_one({"is_demo": True}); vid = str(ven["_id"])
        for i in range(2):
            CLEAN["venue_fees"].append(str(mdb.venue_fees.insert_one({"venue_id": vid, "partner_id": ven["partner_id"], "booking_id": f"TEST_{RUN}_{i}", "user_id": "TEST",
                                                                       "amount": 0.5, "month": MONTH, "created_at": datetime.now(timezone.utc).isoformat()}).inserted_id))
        assert requests.post(f"{API}/admin/venues/{vid}/owed/{MONTH}/paid", headers=o).status_code == 200
        m = [x for x in requests.get(f"{API}/manage/venue/owed", headers=v).json()["months"] if x["month"] == MONTH][0]
        assert m["paid"] is True and m["remaining"] == 0
        CLEAN["venue_fees"].append(str(mdb.venue_fees.insert_one({"venue_id": vid, "partner_id": ven["partner_id"], "booking_id": f"TEST_{RUN}_x", "user_id": "TEST",
                                                                   "amount": 0.5, "month": MONTH, "created_at": datetime.now(timezone.utc).isoformat()}).inserted_id))
        m = [x for x in requests.get(f"{API}/manage/venue/owed", headers=v).json()["months"] if x["month"] == MONTH][0]
        assert m["paid"] is False and m["remaining"] == 0.5, m


# ---------- C) Academies ----------
class TestAcademies:
    def test_list_filters(self):
        h = H["male"]
        all_ = requests.get(f"{API}/academies", headers=h).json()
        demo = [a for a in all_ if a["name"] == "أكاديمية النجوم - تجريبي"]
        assert demo and demo[0]["programs_count"] == 2 and demo[0]["gender"] == "boys"
        assert any(a["id"] == demo[0]["id"] for a in requests.get(f"{API}/academies", headers=h, params={"sport": "padel", "city": "جدة", "gender": "boys", "age": 10}).json())
        assert not any(a["id"] == demo[0]["id"] for a in requests.get(f"{API}/academies", headers=h, params={"gender": "girls"}).json())
        assert not any(a["id"] == demo[0]["id"] for a in requests.get(f"{API}/academies", headers=h, params={"age": 20}).json())
        assert not any(a["id"] == demo[0]["id"] for a in requests.get(f"{API}/academies", headers=h, params={"sport": "chess"}).json())
        H["aid"] = demo[0]["id"]

    def test_register_rules_and_decide(self):
        aid = H["aid"]
        d = requests.get(f"{API}/academies/{aid}", headers=H["male"]).json()
        assert d["can_register"] is True and len(d["programs"]) == 2 and len(d["announcements"]) >= 2
        assert requests.get(f"{API}/academies/{aid}", headers=H["female"]).json()["can_register"] is False
        prog = [p for p in d["programs"] if p["age_min"] == 6][0]
        body = {"program_id": prog["id"], "player_name": f"TEST_ابن{RUN}", "player_age": 8, "phone": "0500000000"}
        assert requests.post(f"{API}/academies/{aid}/register", headers=H["female"], json=body).status_code == 403
        assert requests.post(f"{API}/academies/{aid}/register", headers=H["male"], json={**body, "player_age": 12}).status_code == 400  # program 6-10
        assert requests.post(f"{API}/academies/{aid}/register", headers=H["male"], json={**body, "program_id": None, "player_age": 20}).status_code == 400
        r = requests.post(f"{API}/academies/{aid}/register", headers=H["male"], json=body)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]; CLEAN["academy_registrations"].append(rid)
        assert requests.post(f"{API}/academies/{aid}/register", headers=H["male"], json=body).status_code == 400  # duplicate pending
        r2 = requests.post(f"{API}/academies/{aid}/register", headers=H["male"], json={**body, "player_name": f"TEST_ابن2{RUN}"})
        assert r2.status_code == 200; CLEAN["academy_registrations"].append(r2.json()["id"])
        acad_uid = mdb.users.find_one({"email": "academy@leabatna.com"})["_id"]
        assert mdb.notifications.find_one({"user_id": str(acad_uid), "body": {"$regex": f"TEST_ابن{RUN}"}}), "academy not notified"
        regs = requests.get(f"{API}/manage/academy/registrations", headers=H["academy"]).json()
        assert any(x["id"] == rid for x in regs)
        assert requests.post(f"{API}/manage/academy/registrations/{rid}/decide", headers=H["academy"], json={"accept": True, "note": "TEST أهلاً"}).status_code == 200
        assert requests.post(f"{API}/manage/academy/registrations/{rid}/decide", headers=H["academy"], json={"accept": False}).status_code == 400
        assert requests.post(f"{API}/manage/academy/registrations/{r2.json()['id']}/decide", headers=H["academy"], json={"accept": False}).status_code == 200
        player = mdb.users.find_one({"email": "player@leabatna.com"})
        assert mdb.notifications.find_one({"user_id": str(player["_id"]), "type": "academy_registration", "body": {"$regex": f"TEST_ابن{RUN}"}})
        mine = requests.get(f"{API}/me/academy-registrations", headers=H["male"]).json()
        st = {x["id"]: x["status"] for x in mine}
        assert st[rid] == "accepted" and st[r2.json()["id"]] == "rejected"
        assert requests.get(f"{API}/manage/academy", headers=H["venue"]).status_code == 403

    def test_featured_announcement_gender(self):
        o = H["owner"]
        anns = requests.get(f"{API}/admin/announcements", headers=o).json()
        camp = [a for a in anns if a["kind"] == "camp" and not a["featured"]][0]
        assert requests.put(f"{API}/admin/announcements/{camp['id']}/featured", headers=o, json={"on": True}).status_code == 200
        assert any(a["id"] == camp["id"] for a in requests.get(f"{API}/featured/announcements", headers=H["male"]).json())
        assert not any(a["id"] == camp["id"] for a in requests.get(f"{API}/featured/announcements", headers=H["female"]).json())
        assert requests.put(f"{API}/admin/announcements/{camp['id']}/featured", headers=o, json={"on": False}).status_code == 200
        assert not any(a["id"] == camp["id"] for a in requests.get(f"{API}/featured/announcements", headers=H["male"]).json())


# ---------- Smoke ----------
def test_smoke():
    assert requests.get(f"{API}/activities", headers=H["male"]).status_code == 200
    assert requests.get(f"{API}/venues").status_code == 200
