# Phase 3 regression: store sections/categories/storefronts, order verification, venues/bookings, venue management, negotiations/subscriptions
import os, json, threading
from datetime import datetime, timedelta, timezone
import pytest, requests
from bson import ObjectId
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"
CREDS = {"player": ("player@leabatna.com", "Player123"), "player2": ("player2@leabatna.com", "Player123"),
         "owner": ("owner@leabatna.com", "Owner123"), "partner": ("partner@leabatna.com", "Partner123"),
         "venue": ("venue@leabatna.com", "Venue123")}
IMG = "https://images.unsplash.com/photo-1517649763962-0c623066013b"
STATE_FILE = "/tmp/phase3_state.json"
mdb = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
CREATED = {"orders": [], "bookings": [], "negotiations": [], "subscriptions": [], "categories": [], "products": [], "courts": [], "plans": []}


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
    for pid in CREATED["products"]:
        mdb.products.delete_one({"_id": ObjectId(pid)})
    for coll in ("orders", "bookings", "negotiations", "categories", "courts", "plans"):
        for i in CREATED[coll]:
            getattr(mdb, coll).delete_one({"_id": ObjectId(i)})
    # subscriptions kept if a Stripe session still needs UI payment (state file); deleted later
    st = {"subscriptions": CREATED["subscriptions"], "negotiations_kept": []}
    prev = json.load(open(STATE_FILE)) if os.path.exists(STATE_FILE) else {}
    with open(STATE_FILE, "w") as f:
        json.dump({**prev, **st}, f)


def future_day(offset=9):
    d = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=offset)
    while d.weekday() == 4:
        d += timedelta(days=1)
    return d.isoformat()


def notes(h):
    return requests.get(f"{API}/notifications", headers=h).json()


def note_texts(h):
    n = notes(h)
    n = n.get("items", n) if isinstance(n, dict) else n
    return " | ".join(f"{x.get('title')} {x.get('body', x.get('message', ''))}" for x in n[:15])


# ---------- Store sections & categories ----------
class TestStoreSections:
    def test_home_and_categories(self):
        h = requests.get(f"{API}/store/home").json()
        assert set(h) >= {"categories", "partners", "brand", "latest"}
        cats = requests.get(f"{API}/store/categories").json()
        names = [c["name"] for c in cats]
        assert len(cats) >= 8 and "أطقم وملابس" in names and "إكسسوارات ألعاب إلكترونية" in names
        assert all("_id" not in c for c in cats)

    def test_admin_categories_crud_hide_reorder(self, H):
        assert requests.get(f"{API}/admin/categories", headers=H["player"]).status_code == 403
        assert requests.get(f"{API}/admin/categories", headers=H["partner"]).status_code == 403
        before = requests.get(f"{API}/admin/categories", headers=H["owner"]).json()
        assert "products_count" in before[0]
        r = requests.post(f"{API}/admin/categories", headers=H["owner"], json={"name": "TEST_تصنيف", "icon": "tag-outline"})
        assert r.status_code == 200, r.text
        c = r.json(); CREATED["categories"].append(c["id"])
        assert c["key"].startswith("c") and c["order"] > before[-1]["order"] - 1
        r = requests.put(f"{API}/admin/categories/{c['id']}", headers=H["owner"], json={"name": "TEST_مخفي", "hidden": True})
        assert r.status_code == 200 and r.json()["hidden"] is True
        assert "TEST_مخفي" not in [x["name"] for x in requests.get(f"{API}/store/categories").json()]
        ids = [x["id"] for x in before]
        r = requests.post(f"{API}/admin/categories/reorder", headers=H["owner"], json={"ids": [ids[1], ids[0]] + ids[2:] + [c["id"]]})
        assert r.status_code == 200
        now = [x["id"] for x in requests.get(f"{API}/admin/categories", headers=H["owner"]).json()]
        assert now[0] == ids[1]
        requests.post(f"{API}/admin/categories/reorder", headers=H["owner"], json={"ids": ids + [c["id"]]})  # restore
        assert requests.put(f"{API}/admin/categories/{ObjectId()}", headers=H["owner"], json={"name": "xx"}).status_code == 404


# ---------- Products with sports + storefronts ----------
@pytest.fixture(scope="module")
def product(H):
    body = {"name": "TEST_قميص شريك", "price": 100, "category": "kits", "sports": ["football", "padel"], "stock": 20, "images": [IMG], "sizes": []}
    cats = requests.get(f"{API}/store/categories").json()
    body["category"] = cats[0]["key"]
    r = requests.post(f"{API}/manage/products", headers=H["partner"], json=body)
    assert r.status_code == 200, r.text
    p = r.json(); CREATED["products"].append(p["id"])
    return p


class TestProducts:
    def test_validation(self, H, product):
        b = {"name": "TEST_x", "price": 10, "category": "nope", "images": [IMG]}
        assert requests.post(f"{API}/manage/products", headers=H["partner"], json=b).status_code == 400
        b["category"] = product["category"]; b["sports"] = ["notasport"]
        assert requests.post(f"{API}/manage/products", headers=H["partner"], json=b).status_code == 400

    def test_filters(self, H, product):
        pid = product["id"]
        partner_id = product["partner_id"]
        assert pid in [p["id"] for p in requests.get(f"{API}/products", params={"sport": "padel"}).json()]
        assert pid not in [p["id"] for p in requests.get(f"{API}/products", params={"sport": "chess"}).json()]
        assert pid in [p["id"] for p in requests.get(f"{API}/products", params={"partner": partner_id}).json()]
        assert pid in [p["id"] for p in requests.get(f"{API}/products", params={"category": product["category"]}).json()]
        assert pid in [p["id"] for p in requests.get(f"{API}/products", params={"source": "partner"}).json()]
        assert pid not in [p["id"] for p in requests.get(f"{API}/products", params={"source": "brand"}).json()]

    def test_edit_sports(self, H, product):
        b = {k: product[k] for k in ("name", "price", "category", "stock", "images", "sizes")}
        b["sports"] = ["football"]
        r = requests.put(f"{API}/manage/products/{product['id']}", headers=H["partner"], json=b)
        assert r.status_code == 200 and r.json()["sports"] == ["football"]

    def test_storefront(self, H, product):
        sp = requests.get(f"{API}/store/partners").json()
        me = [p for p in sp if p["id"] == product["partner_id"]]
        assert me and me[0]["products_count"] >= 1 and "discount_percent" in me[0]
        orig = requests.get(f"{API}/store/partners/{product['partner_id']}").json()
        r = requests.put(f"{API}/partners/me/storefront", headers=H["partner"], json={"logo": IMG, "cover": IMG, "description": "TEST_وصف"})
        assert r.status_code == 200
        got = requests.get(f"{API}/store/partners/{product['partner_id']}").json()
        assert got["description"] == "TEST_وصف" and got["logo"] == IMG
        requests.put(f"{API}/partners/me/storefront", headers=H["partner"],
                     json={"logo": orig.get("logo") or "", "cover": orig.get("cover") or "", "description": orig.get("description") or ""})
        assert requests.put(f"{API}/partners/me/storefront", headers=H["player"], json={}).status_code == 403
        assert requests.get(f"{API}/store/partners/{ObjectId()}").status_code == 404


# ---------- Order verification ----------
def cod_order(H, product, qty):
    r = requests.post(f"{API}/orders", headers=H["player"], json={"items": [{"product_id": product["id"], "qty": qty}],
                      "shipping": {"name": "TEST_buyer", "phone": "0500000000", "region": "منطقة الرياض", "city": "الرياض", "address": "TEST street 1"}, "payment_method": "cod"})
    assert r.status_code == 200, r.text
    o = r.json()["order"]; CREATED["orders"].append(o["id"])
    return o


def get_mine(H, oid_):
    return [o for o in requests.get(f"{API}/orders/mine", headers=H["player"]).json() if o["id"] == oid_][0]


class TestOrderVerification:
    def test_match_flow(self, H, product):
        stock0 = requests.get(f"{API}/products/{product['id']}").json()["stock"]
        o = cod_order(H, product, 2)
        assert requests.get(f"{API}/products/{product['id']}").json()["stock"] == stock0 - 2
        oid_ = o["id"]
        # partner cannot use admin endpoints
        assert requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["partner"], json={"lines": [{"index": 0, "received_qty": 2}]}).status_code == 403
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["partner"], json={"status": "shipped"}).status_code == 403
        assert requests.patch(f"{API}/manage/orders/{oid_}", headers=H["partner"], json={"status": "shipped"}).status_code in (404, 405)
        # cannot ship before verify
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "shipped"}).status_code == 400
        # verify before sent → 400
        assert requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 2}]}).status_code == 400
        assert requests.post(f"{API}/manage/orders/{oid_}/sent", headers=H["partner"]).status_code == 200
        assert get_mine(H, oid_)["status"] == "sent"
        r = requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 2}]})
        assert r.status_code == 200 and r.json()["status"] == "verified"
        assert "الكمية مطابقة" in note_texts(H["partner"])
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "delivered"}).status_code == 400
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "shipped"}).status_code == 200
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "delivered"}).status_code == 200
        m = get_mine(H, oid_)
        assert m["status"] == "delivered"
        assert [t["status"] for t in m["timeline"]] == ["new", "sent", "verified", "shipped", "delivered"]
        assert "تم التحقق من طلبك" in note_texts(H["player"])

    def test_shortage_resend_reverify(self, H, product):
        o = cod_order(H, product, 3); oid_ = o["id"]
        requests.post(f"{API}/manage/orders/{oid_}/sent", headers=H["partner"])
        r = requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 1}]})
        assert r.status_code == 200 and r.json()["status"] == "shortage"
        assert "ينقص 2" in note_texts(H["partner"])
        po = [x for x in requests.get(f"{API}/manage/orders", headers=H["partner"]).json() if x["id"] == oid_][0]
        assert po["items"][0]["received_qty"] == 1 and po["items"][0]["shortage_qty"] == 2
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "shipped"}).status_code == 400
        assert requests.post(f"{API}/manage/orders/{oid_}/sent", headers=H["partner"]).status_code == 200
        assert get_mine(H, oid_)["status"] == "sent"
        r = requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 3}]})
        assert r.json()["status"] == "verified"

    def test_shortage_proceed_available(self, H, product):
        o = cod_order(H, product, 4); oid_ = o["id"]
        total0 = o["total"]
        requests.post(f"{API}/manage/orders/{oid_}/sent", headers=H["partner"])
        requests.post(f"{API}/admin/orders/{oid_}/verify", headers=H["owner"], json={"lines": [{"index": 0, "received_qty": 3}]})
        assert requests.post(f"{API}/admin/orders/{oid_}/proceed", headers=H["partner"], json={"index": 0}).status_code == 403
        r = requests.post(f"{API}/admin/orders/{oid_}/proceed", headers=H["owner"], json={"index": 0})
        assert r.status_code == 200 and r.json()["status"] == "verified"
        m = get_mine(H, oid_)
        assert abs(m["total"] - (total0 - total0 / 4)) < 0.01
        assert m["items"][0]["refund_amount"] > 0
        assert requests.post(f"{API}/admin/orders/{oid_}/proceed", headers=H["owner"], json={"index": 0}).status_code == 400
        assert requests.post(f"{API}/admin/orders/{oid_}/status", headers=H["owner"], json={"status": "shipped"}).status_code == 200

    def test_stripe_order_still_works(self, H, product):
        stock0 = requests.get(f"{API}/products/{product['id']}").json()["stock"]
        r = requests.post(f"{API}/orders", headers=H["player"], json={"items": [{"product_id": product["id"], "qty": 1}],
                          "shipping": {"name": "TEST_buyer", "phone": "0500000000", "region": "منطقة الرياض", "city": "الرياض", "address": "TEST street 1"},
                          "payment_method": "stripe", "return_url": BASE_URL})
        assert r.status_code == 200, r.text
        d = r.json(); CREATED["orders"].append(d["order"]["id"])
        assert d["checkout_url"].startswith("https://checkout.stripe.com")
        assert requests.get(f"{API}/products/{product['id']}").json()["stock"] == stock0  # stock taken only on payment
        st = requests.get(f"{API}/payments/status/{d['session_id']}", headers=H["player"]).json()
        assert st["payment_status"] != "paid" and st["order_status"] == "pending_payment"
        # unpaid card order cannot be marked sent
        assert requests.post(f"{API}/manage/orders/{d['order']['id']}/sent", headers=H["partner"]).status_code == 400


# ---------- Venues & bookings ----------
@pytest.fixture(scope="module")
def venue():
    vs = requests.get(f"{API}/venues").json()
    v = [x for x in vs if "النخبة" in x["name"]][0]
    return requests.get(f"{API}/venues/{v['id']}").json()


def court(v, sport, gender):
    return [c for c in v["courts"] if c["sport"] == sport and c["gender"] == gender][0]


def book(h, cid, day, start, pm="venue"):
    r = requests.post(f"{API}/bookings", headers=h, json={"court_id": cid, "date": day, "start": start, "payment_method": pm, "return_url": BASE_URL})
    if r.status_code == 200:
        CREATED["bookings"].append(r.json()["booking"]["id"])
    return r


class TestVenues:
    def test_list_filters_detail(self, venue):
        assert venue["id"] in [v["id"] for v in requests.get(f"{API}/venues", params={"sport": "padel"}).json()]
        assert venue["id"] not in [v["id"] for v in requests.get(f"{API}/venues", params={"sport": "chess"}).json()]
        assert venue["id"] in [v["id"] for v in requests.get(f"{API}/venues", params={"city": venue["city"]}).json()]
        assert requests.get(f"{API}/venues", params={"region": "غير موجودة"}).json() == []
        assert len(venue["courts"]) >= 4 and len(venue["plans"]) >= 2 and venue["min_price"] == 200
        assert requests.get(f"{API}/venues/{ObjectId()}").status_code == 404

    def test_slots_and_venue_booking(self, H, venue):
        c = court(venue, "padel", "men"); day = future_day(9)
        slots = requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day}).json()
        assert slots[0]["start"] == "16:00" and slots[-1]["end"] == "00:00" and len(slots) == 8
        assert requests.get(f"{API}/courts/{c['id']}/slots", params={"date": "bad"}).status_code == 400
        r = book(H["player"], c["id"], day, "21:00")
        assert r.status_code == 200, r.text
        b = r.json()["booking"]
        assert b["status"] == "confirmed" and b["commission_percent"] == 0
        assert "21:00" not in [s["start"] for s in requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day}).json()]
        assert b["id"] in [x["id"] for x in requests.get(f"{API}/bookings/mine", headers=H["player"]).json()]
        assert book(H["player"], c["id"], day, "21:00").status_code == 409
        # user cancel unpaid → slot freed
        assert requests.post(f"{API}/bookings/{b['id']}/cancel", headers=H["player"]).status_code == 200
        assert "21:00" in [s["start"] for s in requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day}).json()]
        assert book(H["player"], c["id"], day, "15:00").status_code == 400  # outside hours

    def test_concurrency_one_wins(self, H, venue):
        c = court(venue, "football", "men"); day = future_day(10)
        codes = []
        def go():
            codes.append(book(H["player"], c["id"], day, "19:00").status_code)
        ts = [threading.Thread(target=go) for _ in range(6)]
        [t.start() for t in ts]; [t.join() for t in ts]
        assert sorted(codes).count(200) == 1 and codes.count(409) == 5, codes

    def test_gender_enforced(self, H, venue):
        day = future_day(9)
        r = book(H["player2"], court(venue, "football", "men")["id"], day, "18:00")
        assert r.status_code == 400 and "للرجال" in r.json()["detail"]
        assert book(H["player"], court(venue, "padel", "women")["id"], day, "18:00").status_code == 400
        r = book(H["player2"], court(venue, "padel", "women")["id"], day, "18:00")
        assert r.status_code == 200, r.text

    def test_venue_cancel_notifies(self, H, venue):
        c = court(venue, "padel", "men"); day = future_day(11)
        b = book(H["player"], c["id"], day, "22:00").json()["booking"]
        vb = requests.get(f"{API}/manage/venue/bookings", headers=H["venue"]).json()
        assert b["id"] in [x["id"] for x in vb]
        r = requests.post(f"{API}/manage/venue/bookings/{b['id']}/cancel", headers=H["venue"], json={"reason": "TEST_صيانة"})
        assert r.status_code == 200
        assert "TEST_صيانة" in note_texts(H["player"])
        assert requests.post(f"{API}/manage/venue/bookings/{b['id']}/cancel", headers=H["venue"], json={}).status_code == 400
        assert requests.post(f"{API}/manage/venue/bookings/{b['id']}/cancel", headers=H["partner"], json={}).status_code == 403

    def test_stripe_booking_and_contract_commission(self, H, venue):
        c = court(venue, "padel", "men"); day = future_day(12)
        r = book(H["player"], c["id"], day, "17:00", "stripe")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["booking"]["status"] == "pending_payment"
        assert "17:00" not in [s["start"] for s in requests.get(f"{API}/courts/{c['id']}/slots", params={"date": day}).json()]  # held
        with open(STATE_FILE, "w") as f:
            json.dump({"booking_session": d["session_id"], "booking_url": d["checkout_url"], "booking_id": d["booking"]["id"]}, f)
        pid = venue["partner_id"]
        r = requests.put(f"{API}/admin/partners/{pid}/contract", headers=H["owner"], json={"commission_percent": 7, "discount_percent": 0, "monthly_fee": 0, "start_date": "2026-12-03"})
        assert r.status_code == 200, r.text
        try:
            b = book(H["player"], c["id"], day, "18:00").json()["booking"]
            assert b["commission_percent"] == 7 and b["commission"] == 14
        finally:
            requests.put(f"{API}/admin/partners/{pid}/contract", headers=H["owner"], json={"commission_percent": 0, "discount_percent": 0, "monthly_fee": 0, "start_date": "2026-12-03", "notes": "عقد ملعب تجريبي — بدون رسوم حالياً"})
        assert requests.put(f"{API}/admin/partners/{pid}/contract", headers=H["partner"], json={"commission_percent": 0, "start_date": "2026-12-03"}).status_code == 403


# ---------- Venue management ----------
class TestVenueManage:
    def test_access(self, H):
        assert requests.get(f"{API}/manage/venue", headers=H["partner"]).status_code == 403
        assert requests.get(f"{API}/manage/venue", headers=H["player"]).status_code == 403
        d = requests.get(f"{API}/manage/venue", headers=H["venue"]).json()
        assert d["venue"] and len(d["venue"]["courts"]) >= 4
        for p in ("subscriptions", "negotiations", "bookings"):
            assert requests.get(f"{API}/manage/venue/{p}", headers=H["venue"]).status_code == 200

    def test_courts_and_plans_crud(self, H):
        v = requests.get(f"{API}/manage/venue", headers=H["venue"]).json()["venue"]
        keys = ["name", "description", "cover", "photos", "sports", "region", "city", "district", "amenities", "hours", "blocked_dates", "active",
                "address", "phone", "lat", "lng", "location", "maps_url"]
        body = {k: v[k] for k in keys if k in v}
        orig_sports = list(body["sports"])
        cb = {"name": "TEST_كورت", "sport": "football", "gender": "open", "price_per_hour": 99, "size_label": "خماسي", "capacity": 10}
        r = requests.post(f"{API}/manage/venue/courts", headers=H["venue"], json=cb)
        assert r.status_code == 400 and "فصل" in r.json()["detail"]
        r = requests.put(f"{API}/manage/venue", headers=H["venue"], json={**body, "sports": orig_sports + ["hiking"]})
        assert r.status_code == 200, r.text
        try:
            r = requests.post(f"{API}/manage/venue/courts", headers=H["venue"], json={**cb, "sport": "hiking"})
            assert r.status_code == 200, r.text
            cid = r.json()["id"]; CREATED["courts"].append(cid)
            r = requests.put(f"{API}/manage/venue/courts/{cid}", headers=H["venue"], json={**cb, "sport": "hiking", "price_per_hour": 120, "active": False})
            assert r.status_code == 200 and r.json()["price_per_hour"] == 120
            pub = requests.get(f"{API}/venues/{v['id']}").json()
            assert cid not in [c["id"] for c in pub["courts"]]  # inactive hidden
            assert requests.delete(f"{API}/manage/venue/courts/{cid}", headers=H["venue"]).status_code == 200
        finally:
            requests.put(f"{API}/manage/venue", headers=H["venue"], json={**body, "sports": orig_sports})
        assert requests.get(f"{API}/manage/venue", headers=H["venue"]).json()["venue"]["sports"] == orig_sports
        pb = {"title": "TEST_باقة", "duration_value": 1, "duration_unit": "months", "price": 300, "max_people": 2}
        r = requests.post(f"{API}/manage/venue/plans", headers=H["venue"], json=pb)
        assert r.status_code == 200
        pid = r.json()["id"]; CREATED["plans"].append(pid)
        assert requests.put(f"{API}/manage/venue/plans/{pid}", headers=H["venue"], json={**pb, "price": 350}).json()["price"] == 350
        assert requests.delete(f"{API}/manage/venue/plans/{pid}", headers=H["venue"]).status_code == 200
        assert requests.get(f"{API}/plans/{pid}").status_code == 404


# ---------- Negotiations & subscriptions ----------
class TestNegotiations:
    def test_full_negotiation_to_pay(self, H, venue):
        plan = venue["plans"][-1]
        r = requests.post(f"{API}/negotiations", headers=H["player"], json={"plan_id": plan["id"], "price": max(1, plan["price"] * 0.6),
                          "people": 1, "duration_value": plan["duration_value"], "duration_unit": plan["duration_unit"], "notes": "TEST_عرض"})
        assert r.status_code == 200, r.text
        n = r.json()  # kept until UI Stripe payment verified; cleaned manually
        assert n["status"] == "open" and n["awaiting"] == "venue"
        assert requests.post(f"{API}/negotiations", headers=H["player"], json={"plan_id": plan["id"], "price": 10, "duration_value": 1, "duration_unit": "months"}).status_code == 400
        assert requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["player"], json={"action": "accept"}).status_code == 400
        assert requests.get(f"{API}/negotiations/{n['id']}", headers=H["player2"]).status_code == 404
        cp = round(plan["price"] * 0.8, 2)
        r = requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["venue"], json={"action": "counter", "terms": {"price": cp, "people": 1,
                          "duration_value": plan["duration_value"], "duration_unit": plan["duration_unit"]}})
        assert r.status_code == 200 and r.json()["awaiting"] == "user" and r.json()["my_role"] == "venue"
        assert requests.post(f"{API}/negotiations/{n['id']}/pay", headers=H["player"], json={}).status_code == 400  # not agreed yet
        r = requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["player"], json={"action": "accept"})
        assert r.status_code == 200 and r.json()["status"] == "agreed"
        r = requests.post(f"{API}/negotiations/{n['id']}/pay", headers=H["player"], json={"return_url": BASE_URL})
        assert r.status_code == 200, r.text
        d = r.json(); CREATED["subscriptions"].append(d["subscription"]["id"])
        assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["subscription"]["price"] == cp
        st = json.load(open(STATE_FILE)) if os.path.exists(STATE_FILE) else {}
        st.update({"neg_id": n["id"], "neg_session": d["session_id"], "neg_url": d["checkout_url"], "neg_sub": d["subscription"]["id"]})
        json.dump(st, open(STATE_FILE, "w"))
        assert n["id"] in [x["id"] for x in requests.get(f"{API}/manage/venue/negotiations", headers=H["venue"]).json()]
        assert requests.get(f"{API}/admin/venues-activity", headers=H["owner"]).status_code == 200
        assert requests.get(f"{API}/admin/venues-activity", headers=H["venue"]).status_code == 403

    def test_reject_and_withdraw(self, H, venue):
        plan = venue["plans"][0]
        mk = lambda: requests.post(f"{API}/negotiations", headers=H["player2"], json={"plan_id": plan["id"], "price": 50, "duration_value": 1, "duration_unit": "months"}).json()
        n = mk(); CREATED["negotiations"].append(n["id"])
        assert requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["venue"], json={"action": "reject"}).json()["status"] == "rejected"
        n = mk(); CREATED["negotiations"].append(n["id"])
        assert requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["venue"], json={"action": "withdraw"}).status_code == 400
        assert requests.post(f"{API}/negotiations/{n['id']}/respond", headers=H["player2"], json={"action": "withdraw"}).json()["status"] == "withdrawn"

    def test_direct_subscription(self, H, venue):
        plan = venue["plans"][0]
        r = requests.post(f"{API}/subscriptions", headers=H["player2"], json={"plan_id": plan["id"], "people": 1, "return_url": BASE_URL})
        assert r.status_code == 200, r.text
        d = r.json(); CREATED["subscriptions"].append(d["subscription"]["id"])
        assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["subscription"]["price"] == plan["price"]
        assert d["subscription"]["id"] not in [s["id"] for s in requests.get(f"{API}/subscriptions/mine", headers=H["player2"]).json()]  # pending hidden
