# Phase 4 iteration 8 — PART 2 (after Stripe payments): superseded old session counted, overpay atomic cap,
# collected == paid_total, refund notifications, payments/status activity_id, venue cancel → booking_cancelled, complaint unique index
import json
import os
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
S = json.load(open("/tmp/p4i8_state.json"))
U, SS = S["U"], S["sessions"]
A1, A2, A3 = S["a1"], S["a2"], S["a3"]
PRICE = S["price"]


def sess(a, k, i=0):
    return SS[f"{a}:{k}"][i]["session"]


def login(email, pw):
    return {"Authorization": f"Bearer {requests.post(f'{API}/auth/login', json={'email': email, 'password': pw}).json()['token']}"}


def notes(h):
    n = requests.get(f"{API}/notifications", headers=h).json()
    return n.get("items", n) if isinstance(n, dict) else n


def cost(a, k="org"):
    return requests.get(f"{API}/activities/{a}/extras", headers=U[k]["h"]).json()["cost"]


def bk(bid):
    return mdb.bookings.find_one({"_id": ObjectId(bid)})


@pytest.fixture(scope="module")
def owner():
    return login("owner@leabatna.com", "Owner123")


@pytest.fixture(scope="module", autouse=True)
def poll():
    for a, k, i in ((A1, "b", 0), (A1, "c", 0), (A2, "d", 0), (A2, "e", 0), (A2, "e", 1), (A3, "f", 0)):
        r = requests.get(f"{API}/payments/status/{sess(a, k, i)}", headers=U[k]["h"])
        print(k, i, r.status_code, r.json())
        assert r.status_code == 200 and r.json()["payment_status"] == "paid"


# HIGH 1: only the OLD session paid → counted
class TestSupersededOldSession:
    def test_old_record_paid(self):
        recs = {r["session_id"]: r["status"] for r in mdb.share_payments.find({"activity_id": A2, "user_id": U["d"]["id"]})}
        print("d", recs)
        assert recs[sess(A2, "d", 0)] == "paid"
        assert recs[sess(A2, "d", 1)] == "superseded"

    def test_d_in_payers_and_cannot_pay_again(self):
        c = cost(A2, "d")
        assert U["d"]["id"] in [p["user_id"] for p in c["payers"]]
        r = requests.post(f"{API}/activities/{A2}/pay-share", headers=U["d"]["h"], json={"return_url": BASE_URL})
        assert r.status_code == 400, r.text

    def test_both_paid_second_refund(self, owner):
        recs = list(mdb.share_payments.find({"activity_id": A2, "user_id": U["e"]["id"]}))
        st = sorted(r["status"] for r in recs)
        print("e", [(r["status"], r.get("refund_reason")) for r in recs])
        assert st == ["paid", "refund"]
        assert [x for x in notes(U["e"]["h"]) if "استرداد" in x["body"]], "e not notified"
        al = [x["body"] for x in notes(owner) if x["type"] == "admin_order" and "TEST_fxe" in x["body"]]
        print("owner e alert", al[:1])
        assert al and S["a2_share"] and "«" in al[0]

    def test_a2_paid_total(self):
        assert cost(A2)["paid_total"] == 2 * S["a2_share"]

    def test_a2_collected_equals_paid_total(self):
        print("a2 collected", bk(S["a2_booking"]).get("collected"))
        assert abs(bk(S["a2_booking"]).get("collected", 0) - 2 * S["a2_share"]) < 0.01


# HIGH 2: overpay with concurrent pending checkouts
class TestOverpay:
    def test_second_payer_refunded(self, owner):
        recs = {r["user_id"]: r for r in mdb.share_payments.find({"activity_id": A1})}
        st = sorted(r["status"] for r in recs.values())
        print("a1", [(r["user_name"], r["status"], r.get("refund_reason")) for r in recs.values()])
        assert st == ["paid", "refund"]
        loser = [r for r in recs.values() if r["status"] == "refund"][0]
        assert loser["refund_reason"]
        lk = "b" if loser["user_id"] == U["b"]["id"] else "c"
        assert [x for x in notes(U[lk]["h"]) if "استرداد" in x["body"]]
        assert [x for x in notes(owner) if x["type"] == "admin_order" and loser["user_name"] in x["body"]]

    def test_paid_total_not_over(self):
        c = cost(A1)
        print("a1 cost", c)
        assert c["paid_total"] <= c["total"]

    def test_collected_not_over_price(self):
        col = bk(S["a1_booking"]).get("collected", 0)
        print("a1 collected", col, "price", PRICE)
        assert col <= PRICE + 0.01

    def test_a3_collected(self):
        col = bk(S["a3_booking"]).get("collected", 0)
        print("a3 collected", col)
        assert abs(col - S["a3_price"]) < 0.01


# Minor 3
class TestMinor:
    def test_status_old_session_has_activity(self):
        for i in (0, 1):
            r = requests.get(f"{API}/payments/status/{sess(A2, 'd', i)}", headers=U["d"]["h"]).json()
            print(i, r)
            assert r["activity_id"] == A2

    def test_full_collected_pay_refused(self):
        assert cost(A3)["paid_total"] >= cost(A3)["total"]
        r = requests.post(f"{API}/activities/{A3}/pay-share", headers=U["org"]["h"], json={"return_url": BASE_URL})
        assert r.status_code == 400

    def test_complaint_unique_concurrent(self):
        body = {"target_id": U["c"]["id"], "reason": "late", "description": "TEST_i8", "activity_id": A1}
        with ThreadPoolExecutor(4) as ex:
            codes = list(ex.map(lambda _: requests.post(f"{API}/complaints", headers=U["b"]["h"], json=body).status_code, range(4)))
        print("concurrent", codes)
        assert codes.count(200) == 1 and codes.count(400) == 3
        nb = {"target_id": U["c"]["id"], "reason": "late"}
        c1 = requests.post(f"{API}/complaints", headers=U["b"]["h"], json=nb).status_code
        c2 = requests.post(f"{API}/complaints", headers=U["b"]["h"], json=nb).status_code
        print("no-activity", c1, c2)
        assert c2 == 400


class TestVenueCancel:
    def test_cancel_a3_booking_cancelled_flag(self):
        v = login("venue@leabatna.com", "Venue123")
        r = requests.post(f"{API}/manage/venue/bookings/{S['a3_booking']}/cancel", headers=v, json={"reason": "TEST_i8"})
        assert r.status_code == 200, r.text
        c = cost(A3, "f")
        print("a3 after cancel", c)
        assert c["booking_cancelled"] is True
        assert [x for x in notes(U["f"]["h"]) if x["type"] == "booking" and x.get("activity_id") == A3]
