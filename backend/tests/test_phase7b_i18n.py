# Phase 7b: server-side English (errors by Accept-Language, notifications by recipient lang). Cleans up after itself.
import os
import re
from datetime import datetime, timedelta, timezone

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
AR = re.compile(r"[\u0600-\u06FF]")
EN_H = {"Accept-Language": "en"}


def login(email, pw):
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    d = r.json()
    return {"Authorization": f"Bearer {d['token']}"}, d["user"]["id"]


@pytest.fixture(scope="module")
def ctx():
    org_h, org_id = login("organizer@leabatna.com", "Organizer123")
    p_h, p_id = login("player@leabatna.com", "Player123")
    p2_h, p2_id = login("player2@leabatna.com", "Player123")
    t0 = datetime.now(timezone.utc).isoformat()
    c = {"org": (org_h, org_id), "p": (p_h, p_id), "p2": (p2_h, p2_id), "acts": [], "t0": t0}
    yield c
    # cleanup: created activities, their join requests + notifications created since t0, reset langs
    for aid in c["acts"]:
        db.join_requests.delete_many({"activity_id": aid})
        db.notifications.delete_many({"activity_id": aid})
        db.activities.delete_one({"_id": ObjectId(aid)})
    for uid in (org_id, p_id, p2_id):
        db.users.update_one({"_id": ObjectId(uid)}, {"$set": {"lang": "ar"}})


# --- errors ---
def test_login_error_english():
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": f"TEST_nobody_{os.urandom(3).hex()}@example.com", "password": "Wrong1234"}, headers=EN_H)
    print(r.status_code, r.text)
    assert r.status_code in (400, 401, 429)
    assert not AR.search(r.json()["detail"])


def test_login_error_arabic_default():
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": f"TEST_nobody_{os.urandom(3).hex()}@example.com", "password": "Wrong1234"})
    assert r.status_code in (400, 401, 429)
    assert AR.search(r.json()["detail"])


def test_404_activity_english(ctx):
    r = requests.get(f"{BASE_URL}/activities/000000000000000000000000", headers={**ctx["p"][0], **EN_H})
    print(r.status_code, r.text)
    assert r.status_code == 404 and not AR.search(r.json()["detail"])


def test_various_errors_english(ctx):
    h = {**ctx["p"][0], **EN_H}
    out = []
    out.append(requests.get(f"{BASE_URL}/admin/ad-requests", headers=h))  # owner only
    out.append(requests.post(f"{BASE_URL}/requests/000000000000000000000000/accept", headers=h))
    out.append(requests.get(f"{BASE_URL}/auth/me", headers={"Authorization": "Bearer bad", **EN_H}))
    for r in out:
        print(r.status_code, r.text)
    assert all(not AR.search(r.json().get("detail", "") if isinstance(r.json().get("detail"), str) else "") for r in out)


def _make_act(ctx):
    body = {"game_key": "running", "title": "TEST_7b match", "mode": "in_person", "region": "الرياض", "city": "الرياض", "lat": 24.7, "lng": 46.6, "district": "الملقا",
            "starts_at": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat(), "max_participants": 10}
    r = requests.post(f"{BASE_URL}/activities", json=body, headers=ctx["org"][0])
    assert r.status_code in (200, 201), r.text
    aid = r.json()["id"]
    ctx["acts"].append(aid)
    return aid


def _notif(uid, aid, type_):
    return db.notifications.find_one({"user_id": uid, "activity_id": aid, "type": type_}, sort=[("created_at", -1)])


# --- notifications ---
def test_join_notification_english_for_en_organizer(ctx):
    aid = _make_act(ctx)
    db.users.update_one({"_id": ObjectId(ctx["org"][1])}, {"$set": {"lang": "en"}})
    r = requests.post(f"{BASE_URL}/activities/{aid}/join", headers=ctx["p"][0])
    assert r.status_code == 200, r.text
    n = _notif(ctx["org"][1], aid, "join_request")
    print("EN organizer notif:", n["title"], "|", n["body"])
    assert not AR.search(n["title"])
    assert not AR.search(n["body"].replace("سعد اللاعب", ""))  # user name may stay Arabic
    ctx["aid"] = aid


def test_accept_notification_english_for_en_player(ctx):
    aid = ctx["aid"]
    db.users.update_one({"_id": ObjectId(ctx["p"][1])}, {"$set": {"lang": "en"}})
    reqs = requests.get(f"{BASE_URL}/requests/incoming", params={"activity_id": aid}, headers=ctx["org"][0]).json()
    r = requests.post(f"{BASE_URL}/requests/{reqs[0]['id']}/accept", headers=ctx["org"][0])
    assert r.status_code == 200, r.text
    n = _notif(ctx["p"][1], aid, "request_accepted")
    print("EN player notif:", n["title"], "|", n["body"])
    assert not AR.search(n["title"]) and not AR.search(n["body"])


def test_arabic_user_gets_arabic(ctx):
    aid = ctx["aid"]
    db.users.update_one({"_id": ObjectId(ctx["org"][1])}, {"$set": {"lang": "ar"}})
    db.users.update_one({"_id": ObjectId(ctx["p2"][1])}, {"$set": {"lang": "ar"}})
    r = requests.post(f"{BASE_URL}/activities/{aid}/join", headers=ctx["p2"][0])
    assert r.status_code == 200, r.text
    n = _notif(ctx["org"][1], aid, "join_request")
    print("AR organizer notif:", n["title"], "|", n["body"])
    assert n["title"] == "طلب انضمام جديد"
    reqs = requests.get(f"{BASE_URL}/requests/incoming", params={"activity_id": aid}, headers=ctx["org"][0]).json()
    requests.post(f"{BASE_URL}/requests/{reqs[0]['id']}/reject", headers=ctx["org"][0])
    n2 = _notif(ctx["p2"][1], aid, "request_rejected")
    print("AR player2 notif:", n2["title"], "|", n2["body"])
    assert n2["title"] == "تم رفض طلبك" and AR.search(n2["body"])


def test_put_me_lang(ctx):
    r = requests.put(f"{BASE_URL}/me/lang", json={"lang": "en"}, headers=ctx["p"][0])
    assert r.status_code == 200
    assert db.users.find_one({"_id": ObjectId(ctx["p"][1])})["lang"] == "en"
    assert requests.put(f"{BASE_URL}/me/lang", json={"lang": "fr"}, headers=ctx["p"][0]).status_code == 422
    requests.put(f"{BASE_URL}/me/lang", json={"lang": "ar"}, headers=ctx["p"][0])
