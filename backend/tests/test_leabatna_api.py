# Leabatna API regression tests: auth, games, regions, activities, join requests, notifications, me
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests


def _backend_url():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if not url:
        for line in open("/app/mobile/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                url = line.split("=", 1)[1].strip()
    return url.rstrip("/")


BASE = _backend_url() + "/api"
ORG = {"email": "organizer@leabatna.com", "password": "Organizer123"}
PLAYER = {"email": "player@leabatna.com", "password": "Player123"}


def login(creds):
    r = requests.post(f"{BASE}/auth/login", json=creds)
    assert r.status_code == 200, r.text
    return r.json()


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def register():
    email = f"test_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{BASE}/auth/register", json={"name": "TEST_User", "email": email, "password": "Test1234", "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture(scope="module")
def org():
    return login(ORG)


@pytest.fixture(scope="module")
def player():
    return login(PLAYER)


def future(h=48):
    return (datetime.now(timezone.utc) + timedelta(hours=h)).isoformat()


# Auth
class TestAuth:
    def test_login_and_me(self, org):
        assert org["user"]["email"] == ORG["email"]
        assert "password_hash" not in org["user"]
        r = requests.get(f"{BASE}/auth/me", headers=H(org["token"]))
        assert r.status_code == 200 and r.json()["email"] == ORG["email"]

    def test_login_wrong_pw(self):
        r = requests.post(f"{BASE}/auth/login", json={"email": ORG["email"], "password": "bad"})
        assert r.status_code == 401

    def test_register_dup(self):
        u = register()
        r = requests.post(f"{BASE}/auth/register", json={"name": "TEST_x", "email": u["user"]["email"], "password": "Test1234", "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
        assert r.status_code == 400

    def test_me_no_token(self):
        assert requests.get(f"{BASE}/auth/me").status_code == 401

    def test_me_bad_token(self):
        assert requests.get(f"{BASE}/auth/me", headers=H("abc")).status_code == 401


# Reference data
class TestRef:
    def test_games(self):
        g = requests.get(f"{BASE}/games").json()
        assert len(g) == 8

    def test_regions(self):
        r = requests.get(f"{BASE}/regions").json()
        assert len(r) == 13
        assert sum(len(x["cities"]) for x in r) == 151


# Activities list + filters
class TestActivities:
    def test_list_and_filters(self):
        acts = requests.get(f"{BASE}/activities").json()
        assert len(acts) >= 10
        assert all("_id" not in a for a in acts)
        remote = requests.get(f"{BASE}/activities", params={"mode": "remote"}).json()
        assert len(remote) >= 2 and all(a["mode"] == "remote" for a in remote)
        g = acts[0]["game_key"]
        assert all(a["game_key"] == g for a in requests.get(f"{BASE}/activities", params={"game": g}).json())
        inp = [a for a in acts if a["mode"] == "in_person"][0]
        byr = requests.get(f"{BASE}/activities", params={"region": inp["region"]}).json()
        assert byr and all(a["region"] == inp["region"] for a in byr)
        byc = requests.get(f"{BASE}/activities", params={"region": inp["region"], "city": inp["city"]}).json()
        assert byc and all(a["city"] == inp["city"] for a in byc)

    def test_create_validation(self, org):
        base = {"game_key": "football", "title": "TEST_val", "mode": "in_person", "starts_at": future(), "max_participants": 4}
        g = requests.get(f"{BASE}/games").json()[0]["key"]
        base["game_key"] = g
        r = requests.post(f"{BASE}/activities", json=base, headers=H(org["token"]))
        assert r.status_code == 400
        r = requests.post(f"{BASE}/activities", json={**base, "region": "x", "city": "y"}, headers=H(org["token"]))
        assert r.status_code == 400
        r = requests.post(f"{BASE}/activities", json={**base, "game_key": "nope"}, headers=H(org["token"]))
        assert r.status_code == 400
        r = requests.post(f"{BASE}/activities", json=base)
        assert r.status_code == 401

    def test_create_remote_and_get(self, org):
        g = requests.get(f"{BASE}/games").json()[0]["key"]
        r = requests.post(f"{BASE}/activities", json={"game_key": g, "title": "TEST_remote", "mode": "remote", "platform": "Discord",
                                                     "starts_at": future(), "max_participants": 3, "lat": 1, "lng": 2, "audience": "men"}, headers=H(org["token"]))
        assert r.status_code == 200, r.text
        a = r.json()
        assert a["lat"] is None and a["platform"] == "Discord" and a["participants_count"] == 1
        d = requests.get(f"{BASE}/activities/{a['id']}", headers=H(org["token"])).json()
        assert d["is_organizer"] is True and d["players"][0]["is_organizer"]

    def test_get_invalid_id(self, org):
        assert requests.get(f"{BASE}/activities/bad", headers=H(org["token"])).status_code == 404
        assert requests.get(f"{BASE}/activities/{'0'*24}", headers=H(org["token"])).status_code == 404


# Join request lifecycle
class TestJoinFlow:
    def test_full_loop(self, org):
        regions = requests.get(f"{BASE}/regions").json()
        reg = regions[0]; city = reg["cities"][0]
        g = requests.get(f"{BASE}/games").json()[0]["key"]
        r = requests.post(f"{BASE}/activities", json={"game_key": g, "title": "TEST_inperson", "mode": "in_person", "region": reg["name"],
                                                     "city": city["name"], "lat": city["lat"], "lng": city["lng"],
                                                     "starts_at": future(), "max_participants": 2, "audience": "men"}, headers=H(org["token"]))
        assert r.status_code == 200, r.text
        aid = r.json()["id"]
        u1, u2, u3 = register(), register(), register()
        # organizer can't join own
        assert requests.post(f"{BASE}/activities/{aid}/join", headers=H(org["token"])).status_code == 400
        before = requests.get(f"{BASE}/notifications/unread-count", headers=H(org["token"])).json()
        for u in (u1, u2, u3):
            assert requests.post(f"{BASE}/activities/{aid}/join", headers=H(u["token"])).status_code == 200
        # dup
        assert requests.post(f"{BASE}/activities/{aid}/join", headers=H(u1["token"])).status_code == 400
        after = requests.get(f"{BASE}/notifications/unread-count", headers=H(org["token"])).json()
        assert after["count"] >= before["count"] + 3 or after["pending_requests"] >= 3
        reqs = requests.get(f"{BASE}/requests/incoming", params={"activity_id": aid}, headers=H(org["token"])).json()
        assert len(reqs) == 3
        by_user = {x["user_id"]: x["id"] for x in reqs}
        # non-organizer cannot accept
        assert requests.post(f"{BASE}/requests/{by_user[u1['user']['id']]}/accept", headers=H(u2["token"])).status_code == 404
        r = requests.post(f"{BASE}/requests/{by_user[u1['user']['id']]}/accept", headers=H(org["token"]))
        assert r.status_code == 200 and r.json()["participants_count"] == 2
        # re-accept processed
        assert requests.post(f"{BASE}/requests/{by_user[u1['user']['id']]}/accept", headers=H(org["token"])).status_code == 400
        # full -> accept beyond max 400
        r = requests.post(f"{BASE}/requests/{by_user[u2['user']['id']]}/accept", headers=H(org["token"]))
        assert r.status_code == 400
        # reject u3
        r = requests.post(f"{BASE}/requests/{by_user[u3['user']['id']]}/reject", headers=H(org["token"]))
        assert r.status_code == 200 and r.json()["status"] == "rejected"
        # full -> new join blocked
        u4 = register()
        assert requests.post(f"{BASE}/activities/{aid}/join", headers=H(u4["token"])).status_code == 400
        # details
        d = requests.get(f"{BASE}/activities/{aid}", headers=H(u1["token"])).json()
        assert d["is_participant"] and d["is_full"] and d["participants_count"] == 2
        # notifications for u1 / u3
        n1 = requests.get(f"{BASE}/notifications", headers=H(u1["token"])).json()
        assert any(n["type"] == "request_accepted" and n["title"] == "تم قبول طلبك" for n in n1)
        n3 = requests.get(f"{BASE}/notifications", headers=H(u3["token"])).json()
        assert any(n["type"] == "request_rejected" for n in n3)
        assert requests.get(f"{BASE}/notifications/unread-count", headers=H(u1["token"])).json()["count"] == 1
        assert requests.post(f"{BASE}/notifications/read-all", headers=H(u1["token"])).status_code == 200
        assert requests.get(f"{BASE}/notifications/unread-count", headers=H(u1["token"])).json()["count"] == 0
        # me/activities
        me1 = requests.get(f"{BASE}/me/activities", headers=H(u1["token"])).json()
        assert any(a["id"] == aid for a in me1["joined"])
        assert any(x["activity_id"] == aid and x["status"] == "accepted" for x in me1["requests"])
        me3 = requests.get(f"{BASE}/me/activities", headers=H(u3["token"])).json()
        assert me3["requests"][0]["status"] == "rejected"
        mo = requests.get(f"{BASE}/me/activities", headers=H(org["token"])).json()
        assert any(a["id"] == aid for a in mo["organized"])
