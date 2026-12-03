# Iteration 9 — PART 1: booking confirmation fee (رسوم الجدية), dues, debt limit, cash-only bookings, subscriptions disabled.
# Writes /tmp/fees_state.json (users, bookings, activities, checkout URLs). Pay URLs via browser (4242), then run test_fees_verify.py
import sys

import pytest
import requests

sys.path.insert(0, "/app/backend/tests")
import test_phase4_fixes_setup as t  # noqa: E402

t.STATE = "/tmp/fees_state.json"
API, BASE_URL, mdb, U, ST = t.API, t.BASE_URL, t.mdb, t.U, t.ST
ST["pay"] = {}


def dues(k):
    r = requests.get(f"{API}/me/dues", headers=U[k]["h"])
    assert r.status_code == 200, r.text
    return r.json()


def book_raw(h, days, pm="venue"):
    vs = requests.get(f"{API}/venues").json()
    v = requests.get(f"{API}/venues/{[x for x in vs if 'النخبة' in x['name']][0]['id']}").json()
    c = [x for x in v["courts"] if x["sport"] == "football" and x["gender"] == "men"][0]
    import datetime as dt
    day = dt.datetime.now(dt.timezone(dt.timedelta(hours=3))).date() + dt.timedelta(days=days)
    while day.weekday() == 4:
        day += dt.timedelta(days=1)
    slots = requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day.isoformat()}).json()
    start = [s for s in slots if s.get("available", True)][-1]["start"]
    return requests.post(f"{API}/bookings", headers=h, json={"court_id": c["id"], "date": day.isoformat(), "start": start,
                                                             "payment_method": pm, "return_url": BASE_URL})


def book(k, days):
    r = book_raw(U[k]["h"], days)
    assert r.status_code == 200, r.text
    ST["bookings"].append(r.json()["booking"]["id"])
    t.save()
    return r.json()


def open_pay(k):
    r = requests.post(f"{API}/me/dues/pay", headers=U[k]["h"], json={"return_url": BASE_URL})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["checkout_url"].startswith("https://checkout.stripe.com")
    ST["pay"][k] = {"url": d["checkout_url"], "session": d["session_id"], "amount": d["payment"]["amount"]}
    t.save()
    return d


@pytest.fixture(scope="module", autouse=True)
def users():
    for k in ("p1", "p2", "r", "org", "q"):
        t.reg(k)
        open("/tmp/fees_all_users.txt", "a").write(U[k]["id"] + "\n")
    yield
    t.save()


class TestCashOnly:
    def test_card_booking_rejected(self):
        r = book_raw(U["p1"]["h"], 3, "stripe")
        assert r.status_code == 400 and "نقداً" in r.json()["detail"]

    def test_pay_share_not_routed(self):
        r = requests.post(f"{API}/activities/000000000000000000000000/pay-share", headers=U["p1"]["h"], json={})
        assert r.status_code in (404, 405)


class TestSubscriptionsDisabled:
    def test_endpoints_404(self):
        vh = {"Authorization": f"Bearer {requests.post(f'{API}/auth/login', json={'email': 'venue@leabatna.com', 'password': 'Venue123'}).json()['token']}"}
        for path, h in (("/subscriptions/mine", U["p1"]["h"]), ("/negotiations/mine", U["p1"]["h"]),
                        ("/plans/000000000000000000000000", U["p1"]["h"]), ("/manage/venue/subscriptions", vh),
                        ("/manage/venue/negotiations", vh)):
            assert requests.get(f"{API}{path}", headers=h).status_code == 404, path
        assert requests.post(f"{API}/manage/venue/plans", headers=vh, json={"name": "x"}).status_code in (404, 422)

    def test_venue_plans_empty(self):
        vs = requests.get(f"{API}/venues").json()
        v = requests.get(f"{API}/venues/{[x for x in vs if 'النخبة' in x['name']][0]['id']}").json()
        assert v["plans"] == []


class TestFeesPayLater:
    def test_first_booking_adds_fee(self):
        d = book("p1", 20)
        assert d["fee"] == {"fee": 0.5, "from_credit": 0, "added_to_dues": 0.5}
        x = dues("p1")
        assert x["dues"] == 0.5 and x["pay_amount"] == 2.0 and not x["blocked"] and x["history"][0]["kind"] == "fee"

    def test_three_more_then_pay(self):
        for _ in range(3):
            book("p1", 21)
        x = dues("p1")
        assert x["dues"] == 2.0 and x["pay_amount"] == 2.0 and len([h for h in x["history"] if h["kind"] == "fee"]) == 4
        d = open_pay("p1")
        assert d["payment"]["amount"] == 2.0

    def test_pay_with_no_dues_400(self):
        assert requests.post(f"{API}/me/dues/pay", headers=U["q"]["h"], json={"return_url": BASE_URL}).status_code == 400

    def test_overpay_setup(self):
        book("p2", 22)
        assert dues("p2")["dues"] == 0.5
        assert open_pay("p2")["payment"]["amount"] == 2.0


class TestDebtLimit:
    def test_ten_bookings_then_402(self):
        for i in range(10):
            book("r", 23 + i // 5)
        x = dues("r")
        assert x["dues"] == 5.0 and x["blocked"]
        r = book_raw(U["r"]["h"], 26)
        assert r.status_code == 402 and "عليك مستحقات" in r.json()["detail"], r.text

    def test_join_linked_activity_402(self):
        b = book("org", 27)["booking"]
        a = t.make_activity(U["org"]["h"], 4, booking_id=b["id"])
        ST["act"], ST["act_booking"], ST["price"] = a["id"], b["id"], b["price"]
        t.save()
        r = requests.post(f"{API}/activities/{a['id']}/join", headers=U["r"]["h"])
        assert r.status_code == 402 and "عليك مستحقات" in r.json()["detail"]
        open_pay("r")
        assert ST["pay"]["r"]["amount"] == 5.0


class TestLinkedActivity:
    def test_accept_charges_fee_and_notifies(self):
        t.join_accept(U["org"], U["q"], ST["act"])
        assert dues("q")["dues"] == 0.5
        n = requests.get(f"{API}/notifications", headers=U["q"]["h"]).json()
        n = n if isinstance(n, list) else n.get("items", n.get("notifications", []))
        assert any(x["type"] == "dues" for x in n), n[:3]

    def test_share_cap(self):
        aid = ST["act"]
        assert requests.patch(f"{API}/activities/{aid}/share", headers=U["org"]["h"], json={"amount": ST["price"] + 1}).status_code == 400
        assert requests.patch(f"{API}/activities/{aid}/share", headers=U["org"]["h"], json={"amount": ST["price"]}).status_code == 200
        assert requests.patch(f"{API}/activities/{aid}/share", headers=U["q"]["h"], json={"amount": 10}).status_code == 403
        assert requests.patch(f"{API}/activities/{aid}/share", headers=U["org"]["h"], json={"amount": 50}).status_code == 200

    def test_extras_cost_info(self):
        r = requests.get(f"{API}/activities/{ST['act']}/extras", headers=U["q"]["h"])
        assert r.status_code == 200, r.text
        print("extras", r.json())


class TestCancel:
    def test_user_cancels_own(self):
        bid = ST["bookings"][0]  # p1 first booking
        assert requests.post(f"{API}/bookings/{bid}/cancel", headers=U["p1"]["h"]).status_code == 200
        assert mdb.bookings.find_one({"_id": t.ObjectId(bid)})["status"] == "cancelled"
        print("p1 dues after cancel", dues("p1")["dues"])
