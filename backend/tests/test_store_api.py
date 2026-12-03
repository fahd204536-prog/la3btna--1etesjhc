# Leabatna Phase 2 store tests: games, meta, partner apply/decide, upload, products, orders (cod/stripe), status updates
import io
import os
import uuid

import pytest
import requests

import pytest

pytestmark = pytest.mark.skip(reason="Phase 2 store schema (6 categories, partner-set statuses) superseded; covered by test_phase3_api.py")


def _backend_url():
    url = os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    if not url:
        for line in open("/app/mobile/.env"):
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                url = line.split("=", 1)[1].strip()
    return url.rstrip("/")


BASE = _backend_url() + "/api"
OWNER = {"email": "owner@leabatna.com", "password": "Owner123"}
PARTNER = {"email": "partner@leabatna.com", "password": "Partner123"}
PLAYER = {"email": "player@leabatna.com", "password": "Player123"}
SHIP = {"name": "TEST_Buyer", "phone": "0551234567", "region": "الرياض", "city": "الرياض", "address": "TEST حي النخيل شارع 1"}
JPG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300") + b"\x08" * 64 + bytes.fromhex("ffd9")


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


def login(c):
    r = requests.post(f"{BASE}/auth/login", json=c)
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def tokens():
    return {"owner": login(OWNER), "partner": login(PARTNER), "player": login(PLAYER)}


@pytest.fixture(scope="module")
def created():
    d = {"products": []}  # (token, id)
    yield d
    for tok, pid in d["products"]:
        requests.delete(f"{BASE}/manage/products/{pid}", headers=H(tok))


# --- games & meta
def test_games_include_hiking_running():
    g = requests.get(f"{BASE}/games").json()
    keys = [x["key"] for x in g]
    assert len(g) == 8, keys
    assert "hiking" in keys and "running" in keys
    assert all(x.get("image") for x in g)


def test_store_meta():
    m = requests.get(f"{BASE}/store/meta").json()
    assert len(m["categories"]) == 6 and "مستثمر" in m["business_types"] and m["brand_name"] == "براند لعبتنا"


# --- partner flow
def _apply(tok, company="TEST_شركة"):
    return requests.post(f"{BASE}/partners/apply", headers=H(tok), json={
        "company_name": company, "contact_name": "TEST Contact", "phone": "0551112222", "email": "t@example.com",
        "city": "جدة", "business_type": "متجر رياضي", "offering": "أطقم رياضية", "proposed_discount": 12})


def _register():
    email = f"test_{uuid.uuid4().hex[:8]}@example.com"
    r = requests.post(f"{BASE}/auth/register", json={"name": "TEST_Partner", "email": email, "password": "Test1234"})
    assert r.status_code == 200
    return r.json()["token"]


def test_partner_apply_approve_flow(tokens, created):
    tok = _register()
    r = _apply(tok)
    assert r.status_code == 200, r.text
    pid = r.json()["id"]
    assert r.json()["status"] == "pending"
    assert _apply(tok).status_code == 400  # duplicate
    me = requests.get(f"{BASE}/partners/me", headers=H(tok)).json()
    assert me["id"] == pid and me["status"] == "pending"
    # non-owner forbidden
    assert requests.get(f"{BASE}/admin/partners", headers=H(tok)).status_code == 403
    assert requests.post(f"{BASE}/admin/partners/{pid}/decide", headers=H(tokens["player"]), json={"approve": True}).status_code == 403
    pend = requests.get(f"{BASE}/admin/partners?status=pending", headers=H(tokens["owner"])).json()
    assert any(p["id"] == pid for p in pend)
    # approve without contract -> 400
    assert requests.post(f"{BASE}/admin/partners/{pid}/decide", headers=H(tokens["owner"]), json={"approve": True}).status_code == 400
    r = requests.post(f"{BASE}/admin/partners/{pid}/decide", headers=H(tokens["owner"]),
                      json={"approve": True, "contract": {"commission_percent": 12, "discount_percent": 10, "start_date": "2026-12-01"}})
    assert r.status_code == 200
    assert requests.post(f"{BASE}/admin/partners/{pid}/decide", headers=H(tokens["owner"]), json={"approve": False}).status_code == 400
    assert requests.get(f"{BASE}/auth/me", headers=H(tok)).json()["role"] == "partner"
    n = requests.get(f"{BASE}/notifications", headers=H(tok)).json()
    assert any(x["title"] == "تم قبول شراكتك" for x in n)
    # partner creates own product -> source partner
    up = requests.post(f"{BASE}/upload", headers=H(tok), files={"file": ("a.jpg", io.BytesIO(JPG), "image/jpeg")})
    assert up.status_code == 200, up.text
    r = requests.post(f"{BASE}/manage/products", headers=H(tok), json={"name": "TEST_طقم", "price": 200, "discount_percent": 10,
                      "category": "kits", "sizes": [], "stock": 3, "images": [up.json()["path"]]})
    assert r.status_code == 200, r.text
    created["products"].append((tok, r.json()["id"]))
    assert r.json()["source"] == "partner" and r.json()["partner_name"] == "TEST_شركة" and r.json()["final_price"] == 180


def test_partner_reject_flow(tokens):
    tok = _register()
    pid = _apply(tok).json()["id"]
    r = requests.post(f"{BASE}/admin/partners/{pid}/decide", headers=H(tokens["owner"]), json={"approve": False, "notes": "TEST"})
    assert r.status_code == 200
    assert requests.get(f"{BASE}/partners/me", headers=H(tok)).json()["status"] == "rejected"
    assert requests.get(f"{BASE}/auth/me", headers=H(tok)).json()["role"] == "user"
    assert any(x["title"] == "تم رفض طلب الشراكة" for x in requests.get(f"{BASE}/notifications", headers=H(tok)).json())
    assert _apply(tok).status_code == 200  # can re-apply after rejection


# --- upload
def test_upload_and_get_file(tokens):
    assert requests.post(f"{BASE}/upload", headers=H(tokens["player"]), files={"file": ("a.jpg", JPG, "image/jpeg")}).status_code == 403
    r = requests.post(f"{BASE}/upload", headers=H(tokens["owner"]), files={"file": ("a.jpg", JPG, "image/jpeg")})
    assert r.status_code == 200, r.text
    g = requests.get(f"{BASE}/files/{r.json()['path']}")
    assert g.status_code == 200 and g.content == JPG and g.headers["content-type"].startswith("image/jpeg")
    assert requests.post(f"{BASE}/upload", headers=H(tokens["owner"]), files={"file": ("a.txt", b"hi", "text/plain")}).status_code == 400


# --- products CRUD + orders
@pytest.fixture(scope="module")
def brand_product(tokens, created):
    path = requests.post(f"{BASE}/upload", headers=H(tokens["owner"]), files={"file": ("a.jpg", JPG, "image/jpeg")}).json()["path"]
    body = {"name": "TEST_براند قميص", "price": 100, "discount_percent": 20, "category": "kits", "sizes": ["M", "L"], "stock": 10, "images": [path]}
    r = requests.post(f"{BASE}/manage/products", headers=H(tokens["owner"]), json=body)
    assert r.status_code == 200, r.text
    created["products"].append((tokens["owner"], r.json()["id"]))
    return r.json()


@pytest.fixture(scope="module")
def partner_product(tokens, created):
    path = requests.post(f"{BASE}/upload", headers=H(tokens["partner"]), files={"file": ("a.jpg", JPG, "image/jpeg")}).json()["path"]
    r = requests.post(f"{BASE}/manage/products", headers=H(tokens["partner"]), json={
        "name": "TEST_شريك جزمة", "price": 300, "discount_percent": 0, "category": "shoes", "sizes": [], "stock": 5, "images": [path]})
    assert r.status_code == 200, r.text
    created["products"].append((tokens["partner"], r.json()["id"]))
    return r.json()


def test_product_crud_and_filters(tokens, brand_product, partner_product):
    assert brand_product["source"] == "brand" and brand_product["final_price"] == 80
    assert partner_product["source"] == "partner"
    assert requests.post(f"{BASE}/manage/products", headers=H(tokens["player"]), json={}).status_code in (403, 422)
    assert requests.get(f"{BASE}/manage/products", headers=H(tokens["player"])).status_code == 403
    ids_brand = [p["id"] for p in requests.get(f"{BASE}/products?source=brand").json()]
    ids_partner = [p["id"] for p in requests.get(f"{BASE}/products?source=partner").json()]
    assert brand_product["id"] in ids_brand and brand_product["id"] not in ids_partner
    assert partner_product["id"] in ids_partner
    shoes = [p["id"] for p in requests.get(f"{BASE}/products?category=shoes").json()]
    assert partner_product["id"] in shoes and brand_product["id"] not in shoes
    # partner can't edit brand product
    upd = {k: brand_product[k] for k in ("name", "price", "discount_percent", "category", "sizes", "stock", "images")}
    assert requests.put(f"{BASE}/manage/products/{brand_product['id']}", headers=H(tokens["partner"]), json=upd).status_code == 404
    upd["price"] = 120
    r = requests.put(f"{BASE}/manage/products/{brand_product['id']}", headers=H(tokens["owner"]), json=upd)
    assert r.status_code == 200 and r.json()["final_price"] == 96
    assert requests.get(f"{BASE}/products/{brand_product['id']}").json()["price"] == 120


def test_order_cod_and_status(tokens, brand_product, partner_product):
    items = [{"product_id": brand_product["id"], "qty": 1}]
    assert requests.post(f"{BASE}/orders", headers=H(tokens["player"]), json={"items": items, "shipping": SHIP, "payment_method": "cod"}).status_code == 400
    items = [{"product_id": brand_product["id"], "size": "M", "qty": 1}, {"product_id": partner_product["id"], "qty": 2}]
    r = requests.post(f"{BASE}/orders", headers=H(tokens["player"]), json={"items": items, "shipping": SHIP, "payment_method": "cod"})
    assert r.status_code == 200, r.text
    o = r.json()["order"]
    assert o["status"] == "pending" and r.json()["checkout_url"] is None
    assert o["total"] == 96 + 600 and o["commission_total"] == 60  # partner 10% of 600
    assert requests.get(f"{BASE}/products/{partner_product['id']}").json()["stock"] == 3
    assert any(x["id"] == o["id"] for x in requests.get(f"{BASE}/orders/mine", headers=H(tokens["player"])).json())
    po = [x for x in requests.get(f"{BASE}/manage/orders", headers=H(tokens["partner"])).json() if x["id"] == o["id"]]
    assert po and po[0]["total"] == 600 and len(po[0]["items"]) == 1
    assert any(x["id"] == o["id"] for x in requests.get(f"{BASE}/manage/orders", headers=H(tokens["owner"])).json())
    assert requests.get(f"{BASE}/manage/orders", headers=H(tokens["player"])).status_code == 403
    assert requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tokens["partner"]), json={"status": "bogus"}).status_code == 400
    assert requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tokens["player"]), json={"status": "shipped"}).status_code == 404  # non-partner -> 404 (fix iteration 2)
    r = requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tokens["partner"]), json={"status": "shipped"})
    assert r.status_code == 200
    mine = [x for x in requests.get(f"{BASE}/orders/mine", headers=H(tokens["player"])).json() if x["id"] == o["id"]][0]
    assert mine["status"] == "processing"  # mixed lines: partner shipped, brand pending


def test_order_stripe(tokens, partner_product):
    before = requests.get(f"{BASE}/products/{partner_product['id']}").json()["stock"]
    r = requests.post(f"{BASE}/orders", headers=H(tokens["player"]), json={
        "items": [{"product_id": partner_product["id"], "qty": 1}], "shipping": SHIP, "payment_method": "stripe",
        "return_url": "https://example.com/payment-result"})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["checkout_url"].startswith("https://checkout.stripe.com") and d["session_id"]
    assert d["order"]["status"] == "pending_payment"
    assert requests.get(f"{BASE}/products/{partner_product['id']}").json()["stock"] == before
    s = requests.get(f"{BASE}/payments/status/{d['session_id']}", headers=H(tokens["player"]))
    assert s.status_code == 200 and s.json()["payment_status"] != "paid"
    assert requests.patch(f"{BASE}/manage/orders/{d['order']['id']}", headers=H(tokens["owner"]), json={"status": "shipped"}).status_code == 400
    assert requests.get(f"{BASE}/payments/status/cs_test_nonexistent", headers=H(tokens["player"])).status_code == 404


def test_stock_limit(tokens, partner_product):
    r = requests.post(f"{BASE}/orders", headers=H(tokens["player"]), json={
        "items": [{"product_id": partner_product["id"], "qty": 20}], "shipping": SHIP, "payment_method": "cod"})
    assert r.status_code == 400
