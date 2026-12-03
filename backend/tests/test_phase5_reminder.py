# Iteration 11 — Phase 5 A: T-60 match reminder loop (in-app 'reminder' notif once per starts_at, re-arms on change). ~4 min.
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:6]
U, CTX = {}, {}


def reg(key):
    r = requests.post(f"{API}/auth/register", json={"name": f"TEST_p5r{key}", "email": f"test_p5r{key}_{RUN}@leabatna.com", "password": "Test1234",
                                                     "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
    assert r.status_code == 200, r.text
    U[key] = {"id": r.json()["user"]["id"], "h": {"Authorization": f"Bearer {r.json()['token']}"}}
    open("/tmp/p5_users.txt", "a").write(U[key]["id"] + "\n")


def reminders(k, aid):
    return [n for n in requests.get(f"{API}/notifications", headers=U[k]["h"]).json() if n["type"] == "reminder" and n["activity_id"] == aid]


def wait_for(count, timeout=80):
    end = time.time() + timeout
    while time.time() < end:
        if all(len(reminders(k, CTX["aid"])) >= count for k in ("o", "p")):
            return True
        time.sleep(5)
    return False


@pytest.fixture(scope="module", autouse=True)
def setup():
    reg("o"), reg("p"), reg("x")
    starts = (datetime.now(timezone.utc) + timedelta(minutes=40)).isoformat()
    body = {"game_key": "football", "title": f"TEST_P5R {RUN}", "mode": "in_person", "region": "منطقة الرياض", "city": "الرياض",
            "district": "الملقا", "lat": 24.8, "lng": 46.6, "starts_at": starts, "max_participants": 2, "audience": "men"}
    r = requests.post(f"{API}/activities", headers=U["o"]["h"], json=body)
    assert r.status_code == 200, r.text
    CTX["aid"] = r.json()["id"]
    assert requests.post(f"{API}/activities/{CTX['aid']}/join", headers=U["p"]["h"]).status_code == 200
    rid = requests.get(f"{API}/requests/incoming", headers=U["o"]["h"]).json()[0]["id"]
    assert requests.post(f"{API}/requests/{rid}/accept", headers=U["o"]["h"]).status_code == 200
    yield


class TestReminder:
    def test_not_sent_while_open(self):
        time.sleep(65)
        assert reminders("o", CTX["aid"]) == []

    def test_sent_once_after_confirm(self):
        r = requests.post(f"{API}/activities/{CTX['aid']}/confirm", headers=U["o"]["h"], json={})
        assert r.status_code == 200, r.text
        assert wait_for(1), "no reminder within 80s"
        n = reminders("p", CTX["aid"])[0]
        assert n["title"] == "مباراتك بعد ساعة — لا تتأخر ⏰" and "الملقا" in n["body"] and f"TEST_P5R {RUN}" in n["body"]
        assert reminders("x", CTX["aid"]) == []  # non-member gets nothing

    def test_no_duplicate_next_loop(self):
        time.sleep(70)
        assert len(reminders("o", CTX["aid"])) == 1 and len(reminders("p", CTX["aid"])) == 1

    def test_rearm_on_new_start(self):
        st = (datetime.now(timezone.utc) + timedelta(minutes=50)).isoformat()
        r = requests.post(f"{API}/activities/{CTX['aid']}/confirm", headers=U["o"]["h"], json={"starts_at": st})
        assert r.status_code == 200, r.text
        assert wait_for(2), "not re-armed within 80s"
        time.sleep(65)
        assert len(reminders("o", CTX["aid"])) == 2 and len(reminders("p", CTX["aid"])) == 2
