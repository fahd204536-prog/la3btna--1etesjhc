# Helper: create TEST_ products (partner + brand) and a COD order for UI tests; `python ui_seed_phase3.py clean` removes them
import os, sys, json, requests
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
IMG = "https://images.unsplash.com/photo-1517649763962-0c623066013b"
F = "/tmp/ui_seed.json"


def tok(e, p):
    return {"Authorization": "Bearer " + requests.post(f"{API}/auth/login", json={"email": e, "password": p}).json()["token"]}


if len(sys.argv) > 1 and sys.argv[1] == "clean":
    from pymongo import MongoClient
    from bson import ObjectId
    db = MongoClient("mongodb://localhost:27017")["test_database"]
    d = json.load(open(F))
    for pid in d["products"]:
        db.products.delete_one({"_id": ObjectId(pid)})
    for oid in d["orders"]:
        db.orders.delete_one({"_id": ObjectId(oid)})
    print("cleaned", d)
    sys.exit()

partner, owner, player = tok("partner@leabatna.com", "Partner123"), tok("owner@leabatna.com", "Owner123"), tok("player@leabatna.com", "Player123")
cats = requests.get(f"{API}/store/categories").json()
p1 = requests.post(f"{API}/manage/products", headers=partner, json={"name": "TEST_قميص النخبة", "price": 120, "category": cats[0]["key"],
                   "sports": ["football"], "stock": 30, "images": [IMG]}).json()
p2 = requests.post(f"{API}/manage/products", headers=owner, json={"name": "TEST_براند كوب", "price": 50, "category": cats[3]["key"],
                   "sports": ["padel"], "stock": 30, "images": [IMG]}).json()
o = requests.post(f"{API}/orders", headers=player, json={"items": [{"product_id": p1["id"], "qty": 3}, {"product_id": p2["id"], "qty": 1}],
                  "shipping": {"name": "TEST_buyer", "phone": "0500000000", "region": "منطقة الرياض", "city": "الرياض", "address": "TEST street 1"},
                  "payment_method": "cod"}).json()["order"]
json.dump({"products": [p1["id"], p2["id"]], "orders": [o["id"]], "cat0": cats[0]["key"], "partner_id": p1["partner_id"]}, open(F, "w"))
print(json.load(open(F)))
