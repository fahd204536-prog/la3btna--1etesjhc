# Helper (not a pytest test): sets up the "paid but out of stock" scenario for a manual Stripe UI payment
import json
import sys

import requests

from test_store_api import BASE, H, JPG, PARTNER, PLAYER, SHIP, login

pt, pl = login(PARTNER), login(PLAYER)
if sys.argv[1:] == ["check"]:
    d = json.load(open("/tmp/refund_case.json"))
    s = requests.get(f"{BASE}/payments/status/{d['sid']}", headers=H(pl)).json()
    o = [x for x in requests.get(f"{BASE}/orders/mine", headers=H(pl)).json() if x["id"] == d["oid"]][0]
    print("status:", s)
    print("order:", o["status"], o["payment_status"], o["refund_required"], "stock:", requests.get(f"{BASE}/products/{d['pid']}").json()["stock"])
    sys.exit()
path = requests.post(f"{BASE}/upload", headers=H(pt), files={"file": ("a.jpg", JPG, "image/jpeg")}).json()["path"]
p = requests.post(f"{BASE}/manage/products", headers=H(pt), json={"name": "TEST_refund_case", "price": 10, "category": "kits", "stock": 1,
                  "images": [path]}).json()
r = requests.post(f"{BASE}/orders", headers=H(pl), json={"items": [{"product_id": p["id"], "qty": 1}], "shipping": SHIP,
                  "payment_method": "stripe", "return_url": "https://example.com/payment-result"}).json()
c = requests.post(f"{BASE}/orders", headers=H(pl), json={"items": [{"product_id": p["id"], "qty": 1}], "shipping": SHIP, "payment_method": "cod"})
print("cod:", c.status_code, "stock now:", requests.get(f"{BASE}/products/{p['id']}").json()["stock"])
json.dump({"pid": p["id"], "sid": r["session_id"], "oid": r["order"]["id"], "url": r["checkout_url"]}, open("/tmp/refund_case.json", "w"))
print(r["checkout_url"])
