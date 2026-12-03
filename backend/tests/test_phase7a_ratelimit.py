# Phase 7a: POST /api/ad-requests rate limit (5/IP/hour → 429). Run LAST; it exhausts the shared IP quota for an hour.
import os
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"


def test_rate_limit_429():
    codes = []
    for i in range(7):
        r = requests.post(f"{BASE_URL}/ad-requests", json={"business": f"TEST_rl_{i}", "contact": "TEST c", "phone": "0500000000",
                                                             "email": "t@example.com", "city": "Riyadh"})
        codes.append(r.status_code)
    print(codes)
    assert 429 in codes and all(c in (200, 429) for c in codes)
    first = codes.index(429)
    assert all(c == 429 for c in codes[first:])
    # data:/URL images are still rejected with 400 even when rate-limited
    assert requests.post(f"{BASE_URL}/ad-requests", json={"business": "TEST_rl_x", "contact": "TEST c", "phone": "0500000000", "email": "t@example.com",
                                                         "city": "Riyadh", "image": "data:image/png;base64,AA"}).status_code == 400
