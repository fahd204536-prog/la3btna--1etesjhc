# Iteration 9 UI seed 2: ui user creates venue-linked activity (API); TEST_ui9blk user with dues forced to limit (own test data)
import json, os, sys, uuid
import requests
from bson import ObjectId
from pymongo import MongoClient
sys.path.insert(0, "/app/backend/tests")
import test_fees_setup as fs
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
st = json.load(open("/tmp/fees_ui.json"))
tok = requests.post(f"{API}/auth/login", json={"email": st["ui"]["email"], "password": "Test1234"}).json()["token"]
h = {"Authorization": f"Bearer {tok}"}
r = fs.book_raw(h, 40); assert r.status_code == 200, r.text
print("fee", r.json()["fee"])
b = r.json()["booking"]
import test_phase4_fixes_setup as t
a = t.make_activity(h, 4, booking_id=b["id"])
st["act"] = a["id"]
email = f"test_ui9blk_{uuid.uuid4().hex[:6]}@leabatna.com"
r = requests.post(f"{API}/auth/register", json={"name": "TEST_ui9blk", "email": email, "password": "Test1234", "dob": "1995-01-01", "gender": "male", "pledge_accepted": True})
uid = r.json()["user"]["id"]; open("/tmp/fees_all_users.txt", "a").write(uid + "\n")
mdb.users.update_one({"_id": ObjectId(uid)}, {"$set": {"dues": 5.0}})
st["blk"] = {"email": email, "id": uid}
json.dump(st, open("/tmp/fees_ui.json", "w")); print(st)
