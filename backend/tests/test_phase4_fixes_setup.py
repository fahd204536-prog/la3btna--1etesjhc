# Phase 4 fixes (iteration 7) — PART 1 (setup, no Stripe payment yet):
# share cap, one-pending-per-user, organizer pay-share, complaint relationship rules, user cancel w/o collected.
# Writes /tmp/p4fix_state.json; pay sessions in browser, then run test_phase4_fixes_verify.py, then p4fix_cleanup.py
import json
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
STATE = "/tmp/p4fix_state.json"
RUN = uuid.uuid4().hex[:6]
U, ST = {}, {"users": [], "activities": [], "bookings": [], "sessions": {}}


def save():
    json.dump({**ST, "U": U}, open(STATE, "w"))


def reg(key):
    email = f"test_fx{key}_{RUN}@leabatna.com"
    r = requests.post(f"{API}/auth/register", json={"name": f"TEST_fx{key}", "email": email, "password": "Test1234",
                                                     "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
    assert r.status_code == 200, r.text
    d = r.json()
    ST["users"].append(d["user"]["id"])
    U[key] = {"id": d["user"]["id"], "h": {"Authorization": f"Bearer {d['token']}"}, "email": email, "token": d["token"]}
    save()


def future(days=5):
    return (datetime.now(timezone.utc) + timedelta(days=days)).replace(hour=18, minute=0, second=0, microsecond=0).isoformat()


def make_activity(h, maxp, **extra):
    body = {"game_key": "football", "title": f"TEST_FX {RUN}", "mode": "in_person", "region": "منطقة الرياض", "city": "الرياض",
            "district": "الملقا", "lat": 24.8, "lng": 46.6, "starts_at": future(), "max_participants": maxp, "audience": "men", **extra}
    r = requests.post(f"{API}/activities", headers=h, json=body)
    assert r.status_code == 200, r.text
    ST["activities"].append(r.json()["id"])
    save()
    return r.json()


def join_accept(org, member, aid):
    assert requests.post(f"{API}/activities/{aid}/join", headers=member["h"]).status_code == 200
    rid = [x for x in requests.get(f"{API}/requests/incoming", headers=org["h"]).json() if x["activity_id"] == aid and x["user_id"] == member["id"]][0]["id"]
    assert requests.post(f"{API}/requests/{rid}/accept", headers=org["h"]).status_code == 200


def book(h, days):
    vs = requests.get(f"{API}/venues").json()
    v = requests.get(f"{API}/venues/{[x for x in vs if 'النخبة' in x['name']][0]['id']}").json()
    c = [x for x in v["courts"] if x["sport"] == "football" and x["gender"] == "men"][0]
    day = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=days)
    while day.weekday() == 4:
        day += timedelta(days=1)
    slots = requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day.isoformat()}).json()
    start = [s for s in slots if s.get("available", True)][-1]["start"]
    r = requests.post(f"{API}/bookings", headers=h, json={"court_id": c["id"], "date": day.isoformat(), "start": start,
                                                          "payment_method": "venue", "return_url": BASE_URL})
    assert r.status_code == 200, r.text
    b = r.json()["booking"]
    ST["bookings"].append(b["id"])
    save()
    return b


@pytest.fixture(scope="module", autouse=True)
def users():
    for k in ("org", "b", "c", "d", "x"):
        reg(k)
    yield
    save()


class TestUserCancelNoCollected:
    def test_user_cancel_ok_when_nothing_collected(self):
        b = book(U["org"]["h"], 13)
        r = requests.post(f"{API}/bookings/{b['id']}/cancel", headers=U["org"]["h"])
        assert r.status_code == 200, r.text
        assert mdb.bookings.find_one({"_id": ObjectId(b["id"])})["status"] == "cancelled"


class TestShareFixes:
    def test_setup_and_share_cap(self):
        b = book(U["org"]["h"], 12)
        a = make_activity(U["org"]["h"], 4, booking_id=b["id"])
        ST.update(cost_activity=a["id"], booking_id=b["id"], price=b["price"])
        save()
        p = b["price"]
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": p + 1}).status_code == 400
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": p}).status_code == 200
        share = round(p * 0.6, 2)
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": share}).status_code == 200
        ST["share"] = share
        for k in ("b", "c", "d"):
            join_accept(U["org"], U[k], a["id"])
        save()

    def test_one_pending_per_user(self):
        aid = ST["cost_activity"]
        for k in ("b", "c", "d"):
            ss = []
            for _ in range(2):
                r = requests.post(f"{API}/activities/{aid}/pay-share", headers=U[k]["h"], json={"return_url": BASE_URL})
                assert r.status_code == 200, r.text
                ss.append({"session": r.json()["session_id"], "url": r.json()["checkout_url"]})
            ST["sessions"][k] = ss
            save()
            pend = list(mdb.share_payments.find({"activity_id": aid, "user_id": U[k]["id"]}))
            assert len(pend) == 1 and pend[0]["status"] == "pending" and pend[0]["session_id"] == ss[1]["session"], pend
            old_tx = mdb.payment_transactions.find_one({"session_id": ss[0]["session"]})
            assert old_tx["status"] == "superseded", old_tx

    def test_organizer_can_pay_share(self):
        r = requests.post(f"{API}/activities/{ST['cost_activity']}/pay-share", headers=U["org"]["h"], json={"return_url": BASE_URL})
        assert r.status_code == 200, r.text
        assert r.json()["checkout_url"].startswith("https://checkout.stripe.com")
        ST["sessions"]["org"] = [{"session": r.json()["session_id"], "url": r.json()["checkout_url"]}]
        save()


class TestComplaintRules:
    def test_outsider_403(self):
        r = requests.post(f"{API}/complaints", headers=U["x"]["h"], json={"target_id": U["b"]["id"], "reason": "late"})
        assert r.status_code == 403, r.text

    def test_shared_activity_ok_and_duplicate_400(self):
        aid = ST["cost_activity"]
        body = {"target_id": U["c"]["id"], "reason": "late", "description": "TEST_fx", "activity_id": aid}
        assert requests.post(f"{API}/complaints", headers=U["b"]["h"], json=body).status_code == 200
        r = requests.post(f"{API}/complaints", headers=U["b"]["h"], json={**body, "reason": "behavior"})
        assert r.status_code == 400, r.text

    def test_join_request_relation_ok(self):
        a2 = make_activity(U["x"]["h"], 5)
        assert requests.post(f"{API}/activities/{a2['id']}/join", headers=U["d"]["h"]).status_code == 200
        # organizer x may complain about requester d and vice-versa (pending request only)
        assert requests.post(f"{API}/complaints", headers=U["x"]["h"], json={"target_id": U["d"]["id"], "reason": "behavior"}).status_code == 200
        assert requests.post(f"{API}/complaints", headers=U["d"]["h"], json={"target_id": U["x"]["id"], "reason": "other"}).status_code == 200
        # outsider-to-outsider still blocked
        assert requests.post(f"{API}/complaints", headers=U["x"]["h"], json={"target_id": U["b"]["id"], "reason": "other"}).status_code == 403
