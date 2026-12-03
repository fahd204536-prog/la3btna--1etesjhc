# Iteration 14 — Phase 6a: geo search/resolve, academy announcement weekly featuring (Stripe ann_feature), week price, stats academy_ads.
import asyncio
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
H = {}
S = {}


def login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module", autouse=True)
def setup():
    H["owner"] = login("owner@leabatna.com", "Owner123")
    H["academy"] = login("academy@leabatna.com", "Academy123")
    H["male"] = login("player@leabatna.com", "Player123")
    H["female"] = login("player2@leabatna.com", "Player123")
    ann = mdb.academy_announcements.find_one({"featured": False})
    S["ann"] = str(ann["_id"])
    S["notif"] = set(str(n["_id"]) for n in mdb.notifications.find({}, {"_id": 1}))
    S["purchases"], S["sessions"] = [], []
    yield
    if S["purchases"]:
        mdb.ann_feature_purchases.delete_many({"_id": {"$in": [ObjectId(i) for i in S["purchases"]]}})
    if S["sessions"]:
        mdb.payment_transactions.delete_many({"session_id": {"$in": S["sessions"]}})
    mdb.academy_announcements.update_one({"_id": ann["_id"]}, {"$unset": {"featured_until": ""}})
    mdb.settings.update_one({"key": "app"}, {"$unset": {"ann_week_price": ""}})
    new_n = [n["_id"] for n in mdb.notifications.find({}, {"_id": 1}) if str(n["_id"]) not in S["notif"]]
    if new_n:
        mdb.notifications.delete_many({"_id": {"$in": new_n}})


# ---- geo resolve ----
@pytest.mark.parametrize("text,lat,lng", [
    ("24.71, 46.67", 24.71, 46.67),
    ("https://www.google.com/maps/@24.7136,46.6753,15z", 24.7136, 46.6753),
    ("https://maps.google.com/?q=21.5433,39.1728", 21.5433, 39.1728),
    ("https://maps.google.com/maps?ll=26.4207,50.0888&z=12", 26.4207, 50.0888),
    ("https://www.google.com/maps/place/X/@24.1,46.1,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d24.7741!4d46.7385", 24.7741, 46.7385),
])
def test_resolve_formats(text, lat, lng):
    r = requests.get(f"{API}/geo/resolve", params={"text": text}, headers=H["male"])
    assert r.status_code == 200, r.text
    d = r.json()
    assert abs(d["lat"] - lat) < 1e-6 and abs(d["lng"] - lng) < 1e-6


@pytest.mark.parametrize("text", ["hello world", "99.5, 200.1", "https://maps.app.goo.gl/doesnotexist123xyz"])
def test_resolve_invalid(text):
    r = requests.get(f"{API}/geo/resolve", params={"text": text}, headers=H["male"])
    assert r.status_code == 400, r.text


def test_geo_requires_auth():
    assert requests.get(f"{API}/geo/resolve", params={"text": "24.7,46.6"}).status_code in (401, 403)


# ---- geo search (Nominatim; 1 real call + cached repeat) ----
def test_geo_search_and_cache():
    r = requests.get(f"{API}/geo/search", params={"q": "الملقا"}, headers=H["male"])
    assert r.status_code == 200, r.text
    data = r.json()
    assert isinstance(data, list) and data, data
    assert {"name", "lat", "lng"} <= set(data[0])
    t = time.time()
    r2 = requests.get(f"{API}/geo/search", params={"q": "الملقا"}, headers=H["male"])
    assert r2.status_code == 200 and r2.json() == data
    assert time.time() - t < 1.0
    assert requests.get(f"{API}/geo/search", params={"q": "a"}, headers=H["male"]).json() == []


# ---- week price ----
def test_week_price_default_and_edit():
    r = requests.get(f"{API}/admin/ann-week-price", headers=H["owner"])
    assert r.status_code == 200 and r.json()["price"] == 30
    assert requests.get(f"{API}/admin/ann-week-price", headers=H["academy"]).status_code == 403
    assert requests.put(f"{API}/admin/ann-week-price", json={"price": 0}, headers=H["owner"]).status_code == 422
    assert requests.put(f"{API}/admin/ann-week-price", json={"price": 25}, headers=H["owner"]).status_code == 200
    assert requests.get(f"{API}/admin/ann-week-price", headers=H["owner"]).json()["price"] == 25


# ---- buy feature + paid + extension ----
def _buy(weeks):
    r = requests.post(f"{API}/manage/academy/announcements/{S['ann']}/feature", json={"weeks": weeks}, headers=H["academy"])
    assert r.status_code == 200, r.text
    d = r.json()
    S["purchases"].append(d["purchase"]["id"])
    S["sessions"].append(d["session_id"])
    return d


def test_buy_validation():
    assert requests.post(f"{API}/manage/academy/announcements/{S['ann']}/feature", json={"weeks": 5}, headers=H["academy"]).status_code == 422
    assert requests.post(f"{API}/manage/academy/announcements/{S['ann']}/feature", json={"weeks": 1}, headers=H["male"]).status_code in (403, 404)


def test_buy_paid_and_extend():
    before = requests.get(f"{API}/admin/stats", headers=H["owner"]).json()
    ads_before = next(s for s in before["revenue"]["sources"] if s["key"] == "academy_ads")["amount"] if "revenue" in before and "sources" in before["revenue"] else None
    d1 = _buy(2)
    assert d1["purchase"]["price"] == 50 and d1["checkout_url"].startswith("https://")
    tx = mdb.payment_transactions.find_one({"session_id": d1["session_id"]})
    assert tx and tx["kind"] == "ann_feature"
    d2 = _buy(1)
    sys.path.insert(0, "/app/backend")
    import server  # noqa
    import academies

    async def run():
        await academies.on_feature_paid({"ref_id": d1["purchase"]["id"]})
        a1 = await academies.db.academy_announcements.find_one({"_id": ObjectId(S["ann"])})
        await academies.on_feature_paid({"ref_id": d1["purchase"]["id"]})  # idempotent
        a1b = await academies.db.academy_announcements.find_one({"_id": ObjectId(S["ann"])})
        await academies.on_feature_paid({"ref_id": d2["purchase"]["id"]})
        a2 = await academies.db.academy_announcements.find_one({"_id": ObjectId(S["ann"])})
        return a1["featured_until"], a1b["featured_until"], a2["featured_until"]
    u1, u1b, u2 = asyncio.run(run())
    now = datetime.now(timezone.utc)
    d_u1 = datetime.fromisoformat(u1) - now
    assert timedelta(days=13, hours=23) < d_u1 <= timedelta(days=14, minutes=1)
    assert u1 == u1b
    assert abs((datetime.fromisoformat(u2) - datetime.fromisoformat(u1)) - timedelta(weeks=1)) < timedelta(seconds=1)
    S["stats_before"] = before


def test_stats_academy_ads():
    st = requests.get(f"{API}/admin/stats", headers=H["owner"]).json()
    txt = str(st)
    assert "academy_ads" in txt and "تمييز إعلانات الأكاديميات" in txt
    S["stats"] = st


def test_featured_list_filters():
    def ids(h, **p):
        r = requests.get(f"{API}/featured/announcements", params=p, headers=h)
        assert r.status_code == 200, r.text
        return {x["id"]: x for x in r.json()}
    m = ids(H["male"])
    assert S["ann"] in m and m[S["ann"]]["is_featured"] is True
    assert S["ann"] not in ids(H["female"])
    assert S["ann"] in ids(H["male"], city="جدة")
    assert S["ann"] not in ids(H["male"], city="الرياض")
    assert S["ann"] in ids(H["male"], region="منطقة مكة المكرمة")
    assert S["ann"] not in ids(H["male"], region="منطقة الرياض")
    assert S["ann"] in ids(H["male"], lat=21.6, lng=39.2)
    assert S["ann"] not in ids(H["male"], lat=24.71, lng=46.67)
