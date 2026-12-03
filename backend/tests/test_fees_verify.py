# Iteration 9 — PART 2 (after paying p1, p2, r dues checkouts with 4242): settle → credit → auto-consume, unblock, admin fees, venue cancel
import json
import os

import requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
S = json.load(open("/tmp/fees_state.json"))
U = S["U"]


def h(k):
    return U[k]["h"]


def dues(k):
    return requests.get(f"{API}/me/dues", headers=h(k)).json()


def poll(k):
    r = requests.get(f"{API}/payments/status/{S['pay'][k]['session']}", headers=h(k))
    print(k, r.status_code, r.text[:200])
    return r


import test_fees_setup as fs  # noqa: E402
fs.U.update(U)
fs.ST.update(S)


class TestPaid:
    def test_status_polls(self):
        for k in ("p1", "p2", "r"):
            assert poll(k).status_code == 200

    def test_p1_settled(self):
        d = dues("p1")
        assert d["dues"] == 0 and d["credit"] == 0, d
        pay = [x for x in d["history"] if x["kind"] == "payment"]
        assert len(pay) == 1 and pay[0]["amount"] == 2.0 and pay[0]["credit_added"] == 0

    def test_p2_credit(self):
        d = dues("p2")
        assert d["dues"] == 0 and d["credit"] == 1.5, d
        assert [x for x in d["history"] if x["kind"] == "payment"][0]["credit_added"] == 1.5

    def test_p2_credit_consumed(self):
        for i in range(3):
            r = fs.book_raw(h("p2"), 30 + i)
            assert r.status_code == 200, r.text
            assert r.json()["fee"] == {"fee": 0.5, "from_credit": 0.5, "added_to_dues": 0}
        d = dues("p2")
        assert d["dues"] == 0 and d["credit"] == 0, d
        r = fs.book_raw(h("p2"), 33)
        assert r.json()["fee"]["added_to_dues"] == 0.5 and dues("p2")["dues"] == 0.5

    def test_p1_paid_notification(self):
        n = requests.get(f"{API}/notifications", headers=h("p1")).json()
        assert any(x["type"] == "dues" and "سداد" in x["title"] for x in n)

    def test_r_unblocked(self):
        d = dues("r")
        assert d["dues"] == 0 and not d["blocked"], d
        assert requests.post(f"{API}/activities/{S['act']}/join", headers=h("r")).status_code == 200
        assert fs.book_raw(h("r"), 34).status_code == 200

    def test_double_poll_idempotent(self):
        poll("p1")
        assert dues("p1")["dues"] == 0 and dues("p1")["credit"] == 0


class TestAdmin:
    def test_admin_fees(self):
        oh = {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"email": "owner@leabatna.com", "password": "Owner123"}).json()["token"]}
        d = requests.get(f"{API}/admin/fees", headers=oh).json()
        print({k: v for k, v in d.items() if k != "users"})
        assert d["fee"] == 0.5 and d["limit"] == 5 and d["collected"] >= 9.0 and d["payments"] >= 3
        ids = {u["id"]: u for u in d["users"]}
        assert U["q"]["id"] in ids and ids[U["q"]["id"]]["dues"] == 0.5
        assert requests.get(f"{API}/admin/fees", headers=h("p1")).status_code == 403
        s = requests.get(f"{API}/admin/settings", headers=oh).json()
        assert s["pledge_text"].endswith("وأتعهد بسداد رسوم تأكيد الحجز المستحقة عليّ داخل التطبيق.")
        # settings save fee/limit then restore
        r = requests.put(f"{API}/admin/settings", headers=oh, json={**{k: s[k] for k in ("complaint_threshold", "pledge_text")}, "confirm_fee": 0.75, "debt_limit": 7})
        assert r.status_code == 200, r.text
        assert requests.get(f"{API}/admin/fees", headers=oh).json()["fee"] == 0.75
        r = requests.put(f"{API}/admin/settings", headers=oh, json={**{k: s[k] for k in ("complaint_threshold", "pledge_text")}, "confirm_fee": 0.5, "debt_limit": 5})
        assert r.status_code == 200
        assert requests.get(f"{API}/admin/settings", headers=oh).json()["pledge_version"] == s["pledge_version"]

    def test_seed_users_not_prompted(self):
        for e, p in (("player@leabatna.com", "Player123"), ("organizer@leabatna.com", "Organizer123")):
            tok = requests.post(f"{API}/auth/login", json={"email": e, "password": p}).json()["token"]
            me = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
            assert me["pledge_required"] is False, e


class TestVenueCancel:
    def test_venue_cancel_notifies_linked(self):
        vh = {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"email": "venue@leabatna.com", "password": "Venue123"}).json()["token"]}
        r = requests.post(f"{API}/manage/venue/bookings/{S['act_booking']}/cancel", headers=vh, json={"reason": "TEST صيانة"})
        assert r.status_code == 200, r.text
        n = requests.get(f"{API}/notifications", headers=h("q")).json()
        assert any("أُلغي حجز الملعب" in x["title"] for x in n)
        ex = requests.get(f"{API}/activities/{S['act']}/extras", headers=h("q")).json()
        assert ex["cost"]["booking_cancelled"] is True
