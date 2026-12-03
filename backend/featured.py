"""Phase 5 (part): match reminders, featured venues (+ monthly per-player fee owed by the venue) and featured women's events."""
import asyncio
import re
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel
from pymongo.errors import DuplicateKeyError

import store
from server import INDEXES, Activity, CurrentUser, activity_out, app_settings, db, notify, now_iso, oid

router = APIRouter(prefix="/api")
KSA = timezone(timedelta(hours=3))
log = logging.getLogger(__name__)

INDEXES.update({
    "venue_fees": [IndexModel([("booking_id", ASCENDING), ("user_id", ASCENDING)], name="once", unique=True),
                   IndexModel([("venue_id", ASCENDING), ("month", ASCENDING)], name="venue_month")],
    "venue_fee_months": [IndexModel([("venue_id", ASCENDING), ("month", ASCENDING)], name="venue_month", unique=True)],
})


# ---------- A) Match reminder (in-app, T-60 min) ----------
async def send_due_reminders():
    now = datetime.now(timezone.utc)
    q = {"status": "confirmed", "starts_at": {"$gt": now.isoformat(), "$lte": (now + timedelta(minutes=60)).isoformat()}}
    async for d in db.activities.find(q):
        if d.get("reminded_for") == d["starts_at"]:
            continue
        # claim atomically so each (activity, time) is reminded once even with several workers
        r = await db.activities.update_one({"_id": d["_id"], "reminded_for": {"$ne": d["starts_at"]}}, {"$set": {"reminded_for": d["starts_at"]}})
        if not r.modified_count:
            continue
        when = datetime.fromisoformat(d["starts_at"]).astimezone(KSA).strftime("%H:%M")
        place = d.get("district") or d.get("city") or ""
        for uid in set(d["participants"]) | {d["organizer_id"]}:
            await notify(uid, "reminder", "مباراتك بعد ساعة — لا تتأخر ⏰", f"«{d['title']}» الساعة {when}" + (f" • {place}" if place else ""), str(d["_id"]))


async def reminder_loop():
    while True:
        try:
            await send_due_reminders()
        except Exception as exc:  # keep the loop alive
            log.error("reminder loop: %s", exc)
        await asyncio.sleep(60)


# ---------- D) Featured venue ----------
def is_featured(v: dict, at: Optional[str] = None) -> bool:
    at = at or now_iso()
    return bool(v.get("featured_until") and (v.get("featured_from") or "") <= at <= v["featured_until"])


async def accrue(venue_id: str, booking_id: str, user_id: str):
    """While a venue is featured it owes the owner a fee per player per booking (not per hour)."""
    v = await db.venues.find_one({"_id": ObjectId(venue_id)})
    if not v or not is_featured(v):
        return
    fee = float((await app_settings()).get("featured_fee", 0.5))
    if fee <= 0:
        return
    try:
        await db.venue_fees.insert_one({"venue_id": venue_id, "partner_id": v["partner_id"], "booking_id": booking_id, "user_id": user_id,
                                        "amount": fee, "month": datetime.now(KSA).strftime("%Y-%m"), "created_at": now_iso()})
    except DuplicateKeyError:
        pass


async def months_for(venue_id: str) -> list:
    pipe = [{"$match": {"venue_id": venue_id}}, {"$group": {"_id": "$month", "amount": {"$sum": "$amount"}, "players": {"$sum": 1}}}, {"$sort": {"_id": -1}}]
    paid = {m["month"]: m async for m in db.venue_fee_months.find({"venue_id": venue_id})}
    return [{"month": m["_id"], "amount": round(m["amount"], 2), "players": m["players"], "paid": bool(paid.get(m["_id"], {}).get("paid")),
             "paid_at": paid.get(m["_id"], {}).get("paid_at")} async for m in db.venue_fees.aggregate(pipe)]


@router.get("/manage/venue/owed")
async def venue_owed(user: CurrentUser):
    import venues  # noqa: PLC0415
    v = await venues.my_venue(user)
    doc = await db.venues.find_one({"_id": ObjectId(v.id)})
    return {"is_featured": is_featured(doc), "featured_until": doc.get("featured_until"), "months": await months_for(v.id)}


class FeaturedIn(BaseModel):
    days: Optional[int] = Field(None, ge=0, le=365)  # 0 = remove, None = keep dates
    women: Optional[bool] = None


@router.put("/admin/venues/{vid}/featured")
async def set_featured(vid: str, body: FeaturedIn, user: CurrentUser):
    store.require_owner(user)
    now = datetime.now(timezone.utc)
    upd: dict = {}
    if body.days is not None:
        upd = {"featured_from": now.isoformat(), "featured_until": (now + timedelta(days=body.days)).isoformat()} if body.days else {"featured_from": None, "featured_until": None}
    if body.women is not None:
        upd["featured_women"] = body.women
    if not upd:
        raise HTTPException(400, "لا يوجد تعديل")
    res = await db.venues.update_one({"_id": oid(vid)}, {"$set": upd})
    if not res.matched_count:
        raise HTTPException(404, "الملعب غير موجود")
    return {"ok": True}


@router.post("/admin/venues/{vid}/owed/{month}/paid")
async def mark_month_paid(vid: str, month: str, user: CurrentUser):
    store.require_owner(user)
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(400, "صيغة الشهر غير صحيحة")
    if not await db.venues.find_one({"_id": oid(vid)}, {"_id": 1}):
        raise HTTPException(404, "الملعب غير موجود")
    await db.venue_fee_months.update_one({"venue_id": vid, "month": month}, {"$set": {"paid": True, "paid_at": now_iso()}}, upsert=True)
    v = await db.venues.find_one({"_id": oid(vid)}, {"owner_user_id": 1})
    if v:
        await notify(v["owner_user_id"], "venue_booking", "تم تسجيل السداد", f"سجّلت لعبتنا سداد مستحقات شهر {month}", None)
    return {"ok": True}


class WomenIn(BaseModel):
    on: bool


@router.put("/admin/activities/{aid}/featured-women")
async def feature_women_activity(aid: str, body: WomenIn, user: CurrentUser):
    store.require_owner(user)
    doc = await db.activities.find_one({"_id": oid(aid)})
    if not doc or doc.get("audience") != "women":
        raise HTTPException(400, "يمكن تمييز الفعاليات النسائية فقط")
    await db.activities.update_one({"_id": doc["_id"]}, {"$set": {"featured_women": body.on}})
    return {"ok": True}


@router.get("/admin/featured")
async def admin_featured(user: CurrentUser):
    store.require_owner(user)
    venues_ = [{"id": str(v["_id"]), "name": v["name"], "city": v["city"], "is_featured": is_featured(v), "featured_until": v.get("featured_until"),
                "featured_women": v.get("featured_women", False), "months": await months_for(str(v["_id"]))}
               async for v in db.venues.find().sort("created_at", 1)]
    acts = await db.activities.find({"audience": "women", "starts_at": {"$gt": now_iso()}}).sort("starts_at", 1).to_list(200)
    cfg = await app_settings()
    return {"featured_fee": cfg.get("featured_fee", 0.5), "venues": venues_,
            "women_activities": [{"id": str(a["_id"]), "title": a["title"], "city": a["city"], "starts_at": a["starts_at"], "featured_women": a.get("featured_women", False)} for a in acts]}


class FeeIn(BaseModel):
    featured_fee: float = Field(ge=0, le=100)


@router.put("/admin/featured-fee")
async def set_featured_fee(body: FeeIn, user: CurrentUser):
    store.require_owner(user)
    await db.settings.update_one({"key": "app"}, {"$set": {"featured_fee": body.featured_fee}}, upsert=True)
    return {"ok": True}


# ---------- E) Featured women's events (female users only) ----------
@router.get("/featured/women")
async def featured_women(user: CurrentUser):
    if user.gender != "female":
        return {"activities": [], "venues": []}
    acts = await db.activities.find({"featured_women": True, "audience": "women", "starts_at": {"$gt": now_iso()}}).sort("starts_at", 1).to_list(20)
    vens = await db.venues.find({"featured_women": True, "active": True}).to_list(20)
    return {"activities": [activity_out(Activity.from_mongo(a)) for a in acts],
            "venues": [{"id": str(v["_id"]), "name": v["name"], "city": v["city"], "image": v.get("cover") or (v.get("photos") or [""])[0]} for v in vens]}


async def seed_featured():
    """Demo: venue featured for 30 days (+ women flag) and two women's activities featured — only once."""
    v = await db.venues.find_one({"is_demo": True, "featured_seeded": {"$ne": True}})
    if v:
        now = datetime.now(timezone.utc)
        await db.venues.update_one({"_id": v["_id"]}, {"$set": {"featured_from": now.isoformat(), "featured_until": (now + timedelta(days=30)).isoformat(),
                                                               "featured_women": True, "featured_seeded": True}})
        async for a in db.activities.find({"seed": True, "audience": "women"}).limit(2):
            await db.activities.update_one({"_id": a["_id"]}, {"$set": {"featured_women": True}})
