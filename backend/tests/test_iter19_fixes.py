# Iteration 19: re-verify iter-18 fixes — ads region targeting & 404 on bad ad id tracking
import os
from datetime import datetime, timedelta, timezone

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
KSA = timezone(timedelta(hours=3))


def login(email, pw):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def owner():
    return login("owner@leabatna.com", "Owner123")


@pytest.fixture(scope="module")
def player():
    return login("player@leabatna.com", "Player123")


@pytest.fixture(scope="module")
def region_ad(owner):
    t = datetime.now(KSA)
    body = {"advertiser": "TEST_adv", "image": "https://example.com/a.png", "title": "TEST_region_ad", "placement": "feed",
            "regions": ["TEST_REGION_X"], "starts_on": (t - timedelta(days=1)).strftime("%Y-%m-%d"),
            "ends_on": (t + timedelta(days=1)).strftime("%Y-%m-%d")}
    r = requests.post(f"{BASE_URL}/api/admin/ads", json=body, headers=owner)
    assert r.status_code == 200, r.text
    aid = r.json()["id"]
    yield aid
    requests.delete(f"{BASE_URL}/api/admin/ads/{aid}", headers=owner)


# region-targeted ads hidden without region param
def test_region_ad_hidden_without_region(region_ad, player):
    r = requests.get(f"{BASE_URL}/api/ads", params={"placement": "feed"}, headers=player)
    assert r.status_code == 200
    assert region_ad not in [a["id"] for a in r.json()]


def test_region_ad_hidden_other_region(region_ad, player):
    r = requests.get(f"{BASE_URL}/api/ads", params={"placement": "feed", "region": "OTHER"}, headers=player)
    assert region_ad not in [a["id"] for a in r.json()]


def test_region_ad_shown_matching_region(region_ad, player):
    r = requests.get(f"{BASE_URL}/api/ads", params={"placement": "feed", "region": "TEST_REGION_X"}, headers=player)
    assert region_ad in [a["id"] for a in r.json()]


# bad id tracking → 404
@pytest.mark.parametrize("kind", ["impression", "click"])
@pytest.mark.parametrize("aid", ["000000000000000000000000", "badid"])
def test_tracking_bad_id(player, kind, aid):
    r = requests.post(f"{BASE_URL}/api/ads/{aid}/{kind}", headers=player)
    assert r.status_code in (404,) if aid != "badid" else r.status_code in (400, 404), (r.status_code, r.text)
    print(kind, aid, r.status_code, r.text)


@pytest.mark.parametrize("kind", ["impression", "click"])
def test_tracking_valid_id(player, region_ad, kind):
    r = requests.post(f"{BASE_URL}/api/ads/{region_ad}/{kind}", headers=player)
    assert r.status_code == 200 and r.json()["ok"] is True
