# Iteration 11 cleanup BY ID: TEST_ users in /tmp/p5_users.txt + their bookings, venue_fees, activities, ledger, notifications.
import os
import sys

from bson import ObjectId
from pymongo import MongoClient

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
users = sorted({x.strip() for x in open("/tmp/p5_users.txt") if x.strip()}) if os.path.exists("/tmp/p5_users.txt") else []
since = sys.argv[1] if len(sys.argv) > 1 else None  # optional ISO time: also drop venue-owner notifs from this run
acts = [str(a["_id"]) for a in mdb.activities.find({"organizer_id": {"$in": users}}, {"_id": 1})]
bookings = [str(b["_id"]) for b in mdb.bookings.find({"user_id": {"$in": users}}, {"_id": 1})]
for aid in acts:
    for coll in ("messages", "chat_reads", "ratings", "share_payments", "join_requests", "notifications"):
        mdb[coll].delete_many({"activity_id": aid})
    mdb.activities.delete_one({"_id": ObjectId(aid)})
for bid in bookings:
    mdb.notifications.delete_many({"activity_id": bid})
    mdb.venue_fees.delete_many({"booking_id": bid})
    mdb.bookings.delete_one({"_id": ObjectId(bid)})
mdb.activities.update_many({}, {"$pull": {"participants": {"$in": users}}})
for uid in users:
    for coll in ("notifications", "fee_ledger", "dues_payments", "payment_transactions", "join_requests", "share_payments", "venue_fees"):
        mdb[coll].delete_many({"user_id": uid})
    mdb.join_requests.delete_many({"organizer_id": uid})
    mdb.users.delete_one({"_id": ObjectId(uid)})
if since:
    mdb.notifications.delete_many({"title": "تم تسجيل السداد", "created_at": {"$gte": since}})
print("cleaned users", len(users), "activities", len(acts), "bookings", len(bookings))
