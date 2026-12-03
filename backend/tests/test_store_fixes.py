# Iteration 2 regression: payment-status auth, stock reservation/cancel, per-partner line status, inactive product visibility, validation
import uuid

import pytest

pytestmark = pytest.mark.skip(reason="Phase 2 partner-status semantics superseded by owner-verified order flow; see test_phase3_api.py")

import pytest
import requests

from test_store_api import BASE, H, JPG, OWNER, PARTNER, PLAYER, SHIP, login


@pytest.fixture(scope="module")
def tk():
    return {"owner": login(OWNER), "partner": login(PARTNER), "player": login(PLAYER)}


@pytest.fixture(scope="module")
def prods(tk):
    made = []

    def mk(who, **kw):
        path = requests.post(f"{BASE}/upload", headers=H(tk[who]), files={"file": ("a.jpg", JPG, "image/jpeg")}).json()["path"]
        body = {"name": f"TEST_fix_{uuid.uuid4().hex[:5]}", "price": 50, "discount_percent": 0, "category": "kits", "sizes": [], "stock": 3,
                "images": [path], **kw}
        r = requests.post(f"{BASE}/manage/products", headers=H(tk[who]), json=body)
        assert r.status_code == 200, r.text
        made.append((tk[who], r.json()["id"]))
        return r.json()

    yield mk
    for tok, pid in made:
        requests.delete(f"{BASE}/manage/products/{pid}", headers=H(tok))


def stock(pid):
    return requests.get(f"{BASE}/products/{pid}").json()["stock"]


def cod(tok, items):
    return requests.post(f"{BASE}/orders", headers=H(tok), json={"items": items, "shipping": SHIP, "payment_method": "cod"})


# payments/status auth
def test_payment_status_requires_auth_and_ownership(tk, prods):
    p = prods("partner")
    r = requests.post(f"{BASE}/orders", headers=H(tk["player"]), json={"items": [{"product_id": p["id"], "qty": 1}], "shipping": SHIP,
                      "payment_method": "stripe", "return_url": "https://example.com/payment-result"})
    assert r.status_code == 200, r.text
    sid = r.json()["session_id"]
    assert requests.get(f"{BASE}/payments/status/{sid}").status_code == 401
    assert requests.get(f"{BASE}/payments/status/{sid}", headers=H(tk["partner"])).status_code == 404
    own = requests.get(f"{BASE}/payments/status/{sid}", headers=H(tk["owner"]))
    assert own.status_code == 200 and own.json()["order_status"] == "pending_payment"
    me = requests.get(f"{BASE}/payments/status/{sid}", headers=H(tk["player"])).json()
    assert me["payment_status"] != "paid" and me["order_id"] == r.json()["order"]["id"]
    assert stock(p["id"]) == 3  # stripe doesn't reserve before payment


# COD reservation + short stock
def test_cod_reserves_and_short_400(tk, prods):
    p = prods("partner", stock=2)
    assert cod(tk["player"], [{"product_id": p["id"], "qty": 3}]).status_code == 400
    r = cod(tk["player"], [{"product_id": p["id"], "qty": 2}])
    assert r.status_code == 200 and r.json()["order"]["stock_reserved"] is True
    assert stock(p["id"]) == 0
    assert cod(tk["player"], [{"product_id": p["id"], "qty": 1}]).status_code == 400


# cancel returns stock, can't reopen
def test_cancel_returns_stock_and_no_reopen(tk, prods):
    p = prods("partner", stock=3)
    oid = cod(tk["player"], [{"product_id": p["id"], "qty": 2}]).json()["order"]["id"]
    assert stock(p["id"]) == 1
    assert requests.patch(f"{BASE}/manage/orders/{oid}", headers=H(tk["partner"]), json={"status": "cancelled"}).json()["status"] == "cancelled"
    assert stock(p["id"]) == 3
    # cancelling again must not double-release
    assert requests.patch(f"{BASE}/manage/orders/{oid}", headers=H(tk["owner"]), json={"status": "cancelled"}).status_code == 200
    assert stock(p["id"]) == 3
    assert requests.patch(f"{BASE}/manage/orders/{oid}", headers=H(tk["owner"]), json={"status": "shipped"}).status_code == 400


# per-partner line status + owner sets all
def test_partner_line_status_and_owner_all(tk, prods):
    bp, pp = prods("owner"), prods("partner")
    o = cod(tk["player"], [{"product_id": bp["id"], "qty": 1}, {"product_id": pp["id"], "qty": 1}]).json()["order"]
    r = requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tk["partner"]), json={"status": "shipped"})
    assert r.status_code == 200 and r.json()["status"] == "processing"
    mine = [x for x in requests.get(f"{BASE}/orders/mine", headers=H(tk["player"])).json() if x["id"] == o["id"]][0]
    st = {i["product_id"]: i["status"] for i in mine["items"]}
    assert st[pp["id"]] == "shipped" and st[bp["id"]] == "pending" and mine["status"] == "processing"
    po = [x for x in requests.get(f"{BASE}/manage/orders", headers=H(tk["partner"])).json() if x["id"] == o["id"]][0]
    assert po["status"] == "shipped" and len(po["items"]) == 1
    assert requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tk["owner"]), json={"status": "delivered"}).json()["status"] == "delivered"
    mine = [x for x in requests.get(f"{BASE}/orders/mine", headers=H(tk["player"])).json() if x["id"] == o["id"]][0]
    assert all(i["status"] == "delivered" for i in mine["items"]) and mine["status"] == "delivered"


# owner must still be able to progress remaining lines after one partner cancelled its line (mixed order)
def test_owner_can_progress_order_with_cancelled_line(tk, prods):
    bp, pp = prods("owner"), prods("partner")
    o = cod(tk["player"], [{"product_id": bp["id"], "qty": 1}, {"product_id": pp["id"], "qty": 1}]).json()["order"]
    assert requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tk["partner"]), json={"status": "cancelled"}).json()["status"] == "pending"
    r = requests.patch(f"{BASE}/manage/orders/{o['id']}", headers=H(tk["owner"]), json={"status": "shipped"})
    assert r.status_code == 200, f"owner blocked: {r.status_code} {r.text}"


# inactive product visibility
def test_inactive_product_visibility(tk, prods):
    p = prods("partner", active=False)
    assert requests.get(f"{BASE}/products/{p['id']}").status_code == 404
    assert requests.get(f"{BASE}/products/{p['id']}", headers=H(tk["player"])).status_code == 404
    assert requests.get(f"{BASE}/products/{p['id']}", headers=H(tk["owner"])).status_code == 200
    assert requests.get(f"{BASE}/products/{p['id']}", headers=H(tk["partner"])).status_code == 200
    assert p["id"] not in [x["id"] for x in requests.get(f"{BASE}/products").json()]


# validation
@pytest.mark.parametrize("sizes", [[" "], ["X" * 11]])
def test_sizes_validation(tk, sizes):
    r = requests.post(f"{BASE}/manage/products", headers=H(tk["partner"]), json={"name": "TEST_bad", "price": 10, "category": "kits",
                      "sizes": sizes, "stock": 1, "images": ["x"]})
    assert r.status_code == 422


def test_apply_email_validation():
    tok = requests.post(f"{BASE}/auth/register", json={"name": "TEST_mail", "email": f"test_{uuid.uuid4().hex[:8]}@example.com",
                        "password": "Test12345"}).json()["token"]
    r = requests.post(f"{BASE}/partners/apply", headers=H(tok), json={"company_name": "TEST_co", "contact_name": "TEST", "phone": "0555555555",
                      "email": "not-an-email", "city": "الرياض", "business_type": "متجر رياضي", "offering": "أطقم"})
    assert r.status_code == 422
