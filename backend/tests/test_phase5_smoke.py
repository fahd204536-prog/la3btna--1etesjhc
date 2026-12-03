# Iteration 11 — regression smoke (read-mostly): logins, activities, dues, chat, store, admin, subscriptions disabled.
import os
import uuid
from datetime import datetime, timedelta, timezone

import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CREDS = {"organizer@leabatna.com": "Organizer123", "player@leabatna.com": "Player123", "player2@leabatna.com": "Player123",
         "owner@leabatna.com": "Owner123", "partner@leabatna.com": "Partner123", "venue@leabatna.com": "Venue123"}


def h(email):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": CREDS[email]})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_all_seed_logins_and_me():
    for e in CREDS:
        me = requests.get(f"{API}/auth/me", headers=h(e)).json()
        assert me["email"] == e and "password" not in str(me).lower().replace("password_", "")


def test_activities_list():
    r = requests.get(f"{API}/activities", headers=h("player@leabatna.com"))
    assert r.status_code == 200 and len(r.json()) >= 1 and "_id" not in r.json()[0]


def test_dues_shape():
    d = requests.get(f"{API}/me/dues", headers=h("player@leabatna.com")).json()
    assert {"dues", "credit", "fee", "limit", "blocked"} <= set(d) and d["fee"] == 0.5


def test_chat_on_test_activity():
    run = uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/auth/register", json={"name": "TEST_p5s", "email": f"test_p5s_{run}@leabatna.com", "password": "Test1234",
                                                     "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
    assert r.status_code == 200
    open("/tmp/p5_users.txt", "a").write(r.json()["user"]["id"] + "\n")
    hh = {"Authorization": f"Bearer {r.json()['token']}"}
    a = requests.post(f"{API}/activities", headers=hh, json={"game_key": "football", "title": f"TEST_P5S {run}", "mode": "in_person", "region": "منطقة الرياض",
                                                              "city": "الرياض", "district": "الملقا", "lat": 24.8, "lng": 46.6, "max_participants": 4, "audience": "men",
                                                              "starts_at": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()}).json()
    assert requests.post(f"{API}/activities/{a['id']}/messages", headers=hh, json={"text": "TEST hello"}).status_code == 200
    msgs = requests.get(f"{API}/activities/{a['id']}/messages", headers=hh).json()
    items = msgs if isinstance(msgs, list) else msgs.get("messages", [])
    assert any(m.get("text") == "TEST hello" for m in items)


def test_store_listing():
    r = requests.get(f"{API}/products")
    assert r.status_code == 200, r.text


def test_admin_endpoints_load():
    o = h("owner@leabatna.com")
    for p in ("/admin/featured", "/admin/fees", "/admin/settings", "/admin/venues-activity", "/admin/complaints"):
        assert requests.get(f"{API}{p}", headers=o).status_code == 200, p


def test_subscriptions_disabled():
    assert requests.get(f"{API}/subscriptions/mine", headers=h("player@leabatna.com")).status_code == 404
    assert requests.get(f"{API}/manage/venue/subscriptions", headers=h("venue@leabatna.com")).status_code == 404
