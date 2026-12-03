"""Phase 5.2 F — revenue & stats dashboard (real data only) + manual revenue entries («يدوي»)."""
import calendar
import re
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

import store
from server import CurrentUser, db, now_iso

router = APIRouter(prefix="/api")
KSA = timezone(timedelta(hours=3))
SOURCES = {"store": "عمولة المتجر", "confirm_fees": "رسوم الجدية", "featured_fees": "رسوم التمييز (لكل لاعب)",
           "featured_packages": "باقات التمييز", "academy_ads": "تمييز إعلانات الأكاديميات", "ads": "الإعلانات", "credit_bundles": "باقات الرصيد", "contracts": "رسوم العقود الشهرية", "other": "أخرى"}


def month_range(month: str) -> tuple[str, str]:
    y, m = map(int, month.split("-"))
    start = datetime(y, m, 1, tzinfo=KSA)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=KSA)
    return start.astimezone(timezone.utc).isoformat(), end.astimezone(timezone.utc).isoformat()


def prev_months(month: str, n: int) -> list[str]:
    y, m = map(int, month.split("-"))
    out = []
    for _ in range(n):
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return out[::-1]


async def total(coll, match: dict, field: str) -> float:
    r = [d async for d in coll.aggregate([{"$match": match}, {"$group": {"_id": None, "s": {"$sum": f"${field}"}}}])]
    return round(r[0]["s"], 2) if r else 0.0


async def group_count(coll, match: dict, field: str, limit: int = 5) -> list:
    pipe = [{"$match": match}, {"$group": {"_id": f"${field}", "n": {"$sum": 1}}}, {"$sort": {"n": -1}}, {"$limit": limit}]
    return [{"key": d["_id"] or "—", "count": d["n"]} async for d in coll.aggregate(pipe)]


@router.get("/admin/stats")
async def admin_stats(user: CurrentUser, month: str = ""):
    store.require_owner(user)
    month = month or datetime.now(KSA).strftime("%Y-%m")
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(400, "صيغة الشهر غير صحيحة")
    a, b = month_range(month)
    in_month = {"$gte": a, "$lt": b}
    last_day = f"{month}-{calendar.monthrange(*map(int, month.split('-')))[1]:02d}"

    contracts = 0.0
    async for p in db.partners.find({"status": "approved", "contract.monthly_fee": {"$gt": 0}}):
        if (p["contract"].get("start_date") or "") <= last_day:
            contracts += float(p["contract"]["monthly_fee"])
    manual = await db.revenue_entries.find({"month": month}).sort("created_at", -1).to_list(200)
    revenue = {
        "store": await total(db.orders, {"created_at": in_month, "status": {"$nin": ["pending_payment", "cancelled"]}}, "commission_total"),
        "confirm_fees": round(await total(db.fee_ledger, {"kind": "fee", "created_at": in_month}, "amount")
                              - await total(db.fee_ledger, {"kind": "refund", "created_at": in_month}, "amount"), 2),
        "featured_fees": await total(db.venue_fees, {"month": month}, "amount"),
        "featured_packages": await total(db.featured_purchases, {"status": "paid", "paid_at": in_month}, "price"),
        "academy_ads": await total(db.ann_feature_purchases, {"status": "paid", "paid_at": in_month}, "price"),
        "ads": await total(db.ads, {"paid": True, "paid_at": in_month}, "price"),
        "credit_bundles": await total(db.credit_purchases, {"status": "paid", "paid_at": in_month}, "amount"),
        "contracts": round(contracts, 2),
    }
    manual_by_source: dict = {}
    for e in manual:
        manual_by_source[e["source"]] = round(manual_by_source.get(e["source"], 0) + e["amount"], 2)
    sources = [{"key": k, "label": SOURCES[k], "amount": round(revenue.get(k, 0) + manual_by_source.get(k, 0), 2),
                "manual": manual_by_source.get(k, 0)} for k in SOURCES]
    grand = round(sum(x["amount"] for x in sources), 2)

    users_by_month = []
    for m in prev_months(month, 6):
        x, y = month_range(m)
        users_by_month.append({"month": m, "count": await db.users.count_documents({"created_at": {"$gte": x, "$lt": y}})})
    acts = {"created_at": in_month}
    decided = await db.join_requests.count_documents({"created_at": in_month, "status": {"$in": ["accepted", "rejected"]}})
    accepted = await db.join_requests.count_documents({"created_at": in_month, "status": "accepted"})
    part = [d async for d in db.activities.aggregate([{"$match": acts}, {"$group": {"_id": None, "s": {"$sum": {"$size": "$participants"}}}}])]
    games = {g["key"]: g["name"] async for g in db.games.find({}, {"key": 1, "name": 1})}
    top_games = await group_count(db.activities, acts, "game_key")
    for g in top_games:
        g["name"] = games.get(g["key"], g["key"])
    venue_types = list(store.VENUE_TYPES) + ["أكاديمية"]
    return {
        "month": month,
        "revenue": {"sources": sources, "total": grand, "collected_dues": await total(db.dues_payments, {"status": "paid", "paid_at": in_month}, "amount"),
                    "outstanding_dues": await total(db.users, {"dues": {"$gt": 0}}, "dues")},
        "manual_entries": [{"id": str(e["_id"]), "source": e["source"], "label": SOURCES[e["source"]], "amount": e["amount"], "reason": e["reason"],
                            "created_at": e["created_at"]} for e in manual],
        "users": {"total": await db.users.count_documents({}), "new": await db.users.count_documents({"created_at": in_month}),
                  "by_month": users_by_month,
                  "male": await db.users.count_documents({"gender": "male"}), "female": await db.users.count_documents({"gender": "female"})},
        "activities": {"created": await db.activities.count_documents(acts),
                       "confirmed": await db.activities.count_documents({**acts, "status": "confirmed"}),
                       "completed": await db.activities.count_documents({"starts_at": {"$gte": a, "$lt": min(b, now_iso())}, "status": "confirmed"}),
                       "cancelled": await db.activities.count_documents({**acts, "status": "cancelled"}),
                       "participants": part[0]["s"] if part else 0,
                       "acceptance_rate": round(accepted * 100 / decided) if decided else None},
        "referrals": {"count": await db.fee_ledger.count_documents({"kind": "referral", "created_at": in_month}),
                      "credit_given": await total(db.fee_ledger, {"kind": "referral", "created_at": in_month}, "amount")},
        "top_cities": await group_count(db.activities, {"city": {"$nin": ["", None]}}, "city"),
        "top_games": top_games,
        "partners": {"stores": await db.partners.count_documents({"status": "approved", "business_type": {"$nin": venue_types}}),
                     "venues": await db.venues.count_documents({}), "academies": await db.academies.count_documents({})},
    }


class EntryIn(BaseModel):
    month: str
    source: Literal["store", "confirm_fees", "featured_fees", "featured_packages", "academy_ads", "ads", "credit_bundles", "contracts", "other"]
    amount: float = Field(ge=-1000000, le=1000000)  # negative = correction
    reason: str = Field(min_length=3, max_length=300)

    @field_validator("month")
    @classmethod
    def check_month(cls, v: str) -> str:
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", v):
            raise ValueError("صيغة الشهر غير صحيحة")
        return v

    @field_validator("amount")
    @classmethod
    def non_zero(cls, v: float) -> float:
        if v == 0:
            raise ValueError("المبلغ لا يمكن أن يكون صفراً")
        return round(v, 2)


@router.post("/admin/revenue-entries")
async def add_entry(body: EntryIn, user: CurrentUser):
    store.require_owner(user)
    await db.revenue_entries.insert_one({**body.model_dump(), "by": user.name, "created_at": now_iso()})
    return {"ok": True}
