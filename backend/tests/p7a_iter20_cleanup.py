# Cleanup for iteration 20 (Phase 7a) test data: TEST_ ad requests / packages / ads / ad_request notifications; reset seed users' lang to ar
from pymongo import MongoClient

env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
db = MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]
print("requests", [(r["business"], r["status"]) for r in db.ad_requests.find({"business": {"$regex": "^TEST_"}})])
ads = [a["_id"] for a in db.ads.find({"advertiser": {"$regex": "^TEST_"}})]
print("ads", db.ads.delete_many({"_id": {"$in": ads}}).deleted_count, "ad_views", db.ad_views.delete_many({"ad_id": {"$in": [str(x) for x in ads]}}).deleted_count)
print("ad_requests", db.ad_requests.delete_many({"business": {"$regex": "^TEST_"}}).deleted_count)
print("packages", db.ad_packages.delete_many({"name": {"$regex": "^TEST_"}}).deleted_count)
print("notifs", db.notifications.delete_many({"type": "ad_request", "body": {"$regex": "^TEST_"}}).deleted_count)
print("lang reset", db.users.update_many({"email": {"$regex": "@leabatna.com$"}}, {"$set": {"lang": "ar"}}).modified_count)
print("left packages", [p["name"] for p in db.ad_packages.find()], "requests", db.ad_requests.count_documents({}), "ads", db.ads.count_documents({}))
