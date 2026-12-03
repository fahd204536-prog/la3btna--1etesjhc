# Iteration 9 UI seed: registers TEST_ui user (+ ids appended to /tmp/fees_all_users.txt for fees_cleanup.py); prints venue id
import json
import os
import uuid

import requests

API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
run = uuid.uuid4().hex[:6]
out = {}
for k in ("ui",):
    email = f"test_ui9{k}_{run}@leabatna.com"
    r = requests.post(f"{API}/auth/register", json={"name": f"TEST_ui9{k}", "email": email, "password": "Test1234", "dob": "1995-01-01",
                                                  "gender": "male", "pledge_accepted": True})
    assert r.status_code == 200, r.text
    open("/tmp/fees_all_users.txt", "a").write(r.json()["user"]["id"] + "\n")
    out[k] = {"email": email, "password": "Test1234", "id": r.json()["user"]["id"]}
vs = requests.get(f"{API}/venues").json()
out["venue"] = [x for x in vs if "النخبة" in x["name"]][0]["id"]
json.dump(out, open("/tmp/fees_ui.json", "w"))
print(out)
