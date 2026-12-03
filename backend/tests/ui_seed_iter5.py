# Iteration 5 UI seed: shortage order (owner proceed confirm), brand-only delivered COD order, two player bookings at 20:00. `clean` removes them by id.
import os, sys, json, requests
from datetime import datetime, timedelta, timezone
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
IMG = "https://images.unsplash.com/photo-1517649763962-0c623066013b"
F = "/tmp/ui_seed_iter5.json"
SHIP = {"name": "TEST_buyer", "phone": "0500000000", "region": "منطقة الرياض", "city": "الرياض", "address": "TEST street 1"}


def tok(e, p):
    return {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"email": e, "password": p}).json()["token"]}


if len(sys.argv) > 1 and sys.argv[1] == "clean":
    from pymongo import MongoClient
    from bson import ObjectId
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    d = json.load(open(F))
    for coll in ("products", "orders", "bookings", "activities"):
        for i in d.get(coll, []):
            print(coll, i, getattr(db, coll).delete_one({"_id": ObjectId(i)}).deleted_count)
    sys.exit()

partner, owner, player = tok("partner@leabatna.com", "Partner123"), tok("owner@leabatna.com", "Owner123"), tok("player@leabatna.com", "Player123")
cats = requests.get(f"{API}/store/categories").json()
p1 = requests.post(f"{API}/manage/products", headers=partner, json={"name": "TEST_قميص النخبة", "price": 120, "category": cats[0]["key"], "sports": ["football"], "stock": 30, "images": [IMG]}).json()
p2 = requests.post(f"{API}/manage/products", headers=owner, json={"name": "TEST_براند كوب", "price": 50, "category": cats[3]["key"], "sports": ["padel"], "stock": 30, "images": [IMG]}).json()
oa = requests.post(f"{API}/orders", headers=player, json={"items": [{"product_id": p1["id"], "qty": 3}], "shipping": SHIP, "payment_method": "cod"}).json()["order"]
requests.post(f"{API}/manage/orders/{oa['id']}/sent", headers=partner)
print("verify", requests.post(f"{API}/admin/orders/{oa['id']}/verify", headers=owner, json={"lines": [{"index": 0, "received_qty": 2}]}).json())
ob = requests.post(f"{API}/orders", headers=player, json={"items": [{"product_id": p2["id"], "qty": 1}], "shipping": SHIP, "payment_method": "cod"}).json()["order"]
requests.post(f"{API}/admin/orders/{ob['id']}/verify", headers=owner, json={"lines": [{"index": 0, "received_qty": 1}]})
requests.post(f"{API}/admin/orders/{ob['id']}/status", headers=owner, json={"status": "shipped"})
requests.post(f"{API}/admin/orders/{ob['id']}/status", headers=owner, json={"status": "delivered"})
v = [x for x in requests.get(f"{API}/venues").json() if "النخبة" in x["name"]][0]
v = requests.get(f"{API}/venues/{v['id']}").json()
c = [c for c in v["courts"] if c["sport"] == "football" and c["gender"] == "men"][0]
d = datetime.now(timezone(timedelta(hours=3))).date() + timedelta(days=3)
while d.weekday() == 4:
    d += timedelta(days=1)
bks = []
for st in ("20:00", "22:00"):
    r = requests.post(f"{API}/bookings", headers=player, json={"court_id": c["id"], "date": d.isoformat(), "start": st, "payment_method": "venue", "return_url": API})
    print(st, r.status_code, r.text[:200])
    bks.append(r.json()["booking"]["id"])
json.dump({"products": [p1["id"], p2["id"]], "orders": [oa["id"], ob["id"]], "bookings": bks, "date": d.isoformat(), "court": c, "partner_id": p1["partner_id"]}, open(F, "w"), ensure_ascii=False)
print(json.load(open(F)))
