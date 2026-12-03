# Phase 3 retest (iteration 5): proceed recalculation, venue cancel reason, negotiation pay reuse, COD delivered paid, brand-only timeline, contract discount
import os
from datetime import datetime, timedelta, timezone
import pytest, requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CREDS = {"player": ("player@leabatna.com", "Player123"), "owner": ("owner@leabatna.com", "Owner123"),
         "partner": ("partner@leabatna.com", "Partner123"), "venue": ("venue@leabatna.com", "Venue123")}
IMG = "https://images.unsplash.com/photo-1517649763962-0c623066013b"
mdb = MongoClient(os.environ.get("MONGO_URL"))[os.environ.get("DB_NAME")]
CREATED = {"orders": [], "bookings": [], "negotiations": [], "subscriptions": [], "products": []}
SHIP = {"name": "TEST_buyer", "phone": "0500000000", "region": "منطقة الرياض", "city": "الرياض", "address": "TEST street 1"}


def login(role):
    e, p = CREDS[role]
    r = requests.post(f"{API}/auth/login", json={"email": e, "password": p})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def H():
    return {k: login(k) for k in CREDS}


@pytest.fixture(scope="module", autouse=True)
def cleanup(H):
    yield
    for coll, ids in CREATED.items():
        for i in ids:
            getattr(mdb, coll).delete_one({"_id": ObjectId(i)})


def mk_product(H, who, price=120, stock=20):
    cats = requests.get(f"{API}/store/categories").json()
    body = {"name": f"TEST_منتج_{who}", "price": price, "category": cats[0]["key"], "sports": ["football"], "stock": stock, "images": [IMG], "sizes": []}
    r = requests.post(f"{API}/manage/products", headers=H[who], json=body)
    assert r.status_code == 200, r.text
    CREATED["products"].append(r.json()["id"])
    return r.json()


@pytest.fixture(scope="module")
def pprod(H):
    return mk_product(H, "partner")


@pytest.fixture(scope="module")
def bprod(H):
    return mk_product(H, "owner", price=80)


def cod(H, pid, qty):
    r = requests.post(f"{API}/orders", headers=H["player"], json={"items": [{"product_id": pid, "qty": qty}], "shipping": SHIP, "payment_method": "cod"})
    assert r.status_code == 200, r.text
    o = r.json()["order"]; CREATED["orders"].append(o["id"])
    return o


def mine(H, oid_):
    return [o for o in requests.get(f"{API}/orders/mine", headers=H["player"]).json() if o["id"] == oid_][0]


def managed(H, who, oid_):
    return [o for o in requests.get(f"{API}/manage/orders", headers=H[who]).json() if o["id"] == oid_][0]


# Fix 1: proceed recalculates line_total / commission / commission_total
class TestProceedRecalc:
    def test_proceed_recalculates(self, H, pprod):
        o = cod(H, pprod["id"], 3)
        unit = o["items"][0]["unit_price"]; pct = o["items"][0]["commission_percent"]
        assert pct == 10
        assert abs(o["commission_total"] - round(unit * 3 * pct / 100, 2)) < 0.01
        assert requests.post(f"{API}/manage/orders/{o['id']}/sent", headers=H["partner"]).status_code == 200
        assert requests.post(f"{API}/admin/orders/{o['id']}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 2}]}).json()["status"] == "shortage"
        r = requests.post(f"{API}/admin/orders/{o['id']}/proceed", headers=H["owner"], json={"index": 0})
        assert r.status_code == 200 and r.json()["status"] == "verified"
        m = mine(H, o["id"]); it = m["items"][0]
        assert abs(it["line_total"] - unit * 2) < 0.01
        assert abs(it["commission"] - round(unit * 2 * pct / 100, 2)) < 0.01
        assert abs(m["commission_total"] - round(unit * 2 * pct / 100, 2)) < 0.01
        assert abs(m["total"] - (o["total"] - unit)) < 0.01
        assert abs(it["refund_amount"] - unit) < 0.01
        assert m["payment_status"] == "unpaid" and not m.get("refund_required")
        po = managed(H, "partner", o["id"])
        assert abs(po["total"] - unit * 2) < 0.01 and abs(po["commission_total"] - round(unit * 2 * pct / 100, 2)) < 0.01
        ow = managed(H, "owner", o["id"])
        assert abs(ow["commission_total"] - m["commission_total"]) < 0.01
        n = requests.get(f"{API}/notifications", headers=H["player"]).json()
        n = n.get("items", n) if isinstance(n, dict) else n
        assert any("خصم" in (x.get("body") or x.get("message") or "") for x in n[:5])

    def test_proceed_zero_received_cancels_line(self, H, pprod):
        o = cod(H, pprod["id"], 2)
        requests.post(f"{API}/manage/orders/{o['id']}/sent", headers=H["partner"])
        requests.post(f"{API}/admin/orders/{o['id']}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 0}]})
        r = requests.post(f"{API}/admin/orders/{o['id']}/proceed", headers=H["owner"], json={"index": 0})
        assert r.status_code == 200 and r.json()["status"] == "cancelled"
        m = mine(H, o["id"])
        assert m["items"][0]["line_total"] == 0 and m["commission_total"] == 0 and abs(m["total"] - (o["total"] - o["items"][0]["line_total"])) < 0.01

    def test_cancel_after_proceed_stock_release(self, H, pprod):
        """Known minor (iteration 4): release_stock on cancel returns full qty even after proceed reduced it."""
        s0 = requests.get(f"{API}/products/{pprod['id']}").json()["stock"]
        o = cod(H, pprod["id"], 3)
        requests.post(f"{API}/manage/orders/{o['id']}/sent", headers=H["partner"])
        requests.post(f"{API}/admin/orders/{o['id']}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 2}]})
        requests.post(f"{API}/admin/orders/{o['id']}/proceed", headers=H["owner"], json={"index": 0})
        assert requests.post(f"{API}/admin/orders/{o['id']}/status", headers=H["owner"], json={"status": "cancelled"}).status_code == 200
        s1 = requests.get(f"{API}/products/{pprod['id']}").json()["stock"]
        print(f"stock before={s0} after cancel={s1}")
        assert s1 == s0, f"stock inflated/deflated: before {s0}, after {s1}"


# Fix 5: COD delivered -> paid; brand-only order has no 'sent' event
class TestCodDelivered:
    def test_brand_cod_delivered_marks_paid(self, H, bprod):
        o = cod(H, bprod["id"], 1)
        assert all(not i.get("partner_id") for i in o["items"])
        r = requests.post(f"{API}/admin/orders/{o['id']}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 1}]})
        assert r.status_code == 200 and r.json()["status"] == "verified"
        assert requests.post(f"{API}/admin/orders/{o['id']}/status", headers=H["owner"], json={"status": "shipped"}).status_code == 200
        assert mine(H, o["id"])["payment_status"] == "unpaid"
        assert requests.post(f"{API}/admin/orders/{o['id']}/status", headers=H["owner"], json={"status": "delivered"}).status_code == 200
        m = mine(H, o["id"])
        assert m["status"] == "delivered" and m["payment_status"] == "paid"
        assert "sent" not in [t["status"] for t in m["timeline"]]


# Fix 2: venue cancel reason persisted & notified
def future_day(offset):
    d = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=offset)
    while d.weekday() == 4:
        d += timedelta(days=1)
    return d.isoformat()


@pytest.fixture(scope="module")
def venue():
    v = [x for x in requests.get(f"{API}/venues").json() if "النخبة" in x["name"]][0]
    return requests.get(f"{API}/venues/{v['id']}").json()


class TestVenueCancel:
    def test_cancel_reason_saved(self, H, venue):
        c = [c for c in venue["courts"] if c["sport"] == "padel" and c["gender"] == "men"][0]
        r = requests.post(f"{API}/bookings", headers=H["player"], json={"court_id": c["id"], "date": future_day(13), "start": "20:00", "payment_method": "venue", "return_url": BASE_URL})
        assert r.status_code == 200, r.text
        b = r.json()["booking"]; CREATED["bookings"].append(b["id"])
        r = requests.post(f"{API}/manage/venue/bookings/{b['id']}/cancel", headers=H["venue"], json={"reason": "TEST_صيانة الإضاءة"})
        assert r.status_code == 200
        got = [x for x in requests.get(f"{API}/bookings/mine", headers=H["player"]).json() if x["id"] == b["id"]][0]
        assert got["status"] == "cancelled" and got["cancel_reason"] == "TEST_صيانة الإضاءة"
        n = requests.get(f"{API}/notifications", headers=H["player"]).json()
        n = n.get("items", n) if isinstance(n, dict) else n
        assert any("TEST_صيانة الإضاءة" in (x.get("body") or x.get("message") or "") for x in n[:5])
        assert requests.post(f"{API}/manage/venue/bookings/{b['id']}/cancel", headers=H["venue"], json={"reason": "x" * 201}).status_code in (400, 422)


# Fix 4: repeated pay reuses pending subscription
class TestNegotiationPayReuse:
    def test_pay_twice_same_subscription(self, H, venue):
        plan = venue["plans"][-1]
        r = requests.post(f"{API}/negotiations", headers=H["player"], json={"plan_id": plan["id"], "price": max(1, plan["price"] * 0.7), "people": 1,
                          "duration_value": plan["duration_value"], "duration_unit": plan["duration_unit"], "notes": "TEST_reuse"})
        assert r.status_code == 200, r.text
        n = r.json(); CREATED["negotiations"].append(n["id"])
        assert requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["venue"], json={"action": "accept"}).json()["status"] == "agreed"
        d1 = requests.post(f"{API}/negotiations/{n['id']}/pay", headers=H["player"], json={"return_url": BASE_URL}).json()
        d2 = requests.post(f"{API}/negotiations/{n['id']}/pay", headers=H["player"], json={"return_url": BASE_URL}).json()
        for d in (d1, d2):
            CREATED["subscriptions"].append(d["subscription"]["id"])
        assert d1["subscription"]["id"] == d2["subscription"]["id"]
        assert d2["checkout_url"].startswith("https://checkout.stripe.com")
        assert mdb.subscriptions.count_documents({"negotiation_id": n["id"], "status": "pending_payment"}) == 1
        assert abs(d2["subscription"]["price"] - round(plan["price"] * 0.7, 2)) < 0.01


# Fix 7: contract discount available to partner product form
class TestContractDiscount:
    def test_partner_me_contract_and_storefront(self, H, pprod):
        me = requests.get(f"{API}/partners/me", headers=H["partner"]).json()
        assert me["contract"]["discount_percent"] == 15
        sf = requests.get(f"{API}/store/partners/{pprod['partner_id']}").json()
        assert sf["discount_percent"] == 15
