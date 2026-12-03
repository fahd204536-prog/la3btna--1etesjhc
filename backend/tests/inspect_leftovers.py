# Inspect (and optionally delete with --delete) leftover player negotiations/pending subscriptions on 'اشتراك بادل الشهري'
import os, sys
from pymongo import MongoClient
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
player = mdb.users.find_one({"email": "player@leabatna.com"})
uid = str(player["_id"])
plans = list(mdb.plans.find({"title": "اشتراك بادل الشهري"}))
print("plans", [(str(p["_id"]), p["title"]) for p in plans])
pids = [str(p["_id"]) for p in plans]
negs = list(mdb.negotiations.find({"user_id": uid, "plan_id": {"$in": pids}}))
for n in negs:
    print("NEG", n["_id"], n["status"], n.get("updated_at"))
subs = list(mdb.subscriptions.find({"user_id": uid}))
for s in subs:
    print("SUB", s["_id"], s["status"], s.get("plan_title"), s.get("negotiation_id"), s.get("created_at"))
print("contract", [(c.get("commission_percent")) for c in mdb.partners.find({"business_type": "ملعب"})])
if "--delete" in sys.argv:
    for n in negs:
        if n["status"] in ("agreed", "open"):
            mdb.negotiations.delete_one({"_id": n["_id"]}); print("deleted neg", n["_id"])
            for s in mdb.subscriptions.find({"negotiation_id": str(n["_id"]), "status": "pending_payment"}):
                mdb.subscriptions.delete_one({"_id": s["_id"]}); print("deleted sub", s["_id"])
