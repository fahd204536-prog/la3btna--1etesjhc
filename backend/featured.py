"""Phase 5 (part): match reminders, featured venues (+ monthly per-player fee owed by the venue) and featured women's events."""
import asyncio
import re
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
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
        start = datetime.fromisoformat(d["starts_at"])
        when = start.astimezone(KSA).strftime("%H:%M")
        title = "مباراتك بعد ساعة — لا تتأخر ⏰" if (start - now).total_seconds() >= 55 * 60 else "مباراتك قريباً — لا تتأخر ⏰"
        place = d.get("district") or d.get("city") or ""
        for uid in set(d["participants"]) | {d["organizer_id"]}:
            await notify(uid, "reminder", title, f"«{d['title']}» الساعة {when}" + (f" • {place}" if place else ""), str(d["_id"]))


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
    out = []
    async for m in db.venue_fees.aggregate(pipe):
        amount = round(m["amount"], 2)
        paid_amount = round(paid.get(m["_id"], {}).get("paid_amount", 0), 2)  # fees added after a payment stay owed
        out.append({"month": m["_id"], "amount": amount, "players": m["players"], "paid_amount": paid_amount, "remaining": round(max(amount - paid_amount, 0), 2),
                    "paid": paid_amount >= amount - 0.001, "paid_at": paid.get(m["_id"], {}).get("paid_at")})
    return out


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
    agg = [d async for d in db.venue_fees.aggregate([{"$match": {"venue_id": vid, "month": month}}, {"$group": {"_id": None, "s": {"$sum": "$amount"}}}])]
    amount = round(agg[0]["s"], 2) if agg else 0
    if amount <= 0:
        raise HTTPException(400, "لا توجد مستحقات لهذا الشهر")
    await db.venue_fee_months.update_one({"venue_id": vid, "month": month}, {"$set": {"paid": True, "paid_amount": amount, "paid_at": now_iso()}}, upsert=True)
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
    pk = {**DEFAULT_PACKAGES, **(cfg.get("featured_packages") or {})}
    return {"featured_fee": cfg.get("featured_fee", 0.5), "packages": pk, "venues": venues_,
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


# ---------- Featured packages (باقات التمييز): the venue buys placement itself via Stripe ----------
DEFAULT_PACKAGES = {"7": 50.0, "30": 150.0, "90": 350.0}


async def packages() -> dict:
    return {**DEFAULT_PACKAGES, **((await app_settings()).get("featured_packages") or {})}


@router.get("/manage/venue/featured-packages")
async def venue_packages(user: CurrentUser):
    import venues  # noqa: PLC0415
    v = await venues.my_venue(user)
    doc = await db.venues.find_one({"_id": ObjectId(v.id)})
    hist = await db.featured_purchases.find({"venue_id": v.id, "status": "paid"}).sort("paid_at", -1).to_list(20)
    return {"packages": [{"days": int(k), "price": p} for k, p in sorted((await packages()).items(), key=lambda x: int(x[0]))],
            "is_featured": is_featured(doc), "featured_until": doc.get("featured_until"),
            "history": [{"days": h["days"], "price": h["price"], "paid_at": h["paid_at"]} for h in hist]}


class BuyIn(BaseModel):
    days: int
    return_url: Optional[str] = None


@router.post("/manage/venue/featured-packages/buy")
async def buy_package(body: BuyIn, request: Request, user: CurrentUser):
    import venues  # noqa: PLC0415
    v = await venues.my_venue(user)
    price = (await packages()).get(str(body.days))
    if not price:
        raise HTTPException(400, "الباقة غير موجودة")
    res = await db.featured_purchases.insert_one({"venue_id": v.id, "partner_id": v.partner_id, "user_id": user.id, "days": body.days, "price": float(price),
                                                  "status": "pending", "created_at": now_iso()})
    pid = str(res.inserted_id)
    session = await store.start_checkout(request, price, body.return_url, "featured", pid, user.id)
    await db.featured_purchases.update_one({"_id": res.inserted_id}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "featured", pid, user.id, price)
    return {"purchase": {"id": pid, "price": price}, "checkout_url": session.url, "session_id": session.session_id}


async def on_featured_paid(tx: dict):
    p = await db.featured_purchases.find_one_and_update({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    if not p:
        return
    v = await db.venues.find_one({"_id": ObjectId(p["venue_id"])})
    now = datetime.now(timezone.utc)
    active = is_featured(v)
    base = datetime.fromisoformat(v["featured_until"]) if active else now  # extend the current period, else start now
    upd = {"featured_until": (base + timedelta(days=p["days"])).isoformat()}
    if not active:
        upd["featured_from"] = now.isoformat()
    await db.venues.update_one({"_id": v["_id"]}, {"$set": upd})
    await notify(v["owner_user_id"], "venue_booking", "تم تفعيل باقة التمييز", f"ملعبك مميز حتى {upd['featured_until'][:10]}", None)


async def on_featured_expired(tx: dict):
    await db.featured_purchases.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "expired"}})


store.PAID_HANDLERS["featured"] = on_featured_paid
store.EXPIRE_HANDLERS["featured"] = on_featured_expired


class PackagesIn(BaseModel):
    p7: float = Field(gt=0, le=100000)
    p30: float = Field(gt=0, le=100000)
    p90: float = Field(gt=0, le=100000)


@router.put("/admin/featured-packages")
async def set_packages(body: PackagesIn, user: CurrentUser):
    store.require_owner(user)
    await db.settings.update_one({"key": "app"}, {"$set": {"featured_packages": {"7": body.p7, "30": body.p30, "90": body.p90}}}, upsert=True)
    return {"ok": True}
