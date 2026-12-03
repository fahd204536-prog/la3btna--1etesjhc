# Phase 7a: language (ar/en) + ad packages + «أعلن معنا» ad requests
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/") + "/api"
CREATED = {"packages": [], "ads": [], "request_business": []}


def login(email, pw):
    r = requests.post(f"{BASE_URL}/auth/login", json={"email": email, "password": pw})
    if r.status_code != 200:
        pytest.skip(f"login failed {email}: {r.status_code} {r.text}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="module")
def owner():
    return login("owner@leabatna.com", "Owner123")


@pytest.fixture(scope="module")
def player():
    h = login("player@leabatna.com", "Player123")
    yield h
    requests.put(f"{BASE_URL}/me/lang", json={"lang": "ar"}, headers=h)


# --- language ---
def test_games_en_names():
    ar = requests.get(f"{BASE_URL}/games").json()
    en = requests.get(f"{BASE_URL}/games", headers={"Accept-Language": "en"}).json()
    assert len(ar) == len(en) > 0
    fb_en = next(g for g in en if g["key"] == "football")
    fb_ar = next(g for g in ar if g["key"] == "football")
    assert fb_en["name"] == "Football" and fb_ar["name"] != "Football"


def test_set_lang(player):
    assert requests.put(f"{BASE_URL}/me/lang", json={"lang": "en"}, headers=player).json()["ok"]
    assert requests.put(f"{BASE_URL}/me/lang", json={"lang": "xx"}, headers=player).status_code == 422
    me = requests.get(f"{BASE_URL}/auth/me", headers=player).json()
    print("me.lang:", me.get("lang"))
    assert me.get("lang") == "en"
    requests.put(f"{BASE_URL}/me/lang", json={"lang": "ar"}, headers=player)


def test_set_lang_unauth():
    assert requests.put(f"{BASE_URL}/me/lang", json={"lang": "en"}).status_code == 401


# --- packages ---
def test_public_packages_seeded():
    ar = requests.get(f"{BASE_URL}/ad-packages").json()
    en = requests.get(f"{BASE_URL}/ad-packages", headers={"Accept-Language": "en-US"}).json()
    names = [p["name"] for p in ar]
    for n in ["أسبوع في الرئيسية", "30 يوماً رئيسية + الأنشطة", "90 يوماً كل الأماكن"]:
        assert n in names
    labels_en = [p["label"] for p in en]
    assert "1 week on Home" in labels_en and "90 days everywhere" in labels_en
    assert all("expected_views" in p and isinstance(p["expected_views"], int) for p in ar)
    assert ar[0]["price"] <= ar[-1]["price"]


def test_admin_packages_forbidden_for_player(player):
    assert requests.get(f"{BASE_URL}/admin/ad-packages", headers=player).status_code == 403
    assert requests.post(f"{BASE_URL}/admin/ad-packages", headers=player, json={"name": "TEST_x", "placements": ["home"], "days": 7, "price": 1}).status_code == 403


def test_package_crud_auto_manual(owner):
    body = {"name": "TEST_باقة", "name_en": "TEST_pkg", "placements": ["home", "feed"], "days": 10, "price": 100, "expected_override": None}
    r = requests.post(f"{BASE_URL}/admin/ad-packages", json=body, headers=owner)
    assert r.status_code == 200
    pid = r.json()["id"]
    CREATED["packages"].append(pid)
    p = next(x for x in requests.get(f"{BASE_URL}/admin/ad-packages", headers=owner).json() if x["id"] == pid)
    assert p["expected_manual"] is False and p["expected_views"] == p["estimated"]
    # manual override
    r = requests.put(f"{BASE_URL}/admin/ad-packages/{pid}", json={**body, "expected_override": 5555, "days": 20}, headers=owner)
    assert r.status_code == 200
    p = next(x for x in requests.get(f"{BASE_URL}/admin/ad-packages", headers=owner).json() if x["id"] == pid)
    assert p["expected_manual"] is True and p["expected_views"] == 5555 and p["days"] == 20
    # public sees it, en label
    pub = requests.get(f"{BASE_URL}/ad-packages", headers={"Accept-Language": "en"}).json()
    assert any(x["id"] == pid and x["label"] == "TEST_pkg" for x in pub)
    # inactive hidden from public
    requests.put(f"{BASE_URL}/admin/ad-packages/{pid}", json={**body, "active": False}, headers=owner)
    assert not any(x["id"] == pid for x in requests.get(f"{BASE_URL}/ad-packages").json())
    # validation
    assert requests.post(f"{BASE_URL}/admin/ad-packages", json={**body, "placements": []}, headers=owner).status_code == 422
    assert requests.post(f"{BASE_URL}/admin/ad-packages", json={**body, "days": 0}, headers=owner).status_code == 422
    assert requests.put(f"{BASE_URL}/admin/ad-packages/000000000000000000000000", json=body, headers=owner).status_code == 404


# --- ad requests ---
def test_ad_request_anonymous_and_owner_notification(owner):
    pkgs = requests.get(f"{BASE_URL}/ad-packages").json()
    seeded = next(p for p in pkgs if p["name"] == "أسبوع في الرئيسية")
    biz = "TEST_متجر_7a"
    r = requests.post(f"{BASE_URL}/ad-requests", json={"business": biz, "contact": "TEST_c", "phone": "0551234567", "email": "t@example.com",
                                                     "city": "الرياض", "package_id": seeded["id"], "notes": "n"})
    assert r.status_code == 200, r.text
    CREATED["request_business"].append(biz)
    reqs = requests.get(f"{BASE_URL}/admin/ad-requests", headers=owner).json()
    mine = next(x for x in reqs if x["business"] == biz)
    assert mine["status"] == "new" and mine["package_name"] == seeded["name"] and mine["package"]["id"] == seeded["id"]
    assert mine["user_id"] is None
    notes = requests.get(f"{BASE_URL}/notifications", headers=owner).json()
    items = notes if isinstance(notes, list) else notes.get("items", notes.get("notifications", []))
    assert any(n.get("type") == "ad_request" and biz in n.get("body", n.get("text", "")) for n in items), str(items[:2])
    # status update
    assert requests.put(f"{BASE_URL}/admin/ad-requests/{mine['id']}", json={"status": "contacted"}, headers=owner).status_code == 200
    reqs = requests.get(f"{BASE_URL}/admin/ad-requests", headers=owner).json()
    assert next(x for x in reqs if x["id"] == mine["id"])["status"] == "contacted"


def test_ad_request_validation():
    base = {"business": "TEST_v", "contact": "cc", "phone": "0551234567", "email": "t@example.com", "city": "جدة"}
    assert requests.post(f"{BASE_URL}/ad-requests", json={**base, "phone": "abcdefghij"}).status_code == 400
    assert requests.post(f"{BASE_URL}/ad-requests", json={**base, "email": "bad"}).status_code == 422
    assert requests.post(f"{BASE_URL}/ad-requests", json={**base, "package_id": "000000000000000000000000"}).status_code == 400
    assert requests.post(f"{BASE_URL}/ad-requests", json={**base, "package_id": "garbage"}).status_code in (400, 404, 422)


def test_admin_requests_forbidden(player):
    assert requests.get(f"{BASE_URL}/admin/ad-requests", headers=player).status_code == 403
    assert requests.get(f"{BASE_URL}/admin/ad-requests").status_code == 401


# --- ad with package → report ---
def test_ad_with_package_report(owner):
    pkgs = requests.get(f"{BASE_URL}/ad-packages").json()
    p = pkgs[0]
    r = requests.post(f"{BASE_URL}/admin/ads", headers=owner, json={
        "advertiser": "TEST_adv", "image": "https://example.com/a.jpg", "title": "TEST_ad", "placement": "home",
        "starts_on": "2026-12-01", "ends_on": "2026-12-08", "price": p["price"], "package_id": p["id"],
        "package_name": p["name"], "expected_views": 777})
    assert r.status_code == 200, r.text
    aid = r.json()["id"]
    CREATED["ads"].append(aid)
    rep = requests.get(f"{BASE_URL}/admin/ads/{aid}/report", headers=owner).json()
    assert rep["package_name"] == p["name"] and rep["expected_views"] == 777 and rep["impressions"] == 0


def test_zz_cleanup(owner):
    for pid in CREATED["packages"]:
        requests.delete(f"{BASE_URL}/admin/ad-packages/{pid}", headers=owner)
    for aid in CREATED["ads"]:
        requests.delete(f"{BASE_URL}/admin/ads/{aid}", headers=owner)
    left = [x for x in requests.get(f"{BASE_URL}/admin/ad-packages", headers=owner).json() if x["id"] in CREATED["packages"]]
    assert not left
