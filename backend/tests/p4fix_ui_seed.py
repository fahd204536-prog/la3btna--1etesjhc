# Iteration 7 UI seed: 2nd (unpaid) booking activity for TEST_fxorg to check share input + keyboard handling. Appends ids to state.
import json
import sys

sys.path.insert(0, "/app/backend/tests")
import test_phase4_fixes_setup as t  # noqa: E402

S = json.load(open(t.STATE))
t.U.update(S["U"])
for k in ("users", "activities", "bookings", "sessions"):
    t.ST[k] = S[k]
t.ST.update({k: v for k, v in S.items() if k not in ("U",)})
b = t.book(t.U["org"]["h"], 14)
a = t.make_activity(t.U["org"]["h"], 4, booking_id=b["id"])
t.ST["ui_activity"] = a["id"]
t.save()
print("ui activity", a["id"], "cost activity", S["cost_activity"], "org email", t.U["org"]["email"])
