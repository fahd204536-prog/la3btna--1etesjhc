# Phase 4 fixes (iteration 7) — PART 2: run after paying in Stripe: b old+new sessions, c new, d old only.
# Verifies double-charge handling, collected cap, share lock, cancel rules (user blocked; venue → refund + notifications)
import json
import os

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
S = json.load(open("/tmp/p4fix_state.json"))
U = S["U"]
AID, BID, SHARE, PRICE = S["cost_activity"], S["booking_id"], S["share"], S["price"]


def login(email, pw):
    return {"Authorization": f"Bearer {requests.post(f'{API}/auth/login', json={'email': email, 'password': pw}).json()['token']}"}


def notes(h):
    n = requests.get(f"{API}/notifications", headers=h).json()
    return n.get("items", n) if isinstance(n, dict) else n


@pytest.fixture(scope="module")
def owner():
    return login("owner@leabatna.com", "Owner123")


@pytest.fixture(scope="module")
def venue():
    return login("venue@leabatna.com", "Venue123")


@pytest.fixture(scope="module", autouse=True)
def poll_statuses():
    for k, i in (("b", 0), ("b", 1), ("c", 1), ("d", 0)):
        r = requests.get(f"{API}/payments/status/{S['sessions'][k][i]['session']}", headers=U[k]["h"])
        print(k, i, r.status_code, r.json())
        assert r.status_code == 200 and r.json()["payment_status"] == "paid"


class TestDoubleCharge:
    def test_b_counted_once(self):
        paid = list(mdb.share_payments.find({"activity_id": AID, "user_id": U["b"]["id"], "status": "paid"}))
        assert len(paid) == 1

    def test_payers_no_duplicates(self):
        ex = requests.get(f"{API}/activities/{AID}/extras", headers=U["b"]["h"]).json()
        print("cost", ex["cost"])
        ids = [p["user_id"] for p in ex["cost"]["payers"]]
        assert len(ids) == len(set(ids))
        assert U["b"]["id"] in ids

    def test_owner_refund_alert_for_superseded_session(self, owner):
        al = [x for x in notes(owner) if x["type"] == "admin_order" and "مكرر" in x["title"]]
        print("owner dup alerts", [x["body"] for x in al][:5])
        assert len(al) >= 2  # b old + d old

    def test_user_notified_of_duplicate(self):
        nb = [x for x in notes(U["b"]["h"]) if "مكرر" in x.get("title", "") or "استرداد" in x.get("body", "")]
        print("b notes", [(x["type"], x["title"], x["body"]) for x in notes(U["b"]["h"])])
        assert nb, "user who paid twice got no notification"

    def test_old_only_payment_counts(self):
        # d paid only its OLD (superseded) checkout: money taken once → should count as d's share
        paid = list(mdb.share_payments.find({"activity_id": AID, "user_id": U["d"]["id"], "status": "paid"}))
        print("d paid records", len(paid))
        assert len(paid) == 1, "player paid once (old session) but share not counted"

    def test_collected_not_over_price(self, venue):
        bk = mdb.bookings.find_one({"_id": ObjectId(BID)})
        ex = requests.get(f"{API}/activities/{AID}/extras", headers=U["b"]["h"]).json()
        print("price", PRICE, "collected", bk.get("collected"), "paid_total", ex["cost"]["paid_total"])
        assert ex["cost"]["paid_total"] == bk.get("collected")
        assert bk.get("collected", 0) <= PRICE + 0.01, "collected exceeds booking price (concurrent pending sessions)"


class TestLocks:
    def test_share_locked_after_paid(self):
        r = requests.patch(f"{API}/activities/{AID}/share", headers=U["org"]["h"], json={"amount": 10})
        assert r.status_code == 400, r.text

    def test_pay_share_refused_when_exceeding(self):
        r = requests.post(f"{API}/activities/{AID}/pay-share", headers=U["org"]["h"], json={"return_url": BASE_URL})
        print("org pay-share", r.status_code, r.text[:120])
        assert r.status_code == 400

    def test_double_pay_after_paid(self):
        assert requests.post(f"{API}/activities/{AID}/pay-share", headers=U["b"]["h"], json={"return_url": BASE_URL}).status_code == 400

    def test_user_cancel_blocked_with_collected(self):
        r = requests.post(f"{API}/bookings/{BID}/cancel", headers=U["org"]["h"])
        assert r.status_code == 400, r.text
        assert mdb.bookings.find_one({"_id": ObjectId(BID)})["status"] == "confirmed"


class TestVenueCancel:
    def test_venue_cancel_refund_and_notify(self, venue, owner):
        r = requests.post(f"{API}/manage/venue/bookings/{BID}/cancel", headers=venue, json={"reason": "TEST_fx"})
        assert r.status_code == 200, r.text
        bk = mdb.bookings.find_one({"_id": ObjectId(BID)})
        assert bk["status"] == "cancelled" and bk["refund_required"] is True
        for k in ("b", "c"):
            n = [x for x in notes(U[k]["h"]) if x["type"] == "booking" and x.get("activity_id") == AID]
            assert n, f"{k} not notified"
            print(k, n[0]["body"])
        al = [x for x in notes(owner) if x["type"] == "admin_order" and "حجز يحتاج استرداد" in x["title"]]
        assert al and BID[-6:] in al[0]["body"], al[:1]
        print("owner", al[0]["body"])
        org_n = [x for x in notes(U["org"]["h"]) if x["type"] == "booking"]
        assert org_n and "استرداد" in org_n[0]["body"]
