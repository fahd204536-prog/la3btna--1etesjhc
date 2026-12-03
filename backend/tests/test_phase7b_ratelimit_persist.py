# Phase 7b: POST /api/ad-requests rate limit persisted in Mongo (ad_request_hits) — 5/IP/hour → 429, survives backend restart. Run LAST.
import os, subprocess, time
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def post(i):
    return requests.post(f"{BASE_URL}/ad-requests", json={"business": f"TEST_7b_rl_{i}", "contact": "TEST c", "phone": "0500000000",
                                                         "email": "t@example.com", "city": "Riyadh"}, headers={"Accept-Language": "en"})


def test_rate_limit_persisted_across_restart():
    before = db.ad_request_hits.count_documents({})
    codes = [post(i).status_code for i in range(6)]
    print("codes", codes, "hits before", before, "after", db.ad_request_hits.count_documents({}))
    assert codes[:5] == [200] * 5 and codes[5] == 429
    r = post(9)
    print("429 body", r.text)
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"], check=True)
    for _ in range(30):
        try:
            if requests.get(f"{BASE_URL}/").status_code == 200:
                break
        except Exception:
            pass
        time.sleep(2)
    r2 = post(10)
    print("after restart", r2.status_code, r2.text, "hits", db.ad_request_hits.count_documents({}))
    assert r2.status_code == 429
    assert db.ad_requests.count_documents({"business": {"$regex": "^TEST_7b_rl_"}}) == 5
