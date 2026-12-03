# Phase 6c UI seed/cleanup: `python p6c_ui_seed.py seed` creates TEST_ ads (home+feed+store); `cleanup` deletes them by stored ids.
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import requests

API = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
F = "/tmp/p6c_ui_ids.json"
KSA = timezone(timedelta(hours=3))
d = lambda o: (datetime.now(KSA) + timedelta(days=o)).strftime("%Y-%m-%d")  # noqa: E731
tok = requests.post(f"{API}/auth/login", json={"email": "owner@leabatna.com", "password": "Owner123"}).json()["token"]
H = {"Authorization": f"Bearer {tok}"}
if sys.argv[1] == "seed":
    ids = []
    for p in ("home", "feed", "store", "academies"):
        r = requests.post(f"{API}/admin/ads", headers=H, json={"advertiser": "TEST_adv", "image": "https://picsum.photos/seed/ad/800/300",
                          "title": f"TEST_ad {p}", "text": "عرض خاص", "action": "link", "target": "https://example.com", "placement": p,
                          "starts_on": d(-1), "ends_on": d(5), "price": 50})
        ids.append(r.json()["id"])
    json.dump(ids, open(F, "w"))
    print(ids)
else:
    for i in json.load(open(F)):
        print(requests.delete(f"{API}/admin/ads/{i}", headers=H).status_code)
