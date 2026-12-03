# Phase 7a fixes: ad-request image validation, 404s for unknown ids, admin delete of ad requests
import os
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
FAKE = "0123456789abcdef01234567"


def _db():
    env = dict(l.strip().split("=", 1) for l in open("/app/backend/.env") if "=" in l)
    return MongoClient(env["MONGO_URL"].strip('"'))[env["DB_NAME"].strip('"')]


@pytest.fixture(scope="module")
def owner():
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": "owner@leabatna.com", "password": "Owner123"})
    if r.status_code != 200:
        pytest.skip("owner login failed")
    return {"Authorization": f"Bearer {r.json()['token']}"}


def body(**kw):
    b = {"business": "TEST_fix_biz", "contact": "TEST contact", "phone": "0500000000", "email": "t@example.com", "city": "Riyadh"}
    b.update(kw)
    return b


# image validation (rejected before rate-limit counter)
def test_image_data_url_rejected():
    r = requests.post(f"{BASE_URL}/ad-requests", json=body(image="data:image/png;base64,AAAA"))
    assert r.status_code == 400


def test_image_http_url_rejected():
    r = requests.post(f"{BASE_URL}/ad-requests", json=body(image="https://evil.com/x.png"))
    assert r.status_code == 400


def test_image_too_long_rejected():
    r = requests.post(f"{BASE_URL}/ad-requests", json=body(image="a" * 301))
    assert r.status_code == 422


# 404 for unknown ids
def test_delete_unknown_package_404(owner):
    assert requests.delete(f"{BASE_URL}/admin/ad-packages/{FAKE}", headers=owner).status_code == 404


def test_put_unknown_request_404(owner):
    assert requests.put(f"{BASE_URL}/admin/ad-requests/{FAKE}", json={"status": "contacted"}, headers=owner).status_code == 404


def test_delete_unknown_request_404(owner):
    assert requests.delete(f"{BASE_URL}/admin/ad-requests/{FAKE}", headers=owner).status_code == 404


# create (storage path ok) -> list -> delete -> 404
def test_create_and_delete_request(owner):
    r = requests.post(f"{BASE_URL}/ad-requests", json=body(business="TEST_fix_del", image="uploads/test/x.png"))
    assert r.status_code == 200, r.text
    reqs = requests.get(f"{BASE_URL}/admin/ad-requests", headers=owner).json()
    mine = [x for x in reqs if x["business"] == "TEST_fix_del"]
    assert mine and mine[0]["image"] == "uploads/test/x.png"
    rid = mine[0]["id"]
    assert requests.delete(f"{BASE_URL}/admin/ad-requests/{rid}", headers=owner).status_code == 200
    assert requests.delete(f"{BASE_URL}/admin/ad-requests/{rid}", headers=owner).status_code == 404
    reqs = requests.get(f"{BASE_URL}/admin/ad-requests", headers=owner).json()
    assert not any(x["id"] == rid for x in reqs)
    _db().notifications.delete_many({"type": "ad_request", "body": {"$regex": "^TEST_fix_del"}})
