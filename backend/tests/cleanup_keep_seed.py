"""Deletes all test data; keeps the 6 seed accounts (active, current pledge accepted), seed activities and the demo venue."""
import os
from datetime import datetime, timezone

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
KEEP = ["organizer@leabatna.com", "player@leabatna.com", "player2@leabatna.com", "owner@leabatna.com", "partner@leabatna.com", "venue@leabatna.com"]
gone = [str(u["_id"]) for u in db.users.find({"email": {"$nin": KEEP}})]
db.users.delete_many({"email": {"$nin": KEEP}})
db.partners.delete_many({"user_id": {"$in": gone}})
db.activities.delete_many({"seed": {"$ne": True}})
acts = [str(a["_id"]) for a in db.activities.find()]
for a in db.activities.find():
    db.activities.update_one({"_id": a["_id"]}, {"$set": {"participants": [p for p in a["participants"] if p not in gone], "status": "open"}})
for c in ["orders", "bookings", "negotiations", "subscriptions", "payment_transactions", "messages", "chat_reads", "ratings", "complaints",
          "share_payments", "fee_ledger", "dues_payments", "banned_emails", "notifications", "products"]:
    db[c].delete_many({})
db.join_requests.delete_many({"$or": [{"user_id": {"$in": gone}}, {"activity_id": {"$nin": acts}}]})
cfg = db.settings.find_one({"key": "app"})
db.settings.update_one({"key": "app"}, {"$set": {"complaint_threshold": 3, "confirm_fee": 0.5, "debt_limit": 5}})
db.users.update_many({"email": {"$in": KEEP}}, {"$set": {"pledge_version": cfg["pledge_version"], "pledge_accepted_at": datetime.now(timezone.utc).isoformat(),
                                                         "status": "active", "suspended_until": None, "dues": 0, "credit": 0}})
print("users", db.users.count_documents({}), "activities", len(acts), "pledge_version", cfg["pledge_version"], "venues", db.venues.count_documents({}), "courts", db.courts.count_documents({}))
