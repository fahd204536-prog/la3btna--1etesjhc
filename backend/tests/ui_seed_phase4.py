# Phase 4 UI seed: ended activity (org,b,c) for rating screen; reads/updates /tmp/phase4_state.json. Run with --cleanup to remove all phase4 test data by id.
import json
import os
import sys
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from pymongo import MongoClient

mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
st = json.load(open("/tmp/phase4_state.json"))

if "--cleanup" in sys.argv:
    acts = set(st.get("activities", [])) | set(st.get("ui_activities", []))
    acts |= {str(a["_id"]) for a in mdb.activities.find({"organizer_id": {"$in": st["users"]}}, {"_id": 1})}
    for aid in acts:
        for coll in ("messages", "chat_reads", "ratings", "share_payments", "join_requests", "notifications"):
            mdb[coll].delete_many({"activity_id": aid})
        mdb.activities.delete_one({"_id": ObjectId(aid)})
    for uid in st["users"]:
        mdb.complaints.delete_many({"$or": [{"target_id": uid}, {"complainant_id": uid}]})
        mdb.ratings.delete_many({"$or": [{"ratee_id": uid}, {"rater_id": uid}]})
        mdb.notifications.delete_many({"$or": [{"user_id": uid}, {"activity_id": uid}]})
        mdb.join_requests.delete_many({"user_id": uid})
        mdb.share_payments.delete_many({"user_id": uid})
        u = mdb.users.find_one({"_id": ObjectId(uid)})
        if u:
            mdb.banned_emails.delete_many({"email": u["email"]})
        mdb.users.delete_one({"_id": ObjectId(uid)})
    for bid in st.get("bookings", []) + [st.get("booking_id")]:
        if bid:
            mdb.notifications.delete_many({"activity_id": bid})
            mdb.bookings.delete_one({"_id": ObjectId(bid)})
    for k in ("ui_complaints",):
        for cid in st.get(k, []):
            mdb.complaints.delete_one({"_id": ObjectId(cid)})
    print("cleaned", len(acts), "activities,", len(st["users"]), "users")
    sys.exit(0)

src = mdb.activities.find_one({"_id": ObjectId(st["cost_activity"])})
doc = {k: v for k, v in src.items() if k not in ("_id", "booking_id", "cost_total", "share_amount", "status", "confirmed_at")}
doc.update(title="TEST_P4 منتهية", starts_at=(datetime.now(timezone.utc) - timedelta(hours=5)).isoformat(), status="open")
ended = str(mdb.activities.insert_one(doc).inserted_id)
st.setdefault("ui_activities", []).append(ended)
st["ended_activity"] = ended
json.dump(st, open("/tmp/phase4_state.json", "w"))
print("ended", ended, "users", st["users"])
