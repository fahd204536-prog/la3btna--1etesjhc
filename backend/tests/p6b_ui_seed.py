# Iteration 16 UI seed: non-exempt TEST user with pre-seeded login/reset OTP docs (code 123456, no real email), + TEST activity by organizer.
import hashlib
import os
import sys
from datetime import datetime, timedelta, timezone

import bcrypt
import requests
from pymongo import MongoClient

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
SECRET = os.environ["JWT_SECRET"]
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
EMAIL = "delivered+t6bui@resend.dev"
now = datetime.now(timezone.utc)


def otp(purpose):
    db.otps.update_one({"email": EMAIL, "purpose": purpose}, {"$set": {
        "code_hash": hashlib.sha256(f"123456:{SECRET}".encode()).hexdigest(), "tries": 0, "sent_at": now.isoformat(),
        "expires_at": (now + timedelta(minutes=10)).isoformat()}}, upsert=True)


if sys.argv[1:] == ["otp"]:
    otp("login"); otp("reset"); print("otp refreshed"); sys.exit()
if not db.users.find_one({"email": EMAIL}):
    db.users.insert_one({"name": "TEST_6b واجهة", "email": EMAIL, "password_hash": bcrypt.hashpw(b"UiTest123", bcrypt.gensalt()).decode(),
                         "role": "user", "status": "active", "email_verified": True, "otp_exempt": False, "dob": "1995-01-01",
                         "gender": "male", "pledge_version": db.settings.find_one({}, {"pledge_version": 1}).get("pledge_version", 1) if db.settings.find_one() else 1,
                         "pledge_accepted_at": now.isoformat(), "created_at": now.isoformat()})
otp("login"); otp("reset")
tok = requests.post(f"{API}/auth/login", json={"email": "organizer@leabatna.com", "password": "Organizer123"}).json()["token"]
r = requests.post(f"{API}/activities", headers={"Authorization": f"Bearer {tok}"}, json={
    "game_key": "football", "title": "TEST_6b UI نشاط", "mode": "in_person", "region": "الرياض", "city": "الرياض", "district": "الملقا",
    "lat": 24.8, "lng": 46.6, "starts_at": (now + timedelta(days=3)).isoformat(), "max_participants": 6, "audience": "men"})
print("activity", r.json().get("id"), r.status_code)
