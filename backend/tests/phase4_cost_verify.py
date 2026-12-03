# Phase 4 cost split: verify Stripe share payment status, extras paid_total/payers, booking.collected (venue) and double-pay rejection
import json
import os
import sys

import requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
st = json.load(open("/tmp/phase4_state.json"))
aid, bid = st["cost_activity"], st["booking_id"]
who = sys.argv[1] if len(sys.argv) > 1 else "b"
s = st["sessions"][who]
h = {"Authorization": f"Bearer {s['token']}"}
r = requests.get(f"{API}/payments/status/{s['session']}", headers=h)
print("status", r.status_code, r.json())
ex = requests.get(f"{API}/activities/{aid}/extras", headers=h).json()
print("cost", ex["cost"])
v = requests.post(f"{API}/auth/login", json={"email": "venue@leabatna.com", "password": "Venue123"}).json()["token"]
vb = requests.get(f"{API}/manage/venue/bookings", headers={"Authorization": f"Bearer {v}"}).json()
vb = vb.get("items", vb) if isinstance(vb, dict) else vb
b = [x for x in vb if x["id"] == bid]
print("venue booking", {k: b[0].get(k) for k in ("price", "collected", "collected_commission", "payment_method", "status")} if b else "NOT FOUND")
r = requests.post(f"{API}/activities/{aid}/pay-share", headers=h, json={"return_url": os.environ["EXPO_PUBLIC_BACKEND_URL"]})
print("double pay", r.status_code, r.text[:120])
org = {"Authorization": f"Bearer {st['org_token']}"}
n = requests.get(f"{API}/notifications", headers=org).json()
n = n.get("items", n) if isinstance(n, dict) else n
print("org share_paid notes", [x["body"] for x in n if x["type"] == "share_paid"])
