# Offline tests for remote app config (forced update / maintenance), crash reports and the generic 500 handler.
# Run: cd backend && pytest tests/test_appconfig.py -n 0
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
from pydantic import ValidationError  # noqa: E402

import server  # noqa: E402
import appconfig  # noqa: E402

OWNER = SimpleNamespace(id="o1", role="owner")
USER = SimpleNamespace(id="u1", role="user")
REQ = SimpleNamespace(headers={"x-forwarded-for": "1.2.3.4"}, client=None)


def run(coro):
    return asyncio.run(coro)


@pytest.fixture
def db(monkeypatch):
    real = server.db
    mock = AsyncMongoMockClient()["unit_test"]
    for mod in list(sys.modules.values()):
        if getattr(mod, "db", None) is real:
            monkeypatch.setattr(mod, "db", mock)
    return mock


def cfg(**kw):
    base = dict(min_version="1.0.0", latest_version="1.2.0", maintenance=False, ios_url="", android_url="https://play.google.com/x")
    return appconfig.AppConfigIn(**{**base, **kw})


def test_version_compare():
    assert appconfig.version_tuple("1.2") == (1, 2, 0)
    assert appconfig.version_tuple("1.10.0") > appconfig.version_tuple("1.9.9")


def test_forced_update_and_maintenance(db):
    async def go():
        r = await appconfig.app_config(version="1.0.0")
        assert r["update_required"] is False and r["maintenance"] is False
        await appconfig.put_app_config(cfg(min_version="1.1.0", latest_version="1.2.0", maintenance=True), OWNER)
        r = await appconfig.app_config(version="1.0.5")
        assert r["update_required"] and r["update_available"] and r["maintenance"]
        r = await appconfig.app_config(version="1.2.0", lang="en")
        assert not r["update_required"] and not r["update_available"] and "maintenance" in r["maintenance_message"]
        assert "update_required" not in await appconfig.app_config(version="garbage")
    run(go())


def test_config_edit_is_owner_only_and_validated(db):
    async def go():
        with pytest.raises(HTTPException) as e:
            await appconfig.put_app_config(cfg(), USER)
        assert e.value.status_code == 403
        with pytest.raises(HTTPException) as e:
            await appconfig.put_app_config(cfg(min_version="2.0.0", latest_version="1.0.0"), OWNER)
        assert e.value.status_code == 400
    run(go())
    with pytest.raises(ValidationError):
        cfg(min_version="1.0; drop")
    with pytest.raises(ValidationError):
        cfg(ios_url="javascript:alert(1)")


def test_client_errors_grouped_and_rate_limited(db):
    async def go():
        for i in range(3):
            await appconfig.report_client_error(appconfig.ClientErrorIn(message="TypeError: x is undefined", stack="at Foo (a.js:1)\nat Bar",
                                                                        fatal=i == 0, app_version="1.0.0", platform="android", user_id=f"u{i % 2}"), REQ)
        await appconfig.report_client_error(appconfig.ClientErrorIn(message="Other", platform="ios"), REQ)
        groups = await appconfig.list_client_errors(OWNER)
        assert [(g["message"], g["count"], g["fatal"], g["users"]) for g in groups] == [("TypeError: x is undefined", 3, 1, 2), ("Other", 1, 0, 0)]
        sample = await appconfig.client_error_sample(groups[0]["fingerprint"], OWNER)
        assert "Foo" in sample["stack"]
        with pytest.raises(HTTPException):
            await appconfig.list_client_errors(USER)
        limit, _ = appconfig.security.RATE_LIMITS["client_error_ip"]
        for _ in range(limit - 4):
            await appconfig.report_client_error(appconfig.ClientErrorIn(message="spam"), REQ)
        with pytest.raises(HTTPException) as e:
            await appconfig.report_client_error(appconfig.ClientErrorIn(message="spam"), REQ)
        assert e.value.status_code == 429
    run(go())


def test_unhandled_error_returns_json_without_traceback():
    from fastapi.testclient import TestClient

    async def boom():
        raise RuntimeError("secret internals")
    server.app.add_api_route("/api/_test_boom", boom)
    r = TestClient(server.app, raise_server_exceptions=False).get("/api/_test_boom")
    assert r.status_code == 500 and r.json()["detail"] and "secret" not in r.text
