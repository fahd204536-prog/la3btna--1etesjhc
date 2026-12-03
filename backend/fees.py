"""Booking confirmation fee (رسوم الجدية): a small per-player fee paid in-app to the app owner.

Each confirmation adds the fee to the player's dues (or is taken from prepaid credit). Paying charges
max(dues, Stripe minimum) and any excess becomes credit used automatically for future fees.
Players at/over the debt limit can't make venue bookings or join venue-linked activities.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from pymongo import ASCENDING, IndexModel

import store
from server import INDEXES, CurrentUser, app_settings, db, notify, now_iso

router = APIRouter(prefix="/api")
STRIPE_MIN = 2.0  # SAR — Stripe can't charge less

INDEXES.update({"fee_ledger": [IndexModel([("user_id", ASCENDING), ("created_at", ASCENDING)], name="user_time")],
                "dues_payments": [IndexModel([("user_id", ASCENDING)], name="user")]})


async def fee_settings() -> tuple[float, float]:
    cfg = await app_settings()
    return float(cfg.get("confirm_fee", 0.5)), float(cfg.get("debt_limit", 5))


async def check_debt(user_id: str):
    _, limit = await fee_settings()
    u = await db.users.find_one({"_id": ObjectId(user_id)}, {"dues": 1})
    dues = round((u or {}).get("dues", 0) or 0, 2)
    if dues >= limit:
        raise HTTPException(402, f"عليك مستحقات {dues:g} ريال (الحد {limit:g}) — ادفعها من «مستحقاتي» للمتابعة")


async def charge_fee(user_id: str, reason: str, ref_id: str) -> dict:
    """Adds the confirmation fee; uses credit first. Returns {"fee", "from_credit", "added_to_dues"}."""
    fee, _ = await fee_settings()
    if fee <= 0 or await db.fee_ledger.find_one({"user_id": user_id, "kind": "fee", "ref_id": ref_id, "refunded": {"$ne": True}}):
        return {"fee": 0, "from_credit": 0, "added_to_dues": 0}  # free, or already charged for this booking/activity
    u = await db.users.find_one({"_id": ObjectId(user_id)}, {"credit": 1})
    credit = round((u or {}).get("credit", 0) or 0, 2)
    use = min(credit, fee)
    add = round(fee - use, 2)
    await db.users.update_one({"_id": ObjectId(user_id)}, {"$inc": {"credit": -use, "dues": add}})
    await db.fee_ledger.insert_one({"user_id": user_id, "kind": "fee", "amount": fee, "from_credit": use, "to_dues": add,
                                    "reason": reason, "ref_id": ref_id, "created_at": now_iso()})
    return {"fee": fee, "from_credit": use, "added_to_dues": add}


async def refund_fees(ref_ids: list, reason: str):
    """Venue cancelled: give each affected player's fee back (off their dues first, the rest as credit)."""
    async for e in db.fee_ledger.find({"kind": "fee", "ref_id": {"$in": ref_ids}, "refunded": {"$ne": True}}):
        r = await db.fee_ledger.update_one({"_id": e["_id"], "refunded": {"$ne": True}}, {"$set": {"refunded": True}})
        if not r.modified_count:
            continue
        u = await db.users.find_one({"_id": ObjectId(e["user_id"])}, {"dues": 1})
        off = round(min((u or {}).get("dues", 0) or 0, e["amount"]), 2)
        back = round(e["amount"] - off, 2)
        await db.users.update_one({"_id": ObjectId(e["user_id"])}, {"$inc": {"dues": -off, "credit": back}})
        await db.fee_ledger.insert_one({"user_id": e["user_id"], "kind": "refund", "amount": e["amount"], "reason": reason, "settled": off,
                                        "credit_added": back, "ref_id": e["ref_id"], "created_at": now_iso()})
        await notify(e["user_id"], "dues", "أُعيدت رسوم الجدية", f"{reason} — أُعيد {e['amount']:g} ريال لك", None)


@router.get("/me/dues")
async def my_dues(user: CurrentUser):
    fee, limit = await fee_settings()
    u = await db.users.find_one({"_id": ObjectId(user.id)}, {"dues": 1, "credit": 1})
    dues, credit = round(u.get("dues", 0) or 0, 2), round(u.get("credit", 0) or 0, 2)
    hist = await db.fee_ledger.find({"user_id": user.id}).sort("created_at", -1).to_list(50)
    return {"dues": dues, "credit": credit, "fee": fee, "limit": limit, "blocked": dues >= limit, "min_charge": STRIPE_MIN,
            "pay_amount": round(max(dues, STRIPE_MIN), 2) if dues > 0 else 0,
            "history": [{"kind": h["kind"], "amount": h["amount"], "reason": h.get("reason", ""), "from_credit": h.get("from_credit", 0),
                         "to_dues": h.get("to_dues", 0), "credit_added": h.get("credit_added", 0), "created_at": h["created_at"]} for h in hist]}


class PayDuesIn(BaseModel):
    return_url: Optional[str] = None


@router.post("/me/dues/pay")
async def pay_dues(body: PayDuesIn, request: Request, user: CurrentUser):
    u = await db.users.find_one({"_id": ObjectId(user.id)}, {"dues": 1})
    dues = round(u.get("dues", 0) or 0, 2)
    if dues <= 0:
        raise HTTPException(400, "لا توجد مستحقات عليك")
    amount = round(max(dues, STRIPE_MIN), 2)
    # one open checkout per user: reuse it when the amount is unchanged, otherwise retire it (if it still gets paid it becomes credit)
    open_ = await db.dues_payments.find_one({"user_id": user.id, "status": "pending"}, sort=[("created_at", -1)])
    if open_ and open_.get("amount") == amount and open_.get("checkout_url") and open_["created_at"] > (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat():
        return {"payment": {"id": str(open_["_id"]), "amount": amount}, "checkout_url": open_["checkout_url"], "session_id": open_["session_id"]}
    await db.dues_payments.update_many({"user_id": user.id, "status": "pending"}, {"$set": {"status": "superseded"}})
    res = await db.dues_payments.insert_one({"user_id": user.id, "amount": amount, "status": "pending", "created_at": now_iso()})
    pid = str(res.inserted_id)
    session = await store.start_checkout(request, amount, body.return_url, "dues", pid, user.id)
    await db.dues_payments.update_one({"_id": res.inserted_id}, {"$set": {"session_id": session.session_id, "checkout_url": session.url}})
    await store.record_tx(session.session_id, "dues", pid, user.id, amount)
    return {"payment": {"id": pid, "amount": amount}, "checkout_url": session.url, "session_id": session.session_id}


async def on_dues_paid(tx: dict):
    p = await db.dues_payments.find_one_and_update({"_id": ObjectId(tx["ref_id"]), "status": {"$in": ["pending", "superseded"]}}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    if not p:
        return
    u = await db.users.find_one({"_id": ObjectId(p["user_id"])}, {"dues": 1})
    dues = round((u or {}).get("dues", 0) or 0, 2)
    settle = min(dues, p["amount"])
    extra = round(p["amount"] - settle, 2)
    await db.users.update_one({"_id": ObjectId(p["user_id"])}, {"$inc": {"dues": -settle, "credit": extra}})
    await db.fee_ledger.insert_one({"user_id": p["user_id"], "kind": "payment", "amount": p["amount"], "reason": "سداد المستحقات",
                                    "settled": settle, "credit_added": extra, "ref_id": str(p["_id"]), "created_at": now_iso()})
    await notify(p["user_id"], "dues", "تم سداد المستحقات", f"دفعت {p['amount']:g} ريال" + (f" — أُضيف {extra:g} ريال لرصيدك" if extra else ""), None)


async def on_dues_expired(tx: dict):
    await db.dues_payments.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "expired"}})


store.PAID_HANDLERS["dues"] = on_dues_paid
store.EXPIRE_HANDLERS["dues"] = on_dues_expired


@router.get("/admin/fees")
async def admin_fees(user: CurrentUser):
    store.require_owner(user)
    fee, limit = await fee_settings()
    paid = [d async for d in db.dues_payments.aggregate([{"$match": {"status": "paid"}}, {"$group": {"_id": None, "s": {"$sum": "$amount"}, "n": {"$sum": 1}}}])]
    owing = await db.users.find({"dues": {"$gt": 0}}, {"name": 1, "email": 1, "dues": 1, "credit": 1}).sort("dues", -1).to_list(500)
    credit = [d async for d in db.users.aggregate([{"$group": {"_id": None, "s": {"$sum": {"$ifNull": ["$credit", 0]}}}}])]
    return {"fee": fee, "limit": limit, "collected": round(paid[0]["s"], 2) if paid else 0, "payments": paid[0]["n"] if paid else 0,
            "outstanding": round(sum(u["dues"] for u in owing), 2), "credit_total": round(credit[0]["s"], 2) if credit else 0,
            "users": [{"id": str(u["_id"]), "name": u["name"], "email": u["email"], "dues": round(u["dues"], 2), "credit": round(u.get("credit", 0) or 0, 2),
                       "blocked": u["dues"] >= limit} for u in owing]}


# ---------- باقات الرصيد (fee credit bundles) ----------
from pydantic import Field  # noqa: E402

DEFAULT_BUNDLES = [("10 تأكيدات", "10 confirmations", 10, 4), ("25 تأكيداً", "25 confirmations", 25, 9), ("50 تأكيداً", "50 confirmations", 50, 16)]
INDEXES.update({"credit_purchases": [IndexModel([("user_id", ASCENDING)], name="user")]})


class BundleIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    name_en: str = Field("", max_length=60)
    confirmations: int = Field(ge=1, le=1000)
    price: float = Field(ge=STRIPE_MIN, le=10000)
    active: bool = True


async def _seed_bundles():
    cfg = await app_settings()
    if cfg.get("bundles_seeded"):
        return
    for name, en, n, price in DEFAULT_BUNDLES:
        await db.credit_bundles.insert_one({"name": name, "name_en": en, "confirmations": n, "price": price, "active": True, "created_at": now_iso()})
    await db.settings.update_one({"key": "app"}, {"$set": {"bundles_seeded": True}})


def bundle_out(b: dict, fee: float, lang: str = "ar") -> dict:
    value = round(b["confirmations"] * fee, 2)
    return {"id": str(b["_id"]), "name": b["name"], "name_en": b.get("name_en", ""),
            "label": (b.get("name_en") or b["name"]) if lang == "en" else b["name"], "confirmations": b["confirmations"],
            "price": b["price"], "active": b.get("active", True), "credit_value": value, "savings": round(max(value - b["price"], 0), 2)}


@router.get("/credit-bundles")
async def list_bundles(request: Request):
    await _seed_bundles()
    fee, _ = await fee_settings()
    lang = "en" if request.headers.get("accept-language", "").lower().startswith("en") else "ar"
    return [bundle_out(b, fee, lang) async for b in db.credit_bundles.find({"active": True}).sort("price", 1)]


@router.get("/admin/credit-bundles")
async def admin_bundles(user: CurrentUser):
    store.require_owner(user)
    await _seed_bundles()
    fee, _ = await fee_settings()
    sold = {d["_id"]: d for d in await db.credit_purchases.aggregate([{"$match": {"status": "paid"}}, {"$group": {"_id": "$bundle_id", "n": {"$sum": 1}, "s": {"$sum": "$amount"}}}]).to_list(100)}
    return [{**bundle_out(b, fee), "sold": sold.get(str(b["_id"]), {}).get("n", 0), "revenue": round(sold.get(str(b["_id"]), {}).get("s", 0), 2)}
            async for b in db.credit_bundles.find().sort("price", 1)]


@router.post("/admin/credit-bundles")
async def create_bundle(body: BundleIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.credit_bundles.insert_one({**body.model_dump(), "created_at": now_iso()})
    return {"id": str(res.inserted_id)}


@router.put("/admin/credit-bundles/{bid}")
async def update_bundle(bid: str, body: BundleIn, user: CurrentUser):
    store.require_owner(user)
    if not ObjectId.is_valid(bid) or not (await db.credit_bundles.update_one({"_id": ObjectId(bid)}, {"$set": body.model_dump()})).matched_count:
        raise HTTPException(404, "الباقة غير موجودة")
    return {"ok": True}


@router.delete("/admin/credit-bundles/{bid}")
async def delete_bundle(bid: str, user: CurrentUser):
    store.require_owner(user)
    if not ObjectId.is_valid(bid) or not (await db.credit_bundles.delete_one({"_id": ObjectId(bid)})).deleted_count:
        raise HTTPException(404, "الباقة غير موجودة")
    return {"ok": True}


class BuyBundleIn(BaseModel):
    bundle_id: str
    return_url: Optional[str] = None


@router.post("/me/credit/buy")
async def buy_bundle(body: BuyBundleIn, request: Request, user: CurrentUser):
    b = await db.credit_bundles.find_one({"_id": ObjectId(body.bundle_id), "active": True}) if ObjectId.is_valid(body.bundle_id) else None
    if not b:
        raise HTTPException(404, "الباقة غير موجودة")
    fee, _ = await fee_settings()
    res = await db.credit_purchases.insert_one({"user_id": user.id, "bundle_id": str(b["_id"]), "name": b["name"], "confirmations": b["confirmations"],
                                                "amount": b["price"], "credit_value": round(b["confirmations"] * fee, 2), "status": "pending", "created_at": now_iso()})
    pid = str(res.inserted_id)
    session = await store.start_checkout(request, b["price"], body.return_url, "credit_bundle", pid, user.id)
    await db.credit_purchases.update_one({"_id": res.inserted_id}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "credit_bundle", pid, user.id, b["price"])
    return {"payment": {"id": pid, "amount": b["price"]}, "checkout_url": session.url, "session_id": session.session_id}


async def on_bundle_paid(tx: dict):
    p = await db.credit_purchases.find_one_and_update({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    if not p:
        return
    u = await db.users.find_one({"_id": ObjectId(p["user_id"])}, {"dues": 1})
    dues = round((u or {}).get("dues", 0) or 0, 2)
    settle = round(min(dues, p["credit_value"]), 2)  # the credit first settles outstanding dues
    extra = round(p["credit_value"] - settle, 2)
    await db.users.update_one({"_id": ObjectId(p["user_id"])}, {"$inc": {"dues": -settle, "credit": extra}})
    await db.fee_ledger.insert_one({"user_id": p["user_id"], "kind": "bundle", "amount": p["amount"], "reason": f"باقة رصيد: {p['name']}",
                                    "settled": settle, "credit_added": extra, "ref_id": str(p["_id"]), "created_at": now_iso()})
    await notify(p["user_id"], "dues", "تمت إضافة الرصيد", f"اشتريت {p['name']} بـ {p['amount']:g} ريال — رصيد {p['credit_value']:g} ريال"
                 + (f" (سُدّد منه {settle:g} ريال مستحقات)" if settle else ""), None)


async def on_bundle_expired(tx: dict):
    await db.credit_purchases.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "expired"}})


store.PAID_HANDLERS["credit_bundle"] = on_bundle_paid
store.EXPIRE_HANDLERS["credit_bundle"] = on_bundle_expired
