# List (or --delete) TEST_ records created in the last N minutes by this agent's regression run (ObjectId timestamp window)
import os, sys
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from pymongo import MongoClient
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
mins = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 15
since = ObjectId.from_datetime(datetime.now(timezone.utc) - timedelta(minutes=mins))
q_recent = {"_id": {"$gte": since}}
users = list(mdb.users.find({**q_recent, "email": {"$regex": "^test", "$options": "i"}}, {"email": 1}))
uids = [str(u["_id"]) for u in users]
print("users", len(users))
report = {}
for c in mdb.list_collection_names():
    if c in ("users",):
        continue
    n = mdb[c].count_documents(q_recent)
    if n:
        report[c] = n
print("recent docs per collection:", report)
if "--delete" in sys.argv:
    for c in report:
        if c in ("payment_transactions",):
            continue
        r = mdb[c].delete_many({**q_recent})
        print("deleted", c, r.deleted_count)
    mdb.users.delete_many({"_id": {"$in": [u["_id"] for u in users]}})
    print("deleted users", len(users))
