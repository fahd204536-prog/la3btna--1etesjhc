# Iteration 8 UI seed: venue-cancel A1 (paid shares) and a new unpaid booking activity A4 (cancelled) to check UI hides pay/share edit
import json
import sys

import requests

sys.path.insert(0, "/app/backend/tests")
import test_phase4_fixes_setup as t  # noqa: E402

t.STATE = "/tmp/p4i8_state.json"
S = json.load(open(t.STATE))
t.U.update(S["U"])
t.ST.clear()
t.ST.update({k: v for k, v in S.items() if k != "U"})
v = {"Authorization": "Bearer " + requests.post(f"{t.API}/auth/login", json={"email": "venue@leabatna.com", "password": "Venue123"}).json()["token"]}
b = t.book(t.U["org"]["h"], 9)
a = t.make_activity(t.U["org"]["h"], 4, booking_id=b["id"])
t.ST["a4"] = a["id"]
t.save()
for bid in (S["a1_booking"], b["id"]):
    r = requests.post(f"{t.API}/manage/venue/bookings/{bid}/cancel", headers=v, json={"reason": "TEST_i8"})
    print(bid, r.status_code, r.text[:80])
print("a4", a["id"])
