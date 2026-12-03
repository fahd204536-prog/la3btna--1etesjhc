# Cleanup for iteration-7 data by id: python tests/p4fix_cleanup.py /tmp/p4fix_state.json /tmp/phase4_state.json
# Also re-syncs the 6 seed accounts' pledge_version to settings.pledge_version (pledge tests bump the version).
import json
import os
import sys

from bson import ObjectId
from pymongo import MongoClient

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
SEED = ["organizer@leabatna.com", "player@leabatna.com", "player2@leabatna.com", "owner@leabatna.com", "partner@leabatna.com", "venue@leabatna.com"]
owner_ids = [str(u["_id"]) for u in mdb.users.find({"email": {"$in": ["owner@leabatna.com", "venue@leabatna.com"]}}, {"_id": 1})]

for path in sys.argv[1:]:
    if not os.path.exists(path):
        continue
    st = json.load(open(path))
    users = st.get("users", [])
    acts = set(st.get("activities", [])) | set(st.get("ui_activities", []))
    acts |= {str(a["_id"]) for a in mdb.activities.find({"organizer_id": {"$in": users}}, {"_id": 1})}
    bookings = [b for b in st.get("bookings", []) + [st.get("booking_id")] if b]
    bookings += [str(b["_id"]) for b in mdb.bookings.find({"user_id": {"$in": users}}, {"_id": 1})]
    for aid in acts:
        for coll in ("messages", "chat_reads", "ratings", "share_payments", "join_requests", "notifications"):
            mdb[coll].delete_many({"activity_id": aid})
        mdb.activities.delete_one({"_id": ObjectId(aid)})
    for uid in users:
        mdb.complaints.delete_many({"$or": [{"target_id": uid}, {"complainant_id": uid}]})
        mdb.ratings.delete_many({"$or": [{"ratee_id": uid}, {"rater_id": uid}]})
        mdb.notifications.delete_many({"$or": [{"user_id": uid}, {"activity_id": uid}]})
        mdb.join_requests.delete_many({"$or": [{"user_id": uid}, {"organizer_id": uid}]})
        mdb.share_payments.delete_many({"user_id": uid})
        mdb.payment_transactions.delete_many({"user_id": uid})
        mdb.subscriptions.delete_many({"user_id": uid})
        u = mdb.users.find_one({"_id": ObjectId(uid)})
        if u:
            mdb.banned_emails.delete_many({"email": u["email"]})
        mdb.users.delete_one({"_id": ObjectId(uid)})
    for bid in set(bookings):
        mdb.notifications.delete_many({"activity_id": bid})
        n = mdb.notifications.delete_many({"user_id": {"$in": owner_ids}, "body": {"$regex": bid[-6:]}}).deleted_count
        mdb.bookings.delete_one({"_id": ObjectId(bid)})
    print(path, "cleaned", len(acts), "activities,", len(users), "users,", len(set(bookings)), "bookings")

cfg = mdb.settings.find_one({"key": "app"})
mdb.users.update_many({"email": {"$in": SEED}}, {"$set": {"pledge_version": cfg["pledge_version"], "status": "active"}})
print("seed pledge_version ->", cfg["pledge_version"], "threshold", cfg["complaint_threshold"])
