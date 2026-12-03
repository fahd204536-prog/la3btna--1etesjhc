# Phase 4 iteration 8 — PART 1 (setup before Stripe payments): overpay (A1), superseded-old-session (A2), full-collect + cancel (A3)
# Writes /tmp/p4i8_state.json. Then pay in Stripe: a1 b[0], c[0]; a2 d[0] only, e[0]+e[1]; a3 f[0]. Then run test_phase4_iter8_verify.py
import json
import sys

import requests
from pymongo import MongoClient  # noqa: F401

sys.path.insert(0, "/app/backend/tests")
import test_phase4_fixes_setup as t  # noqa: E402

t.STATE = "/tmp/p4i8_state.json"
API, BASE_URL, mdb, U, ST = t.API, t.BASE_URL, t.mdb, t.U, t.ST


def open_share(aid, k, n=1):
    out = []
    for _ in range(n):
        r = requests.post(f"{API}/activities/{aid}/pay-share", headers=U[k]["h"], json={"return_url": BASE_URL})
        assert r.status_code == 200, r.text
        out.append({"session": r.json()["session_id"], "url": r.json()["checkout_url"], "sp": r.json()["share"]["id"]})
    ST["sessions"][f"{aid}:{k}"] = out
    t.save()
    return out


def setup_module(module):
    for k in ("org", "b", "c", "d", "e", "f"):
        t.reg(k)


class TestSetup:
    def test_a1_overpay_setup(self):
        b = t.book(U["org"]["h"], 12)
        a = t.make_activity(U["org"]["h"], 4, booking_id=b["id"])
        share = round(b["price"] * 0.6, 2)
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": share}).status_code == 200
        for k in ("b", "c"):
            t.join_accept(U["org"], U[k], a["id"])
        ST.update(a1=a["id"], a1_booking=b["id"], price=b["price"], a1_share=share)
        open_share(a["id"], "b")
        open_share(a["id"], "c")  # both allowed while collected == 0
        assert mdb.share_payments.count_documents({"activity_id": a["id"], "status": "pending"}) == 2

    def test_a2_superseded_setup(self):
        b = t.book(U["org"]["h"], 11)
        a = t.make_activity(U["org"]["h"], 4, booking_id=b["id"])
        share = round(b["price"] * 0.2, 2)
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": share}).status_code == 200
        for k in ("d", "e"):
            t.join_accept(U["org"], U[k], a["id"])
        ST.update(a2=a["id"], a2_booking=b["id"], a2_share=share)
        for k in ("d", "e"):
            ss = open_share(a["id"], k, 2)
            recs = {r["session_id"]: r["status"] for r in mdb.share_payments.find({"activity_id": a["id"], "user_id": U[k]["id"]})}
            print(k, recs)
            assert recs.get(ss[0]["session"]) == "superseded", recs  # old record kept, not deleted
            assert recs.get(ss[1]["session"]) == "pending", recs

    def test_a3_full_collect_setup(self):
        b = t.book(U["org"]["h"], 10)
        a = t.make_activity(U["org"]["h"], 4, booking_id=b["id"])
        assert requests.patch(f"{API}/activities/{a['id']}/share", headers=U["org"]["h"], json={"amount": b["price"]}).status_code == 200
        t.join_accept(U["org"], U["f"], a["id"])
        ST.update(a3=a["id"], a3_booking=b["id"], a3_price=b["price"])
        open_share(a["id"], "f")
