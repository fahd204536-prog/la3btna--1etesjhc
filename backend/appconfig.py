"""Launch safety: remote app config (forced update, maintenance) and crash reports from the app.

- GET /api/app/config is public and read on every app start. The owner edits it from the admin panel, so an
  old app version can be told to update, or the whole app put in maintenance, without a new build.
- POST /api/client-errors receives JavaScript crashes from the app (no third-party crash service needed);
  the owner sees them grouped in the admin panel. Kept 14 days.
"""
import hashlib
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

import security
from server import INDEXES, CurrentUser, db

router = APIRouter(prefix="/api")

INDEXES.update({"client_errors": [IndexModel([("at", ASCENDING)], name="ttl", expireAfterSeconds=14 * 86400),
                                  IndexModel([("fingerprint", ASCENDING)], name="fingerprint")]})
security.RATE_LIMITS.setdefault("client_error_ip", (30, 3600))

VERSION = re.compile(r"^\d{1,3}(\.\d{1,3}){0,2}$")
DEFAULTS = {"min_version": "1.0.0", "latest_version": "1.0.0", "maintenance": False,
            "maintenance_message": "نجري تحديثات على لعبتنا، نرجع لكم قريباً",
            "maintenance_message_en": "Leabatna is under maintenance, we'll be back soon",
            "ios_url": "", "android_url": "https://play.google.com/store/apps/details?id=com.le3batna.app"}


def version_tuple(v: str) -> tuple:
    parts = [int(x) for x in (v or "0").split(".")[:3]]
    return tuple(parts + [0] * (3 - len(parts)))


async def current() -> dict:
    doc = await db.settings.find_one({"key": "app_config"}) or {}
    return {k: doc.get(k, d) for k, d in DEFAULTS.items()}


@router.get("/app/config")
async def app_config(version: str = "", lang: str = "ar"):
    c = await current()
    en = lang == "en"
    out = {"min_version": c["min_version"], "latest_version": c["latest_version"], "maintenance": c["maintenance"],
           "maintenance_message": c["maintenance_message_en" if en else "maintenance_message"],
           "ios_url": c["ios_url"], "android_url": c["android_url"]}
    if VERSION.match(version or ""):
        out["update_required"] = version_tuple(version) < version_tuple(c["min_version"])
        out["update_available"] = version_tuple(version) < version_tuple(c["latest_version"])
    return out


class AppConfigIn(BaseModel):
    min_version: str = Field(pattern=VERSION.pattern)
    latest_version: str = Field(pattern=VERSION.pattern)
    maintenance: bool = False
    maintenance_message: str = Field(DEFAULTS["maintenance_message"], max_length=300)
    maintenance_message_en: str = Field(DEFAULTS["maintenance_message_en"], max_length=300)
    ios_url: str = Field("", max_length=300, pattern=r"^(https://[^\s]+)?$")
    android_url: str = Field("", max_length=300, pattern=r"^(https://[^\s]+)?$")


def require_owner(user):
    if user.role != "owner":
        raise HTTPException(403, "للمالك فقط")


@router.get("/admin/app-config")
async def get_app_config(user: CurrentUser):
    require_owner(user)
    return await current()


@router.put("/admin/app-config")
async def put_app_config(body: AppConfigIn, user: CurrentUser):
    require_owner(user)
    if version_tuple(body.min_version) > version_tuple(body.latest_version):
        raise HTTPException(400, "أقل إصدار مسموح لازم يكون أصغر من أو يساوي آخر إصدار")
    await db.settings.update_one({"key": "app_config"}, {"$set": body.model_dump()}, upsert=True)
    return await current()


class ClientErrorIn(BaseModel):
    message: str = Field(max_length=2000)
    stack: str = Field("", max_length=8000)
    screen: str = Field("", max_length=200)
    fatal: bool = False
    app_version: str = Field("", max_length=40)
    platform: str = Field("", max_length=20)
    user_id: Optional[str] = Field(None, max_length=40)


@router.post("/client-errors")
async def report_client_error(body: ClientErrorIn, request: Request):
    await security.rate_limit("client_error_ip", security.client_ip(request))
    first_frame = next((ln.strip() for ln in body.stack.splitlines() if ln.strip()), "")
    fingerprint = hashlib.sha1(f"{body.message[:200]}|{first_frame[:200]}".encode()).hexdigest()[:16]
    await db.client_errors.insert_one({**body.model_dump(), "fingerprint": fingerprint, "at": datetime.now(timezone.utc)})
    return {"ok": True}


@router.get("/admin/client-errors")
async def list_client_errors(user: CurrentUser):
    require_owner(user)
    groups: dict = {}
    async for e in db.client_errors.find({}, {"stack": 0}).sort("at", -1).limit(2000):
        g = groups.get(e["fingerprint"])
        if not g:
            g = groups[e["fingerprint"]] = {"fingerprint": e["fingerprint"], "message": e["message"], "screen": e.get("screen", ""),
                                            "count": 0, "fatal": 0, "last_at": e["at"].isoformat(), "versions": set(), "platforms": set(), "users": set()}
        g["count"] += 1
        g["fatal"] += 1 if e.get("fatal") else 0
        g["versions"].add(e.get("app_version") or "?")
        g["platforms"].add(e.get("platform") or "?")
        if e.get("user_id"):
            g["users"].add(e["user_id"])
    out = sorted(groups.values(), key=lambda g: (-g["count"], g["last_at"]))
    for g in out:
        g["versions"], g["platforms"], g["users"] = sorted(g["versions"]), sorted(g["platforms"]), len(g["users"])
    return out[:100]


@router.get("/admin/client-errors/{fingerprint}")
async def client_error_sample(fingerprint: str, user: CurrentUser):
    require_owner(user)
    e = await db.client_errors.find_one({"fingerprint": fingerprint}, sort=[("at", -1)])
    if not e:
        raise HTTPException(404, "غير موجود")
    e.pop("_id")
    e["at"] = e["at"].isoformat()
    return e
