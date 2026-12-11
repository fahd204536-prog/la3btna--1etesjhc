# Offline tests for place autocomplete (our venues/academies by name), on an in-memory MongoDB (mongomock-motor).
# Run: cd backend && pytest tests/test_places.py -n 0
import asyncio
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

for k, v in {"MONGO_URL": "mongodb://localhost:27017", "DB_NAME": "unit_test", "JWT_SECRET": "unit-test-secret"}.items():
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402
import places  # noqa: E402

USER = SimpleNamespace(id="u1", role="user")


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    monkeypatch.setattr(places, "GOOGLE_KEY", "")
    return mock


async def seed(db):
    await db.venues.insert_many([
        {"name": "ملاعب الأمانة الرياضية", "city": "الرياض", "district": "النرجس", "lat": 24.85, "lng": 46.65, "active": True, "sports": ["football"]},
        {"name": "نادي أمانة بادل", "city": "جدة", "district": "الشاطئ", "lat": 21.60, "lng": 39.11, "active": True, "sports": ["padel"]},
        {"name": "ملعب مغلق أمانة", "city": "الرياض", "district": "", "lat": 24.7, "lng": 46.7, "active": False, "sports": ["football"]},
        {"name": "ملعب الصقر", "city": "الدمام", "district": "الفيصلية", "lat": 26.4, "lng": 50.1, "active": True, "sports": ["football"]},
    ])
    await db.academies.insert_one({"name": "أكاديمية النخبة", "city": "الرياض", "district": "الملقا", "lat": 24.8, "lng": 46.6})


def test_normalize_and_pattern():
    assert places.normalize(" أَمانة  ") == "امانه"
    import re
    rx = re.compile(places.name_pattern("امانه"), re.I)
    assert rx.search("ملاعب الأمانة") and rx.search("نادي آمانه") and not rx.search("ملعب الصقر")


def test_suggest_matches_spelling_variants_and_skips_inactive(db):
    async def go():
        await seed(db)
        r = await places.suggest("امانه", USER)
        names = [i["name"] for i in r["items"]]
        assert r["provider"] == "osm" and "ملعب مغلق أمانة" not in names
        assert set(names) == {"ملاعب الأمانة الرياضية", "نادي أمانة بادل"}
        assert all(i["kind"] == "venue" and i["lat"] and i["lng"] for i in r["items"])
    run(go())


def test_suggest_sorts_by_distance_and_finds_districts_and_academies(db):
    async def go():
        await seed(db)
        near_jeddah = await places.suggest("أمانة", USER, lat=21.5, lng=39.2)
        assert near_jeddah["items"][0]["name"] == "نادي أمانة بادل" and near_jeddah["items"][0]["distance_km"] < 20
        assert [i["name"] for i in (await places.suggest("الفيصليه", USER))["items"]] == ["ملعب الصقر"]
        assert (await places.suggest("النخبة", USER))["items"][0]["kind"] == "academy"
        assert (await places.suggest("ا", USER))["items"] == []
    run(go())


def test_google_results_are_merged_when_key_set(db, monkeypatch):
    async def fake(q, lat, lng, lang, session):
        return [{"kind": "place", "id": "ChIJxxxxxxxxxx", "name": "حديقة الأمانة", "subtitle": "الرياض", "lat": None, "lng": None},
                {"kind": "place", "id": "ChIJyyyyyyyyyy", "name": "نادي أمانة بادل", "subtitle": "", "lat": None, "lng": None}]
    async def go():
        await seed(db)
        monkeypatch.setattr(places, "GOOGLE_KEY", "test")
        monkeypatch.setattr(places, "google_suggest", fake)
        r = await places.suggest("أمانة", USER)
        assert r["provider"] == "google"
        assert [i["kind"] for i in r["items"]] == ["venue", "venue", "place"]  # duplicate of our venue dropped
    run(go())


def test_details_needs_key_and_valid_id(db, monkeypatch):
    with pytest.raises(HTTPException) as e:
        run(places.details("ChIJxxxxxxxxxx", USER))
    assert e.value.status_code == 404
    monkeypatch.setattr(places, "GOOGLE_KEY", "test")
    with pytest.raises(HTTPException) as e:
        run(places.details("../../etc", USER))
    assert e.value.status_code == 400


def test_decode_polyline_google_example():
    # Example from Google's encoded polyline documentation.
    pts = places.decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
    assert pts == [{"lat": 38.5, "lng": -120.2}, {"lat": 40.7, "lng": -120.95}, {"lat": 43.252, "lng": -126.453}]


def test_route_without_key_is_a_straight_line(db):
    r = run(places.route(24.7, 46.6, 24.8, 46.7, USER))
    assert r["provider"] == "line" and len(r["points"]) == 2 and 14000 < r["distance_m"] < 16000
    with pytest.raises(HTTPException):
        run(places.route(124.7, 46.6, 24.8, 46.7, USER))


def test_route_with_google(db, monkeypatch):
    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return {"routes": [{"distanceMeters": 16100, "duration": "1260s", "polyline": {"encodedPolyline": "_p~iF~ps|U_ulLnnqC"}}]}

    class Client:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, json, headers):
            assert "computeRoutes" in url and headers["X-Goog-Api-Key"] == "test"
            return Resp()

    monkeypatch.setattr(places, "GOOGLE_KEY", "test")
    monkeypatch.setattr(places.httpx, "AsyncClient", Client)
    r = run(places.route(24.71, 46.61, 24.81, 46.71, USER))
    assert r["provider"] == "google" and r["duration_s"] == 1260 and r["distance_m"] == 16100 and len(r["points"]) == 2
