"""Phase 6c — player levels, ads (إعلانات) with tracking & reports, referrals («شارك واربح»)."""
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

import store
from server import INDEXES, LEVELS, BaseDocument, CurrentUser, User, app_settings, db, me_out, notify, now_iso, oid

router = APIRouter(prefix="/api")
KSA = timezone(timedelta(hours=3))
INDEXES.update({"ad_views": [IndexModel([("ad_id", ASCENDING), ("user_id", ASCENDING), ("day", ASCENDING)], unique=True, name="ad_user_day")]})


# ---------- Levels ----------
class LevelsIn(BaseModel):
    levels: Dict[str, Literal["beginner", "amateur", "intermediate", "advanced", "pro"]]


@router.put("/me/levels")
async def set_levels(body: LevelsIn, user: CurrentUser):
    keys = {g["key"] async for g in db.games.find({}, {"key": 1})}
    if set(body.levels) - keys:
        raise HTTPException(400, "لعبة غير معروفة")
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"levels": body.levels}})
    return await me_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))


# ---------- Ads ----------
class Ad(BaseDocument):
    advertiser: str
    phone: str = ""
    image: str
    title: str
    text: str = ""
    action: Literal["link", "call", "whatsapp", "none"] = "none"
    target: str = ""  # URL or phone
    placement: Literal["home", "feed", "store", "academies"]
    regions: List[str] = []
    cities: List[str] = []
    gender: Literal["all", "male", "female"] = "all"
    games: List[str] = []
    starts_on: str  # YYYY-MM-DD (KSA)
    ends_on: str
    price: float = 0
    paid: bool = False
    paid_at: Optional[str] = None
    package_id: Optional[str] = None
    package_name: str = ""
    expected_views: Optional[int] = None
    created_at: str = Field(default_factory=now_iso)


class AdIn(BaseModel):
    advertiser: str = Field(min_length=2, max_length=80)
    phone: str = Field("", max_length=20)
    image: str = Field(min_length=3)
    title: str = Field(min_length=2, max_length=80)
    text: str = Field("", max_length=200)
    action: Literal["link", "call", "whatsapp", "none"] = "none"
    target: str = Field("", max_length=300)
    placement: Literal["home", "feed", "store", "academies"]
    regions: List[str] = []
    cities: List[str] = []
    gender: Literal["all", "male", "female"] = "all"
    games: List[str] = []
    starts_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    ends_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    price: float = Field(0, ge=0, le=1000000)
    paid: bool = False
    package_id: Optional[str] = None
    package_name: str = Field("", max_length=80)
    expected_views: Optional[int] = Field(None, ge=0)


def today() -> str:
    return datetime.now(KSA).strftime("%Y-%m-%d")


async def _save(body: AdIn, prev: Optional[dict]) -> dict:
    if body.starts_on > body.ends_on:
        raise HTTPException(400, "تاريخ البداية بعد النهاية")
    if body.action != "none" and not body.target.strip():
        raise HTTPException(400, "أدخل الرابط أو رقم الجوال للإجراء")
    if body.action == "link" and not body.target.startswith("https://"):
        raise HTTPException(400, "الرابط يجب أن يبدأ بـ https://")
    data = body.model_dump()
    data["paid_at"] = (prev or {}).get("paid_at") if body.paid else None
    if body.paid and not data["paid_at"]:
        data["paid_at"] = now_iso()
    return data


@router.get("/admin/ads")
async def admin_ads(user: CurrentUser):
    store.require_owner(user)
    out = []
    async for d in db.ads.find().sort("created_at", -1):
        a = Ad.from_mongo(d).model_dump()
        a["impressions"] = await db.ad_views.count_documents({"ad_id": a["id"]})
        a["clicks"] = await db.ad_clicks.count_documents({"ad_id": a["id"]})
        a["active"] = a["starts_on"] <= today() <= a["ends_on"]
        out.append(a)
    return out


@router.post("/admin/ads")
async def create_ad(body: AdIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.ads.insert_one({**await _save(body, None), "created_at": now_iso()})
    return {"id": str(res.inserted_id)}


@router.put("/admin/ads/{aid}")
async def update_ad(aid: str, body: AdIn, user: CurrentUser):
    store.require_owner(user)
    prev = await db.ads.find_one({"_id": oid(aid)})
    if not prev:
        raise HTTPException(404, "الإعلان غير موجود")
    await db.ads.update_one({"_id": prev["_id"]}, {"$set": await _save(body, prev)})
    return {"ok": True}


@router.delete("/admin/ads/{aid}")
async def delete_ad(aid: str, user: CurrentUser):
    store.require_owner(user)
    if not (await db.ads.delete_one({"_id": oid(aid)})).deleted_count:
        raise HTTPException(404, "الإعلان غير موجود")
    await db.ad_views.delete_many({"ad_id": aid})
    await db.ad_clicks.delete_many({"ad_id": aid})
    return {"ok": True}


@router.get("/ads")
async def ads_for(user: CurrentUser, placement: str, region: str = "", city: str = "", game: str = ""):
    t = today()
    q: dict = {"placement": placement, "starts_on": {"$lte": t}, "ends_on": {"$gte": t}, "gender": {"$in": ["all", user.gender or "all"]}}
    out = []
    async for d in db.ads.find(q):
        if d.get("regions") and region not in d["regions"]:  # region-targeted ads need a matching selected region
            continue
        if d.get("cities") and city and city not in d["cities"]:
            continue
        if d.get("games") and game and game not in d["games"]:
            continue
        a = Ad.from_mongo(d).model_dump()
        out.append({k: a[k] for k in ("id", "advertiser", "image", "title", "text", "action", "target", "placement")})
    return out


@router.post("/ads/{aid}/impression")
async def ad_impression(aid: str, user: CurrentUser):
    if not await db.ads.find_one({"_id": oid(aid)}, {"_id": 1}):
        raise HTTPException(404, "الإعلان غير موجود")
    try:  # once per user per ad per day
        await db.ad_views.insert_one({"ad_id": aid, "user_id": user.id, "day": today(), "at": now_iso()})
    except Exception:
        pass
    return {"ok": True}


@router.post("/ads/{aid}/click")
async def ad_click(aid: str, user: CurrentUser):
    if not await db.ads.find_one({"_id": oid(aid)}, {"_id": 1}):
        raise HTTPException(404, "الإعلان غير موجود")
    await db.ad_clicks.insert_one({"ad_id": aid, "user_id": user.id, "day": today(), "at": now_iso()})
    return {"ok": True}


@router.get("/admin/ads/{aid}/report")
async def ad_report(aid: str, user: CurrentUser):
    store.require_owner(user)
    d = await db.ads.find_one({"_id": oid(aid)})
    if not d:
        raise HTTPException(404, "الإعلان غير موجود")
    imps = await db.ad_views.count_documents({"ad_id": aid})
    clicks = await db.ad_clicks.count_documents({"ad_id": aid})
    uniq = len(await db.ad_views.distinct("user_id", {"ad_id": aid}))
    days: dict = {}
    async for v in db.ad_views.aggregate([{"$match": {"ad_id": aid}}, {"$group": {"_id": "$day", "n": {"$sum": 1}}}]):
        days.setdefault(v["_id"], {"day": v["_id"], "impressions": 0, "clicks": 0})["impressions"] = v["n"]
    async for v in db.ad_clicks.aggregate([{"$match": {"ad_id": aid}}, {"$group": {"_id": "$day", "n": {"$sum": 1}}}]):
        days.setdefault(v["_id"], {"day": v["_id"], "impressions": 0, "clicks": 0})["clicks"] = v["n"]
    a = Ad.from_mongo(d)
    return {"ad": a.model_dump(), "package_name": a.package_name, "expected_views": a.expected_views, "impressions": imps, "unique_users": uniq, "clicks": clicks,
            "ctr": round(clicks * 100 / imps, 1) if imps else 0, "by_day": sorted(days.values(), key=lambda x: x["day"])}


# ---------- Referrals («شارك واربح») ----------
async def reward_amount() -> float:
    return float((await app_settings()).get("referral_reward", 0.5))


async def reward_referral(new_user: dict):
    """Called once the referred account is verified: credit the referrer (one reward per new account)."""
    ref_id = new_user.get("referred_by")
    if not ref_id or ref_id == str(new_user["_id"]):
        return
    r = await db.users.update_one({"_id": new_user["_id"], "referral_rewarded": {"$ne": True}}, {"$set": {"referral_rewarded": True}})
    if not r.modified_count:
        return
    amt = await reward_amount()
    await db.users.update_one({"_id": ObjectId(ref_id)}, {"$inc": {"credit": amt, "referral_count": 1, "referral_earned": amt}})
    await db.fee_ledger.insert_one({"user_id": ref_id, "kind": "referral", "amount": amt, "reason": f"دعوة {new_user['name']}",
                                    "credit_added": amt, "ref_id": str(new_user["_id"]), "created_at": now_iso()})
    await notify(ref_id, "dues", "انضم صديقك — ربحت رصيد 🎉", f"انضم {new_user['name']} عبر دعوتك، وأضفنا {amt:g} ريال لرصيدك", None)


@router.get("/me/referrals")
async def my_referrals(user: CurrentUser):
    u = await db.users.find_one({"_id": ObjectId(user.id)})
    return {"code": u.get("ref_code"), "count": u.get("referral_count", 0), "earned": round(u.get("referral_earned", 0), 2),
            "pending": await db.users.count_documents({"referred_by": user.id, "referral_rewarded": {"$ne": True}}), "reward": await reward_amount()}


class RewardIn(BaseModel):
    amount: float = Field(ge=0, le=100)


@router.get("/admin/referral-reward")
async def get_reward(user: CurrentUser):
    store.require_owner(user)
    return {"amount": await reward_amount()}


@router.put("/admin/referral-reward")
async def set_reward(body: RewardIn, user: CurrentUser):
    store.require_owner(user)
    await db.settings.update_one({"key": "app"}, {"$set": {"referral_reward": body.amount}}, upsert=True)
    return {"ok": True}


__all__ = ["router", "reward_referral", "LEVELS"]
