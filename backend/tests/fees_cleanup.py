# Iteration 9 cleanup BY ID: users listed in /tmp/fees_all_users.txt (+ their bookings, activities, ledger, dues payments, notifications)
import os

from bson import ObjectId
from pymongo import MongoClient

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
owner_ids = [str(u["_id"]) for u in mdb.users.find({"email": {"$in": ["owner@leabatna.com", "venue@leabatna.com"]}}, {"_id": 1})]
users = sorted({x.strip() for x in open("/tmp/fees_all_users.txt") if x.strip()}) if os.path.exists("/tmp/fees_all_users.txt") else []
acts = [str(a["_id"]) for a in mdb.activities.find({"organizer_id": {"$in": users}}, {"_id": 1})]
bookings = [str(b["_id"]) for b in mdb.bookings.find({"user_id": {"$in": users}}, {"_id": 1})]
for aid in acts:
    for coll in ("messages", "chat_reads", "ratings", "share_payments", "join_requests", "notifications"):
        mdb[coll].delete_many({"activity_id": aid})
    mdb.activities.delete_one({"_id": ObjectId(aid)})
for bid in bookings:
    mdb.notifications.delete_many({"activity_id": bid})
    mdb.bookings.delete_one({"_id": ObjectId(bid)})
mdb.activities.update_many({}, {"$pull": {"participants": {"$in": users}}})
for uid in users:
    for coll in ("notifications", "fee_ledger", "dues_payments", "payment_transactions", "join_requests", "share_payments"):
        mdb[coll].delete_many({"user_id": uid})
    mdb.join_requests.delete_many({"organizer_id": uid})
    mdb.users.delete_one({"_id": ObjectId(uid)})
print("cleaned users", len(users), "activities", len(acts), "bookings", len(bookings))
