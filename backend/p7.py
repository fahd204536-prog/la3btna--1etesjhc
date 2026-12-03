"""Phase 7a — language (ar/en) per user + English notification titles/game names, ad packages and «أعلن معنا» requests."""
import re
from datetime import date, datetime, timedelta, timezone
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field

import store
from pymongo import ASCENDING, IndexModel

from server import INDEXES, CurrentUser, db, get_current_user, notify, now_iso, oid

router = APIRouter(prefix="/api")

GAME_EN = {"football": "Football", "volleyball": "Volleyball", "padel": "Padel", "chess": "Chess", "baloot": "Baloot",
           "gaming": "Gaming", "hiking": "Hiking", "running": "Running"}
TITLE_EN = {
    "أكّد حجزك — رسوم جدية": "Confirm your booking — commitment fee", "أُعيدت رسوم الجدية": "Commitment fee returned",
    "أُلغي حجز الملعب": "Venue booking cancelled", "أُلغيت الفعالية": "Activity cancelled", "أُلغي النشاط": "Activity cancelled",
    "إلغاء حجز": "Booking cancelled", "إنذار من إدارة لعبتنا": "Warning from Leabatna", "اكتمل العدد — أكّد المباراة": "Full — confirm the match",
    "انضم صديقك — ربحت رصيد 🎉": "Your friend joined — you earned credit 🎉", "تحديث حالة طلبك": "Order status updated", "تحديث طلبك": "Order updated",
    "تعذر تأكيد الحجز": "Booking could not be confirmed", "تغيير موعد الفعالية": "Activity time changed", "تقييم جديد": "New rating",
    "تم إلغاء حجزك": "Your booking was cancelled", "تم إيقاف حسابك مؤقتاً": "Your account is suspended", "تم استلام طلبك": "Order received",
    "تم التحقق من طلبك": "Order verified", "تم الدفع بنجاح": "Payment successful", "تم تأكيد المباراة ✓": "Match confirmed ✓",
    "تم تأكيد حجزك": "Booking confirmed", "تم تحديث شروط العقد": "Contract updated", "تم تسجيل السداد": "Payment recorded",
    "تم تفعيل باقة التمييز": "Featured package activated", "تم تمييز الإعلان": "Announcement featured", "تم سداد المستحقات": "Dues paid",
    "تم قبول التسجيل": "Registration accepted", "لم يتم قبول التسجيل": "Registration declined", "تم قبول شراكتك": "Partnership approved",
    "تم رفض طلب الشراكة": "Partnership declined", "تم قبول طلبك": "Request accepted", "تم رفض طلبك": "Request declined",
    "حجز جديد": "New booking", "رسائل جديدة": "New messages", "طلب انضمام جديد": "New join request", "طلب تسجيل جديد": "New registration",
    "طلب جديد": "New order", "طلب شراكة جديد": "New partnership request", "نعتذر، نفدت الكمية": "Sorry, out of stock",
    "مباراتك بعد ساعة — لا تتأخر ⏰": "Your match is in an hour — don't be late ⏰", "مباراتك قريباً — لا تتأخر ⏰": "Your match starts soon — don't be late ⏰",
    "طلب إعلان جديد": "New ad request", "أُلغيت الفعالية ": "Activity cancelled",
}


def lang_of(request: Optional[Request]) -> str:
    return "en" if request and request.headers.get("accept-language", "").lower().startswith("en") else "ar"


async def localized_title(user_id: str, title: str) -> str:
    u = await db.users.find_one({"_id": ObjectId(user_id)}, {"lang": 1}) if ObjectId.is_valid(user_id) else None
    if (u or {}).get("lang") == "en":
        if title in TITLE_EN:
            return TITLE_EN[title]
        if title.startswith("تعديل على"):
            return "Activity updated" + title[len("تعديل على"):]
    return title


class LangIn(BaseModel):
    lang: Literal["ar", "en"]


@router.put("/me/lang")
async def set_lang(body: LangIn, user: CurrentUser):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"lang": body.lang}})
    return {"ok": True}


# ---------- Ad packages ----------
PLACEMENTS = ("home", "feed", "store", "academies")


class PackageIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    name_en: str = Field("", max_length=80)
    placements: List[Literal["home", "feed", "store", "academies"]] = Field(min_length=1)
    days: int = Field(ge=1, le=365)
    region: str = ""  # "" = all KSA
    city: str = ""
    price: float = Field(ge=0, le=1000000)
    expected_override: Optional[int] = Field(None, ge=0)
    active: bool = True


async def estimate(placements: list, region: str, days: int) -> int:
    """Avg daily real impressions (last 30 days) for those placements (+ region targeting) × days."""
    since = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    q: dict = {"placement": {"$in": placements}}
    if region:
        q["$or"] = [{"regions": region}, {"regions": []}, {"regions": {"$exists": False}}]
    ids = [str(a["_id"]) async for a in db.ads.find(q, {"_id": 1})]
    n = await db.ad_views.count_documents({"ad_id": {"$in": ids}, "at": {"$gte": since}}) if ids else 0
    return round(n / 30 * days)


async def package_out(d: dict, lang: str = "ar") -> dict:
    est = await estimate(d["placements"], d.get("region", ""), d["days"])
    manual = d.get("expected_override") is not None
    return {"id": str(d["_id"]), "name": d["name"], "name_en": d.get("name_en", ""), "label": (d.get("name_en") or d["name"]) if lang == "en" else d["name"],
            "placements": d["placements"], "days": d["days"], "region": d.get("region", ""), "city": d.get("city", ""), "price": d["price"],
            "active": d.get("active", True), "estimated": est, "expected_views": d["expected_override"] if manual else est,
            "expected_manual": manual, "expected_override": d.get("expected_override")}


@router.get("/ad-packages")
async def public_packages(request: Request):
    return [await package_out(d, lang_of(request)) async for d in db.ad_packages.find({"active": True}).sort("price", 1)]


@router.get("/admin/ad-packages")
async def admin_packages(user: CurrentUser):
    store.require_owner(user)
    return [await package_out(d) async for d in db.ad_packages.find().sort("price", 1)]


@router.post("/admin/ad-packages")
async def create_package(body: PackageIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.ad_packages.insert_one({**body.model_dump(), "created_at": now_iso()})
    return {"id": str(res.inserted_id)}


@router.put("/admin/ad-packages/{pid}")
async def update_package(pid: str, body: PackageIn, user: CurrentUser):
    store.require_owner(user)
    if not (await db.ad_packages.update_one({"_id": oid(pid)}, {"$set": body.model_dump()})).matched_count:
        raise HTTPException(404, "الباقة غير موجودة")
    return {"ok": True}


@router.delete("/admin/ad-packages/{pid}")
async def delete_package(pid: str, user: CurrentUser):
    store.require_owner(user)
    res = await db.ad_packages.delete_one({"_id": oid(pid)})
    if not res.deleted_count:
        raise HTTPException(404, "الباقة غير موجودة")
    return {"ok": True}


# ---------- Ad slots: capacity per placement, nearest available dates, 48-hour holds ----------
DEFAULT_CAPACITY = {"home": 3, "feed": 5, "store": 3, "academies": 3}
HOLD_HOURS = 48
HORIZON = 120  # days ahead the calendar covers


async def capacity() -> dict:
    from server import app_settings  # noqa: PLC0415
    cfg = await app_settings()
    return {**DEFAULT_CAPACITY, **(cfg.get("ad_capacity") or {})}


class CapacityIn(BaseModel):
    home: int = Field(ge=0, le=50)
    feed: int = Field(ge=0, le=50)
    store: int = Field(ge=0, le=50)
    academies: int = Field(ge=0, le=50)


@router.get("/admin/ad-capacity")
async def get_capacity(user: CurrentUser):
    store.require_owner(user)
    return await capacity()


@router.put("/admin/ad-capacity")
async def set_capacity(body: CapacityIn, user: CurrentUser):
    store.require_owner(user)
    await db.settings.update_one({"key": "app"}, {"$set": {"ad_capacity": body.model_dump()}}, upsert=True)
    return await capacity()


def _ksa_today() -> date:
    return (datetime.now(timezone.utc) + timedelta(hours=3)).date()


def _in_scope(item_regions: list, region: str) -> bool:
    """KSA-wide items conflict with every region; a KSA-wide package conflicts with everything."""
    return not region or not item_regions or region in item_regions


async def _bookings(placements: list, region: str, exclude_request: Optional[str] = None) -> list:
    """(placement, start, end) of live ads + held/approved requests that use these placements in this scope."""
    out = []
    t = _ksa_today().isoformat()
    async for a in db.ads.find({"placement": {"$in": placements}, "ends_on": {"$gte": t}}):
        if _in_scope(a.get("regions") or [], region):
            out.append((a["placement"], a["starts_on"], a["ends_on"]))
    now = now_iso()
    async for q in db.ad_requests.find({"starts_on": {"$exists": True}, "$or": [{"status": "approved"}, {"status": "new", "hold_until": {"$gt": now}}]}):
        if str(q["_id"]) == exclude_request:
            continue
        for p in q.get("placements", []):
            if p in placements and _in_scope([q["region"]] if q.get("region") else [], region):
                out.append((p, q["starts_on"], q["ends_on"]))
    return out


async def availability(pkg: dict, exclude_request: Optional[str] = None) -> dict:
    cap = await capacity()
    books = await _bookings(pkg["placements"], pkg.get("region", ""), exclude_request)
    today = _ksa_today()
    span = HORIZON + pkg["days"]
    free = []
    for i in range(span):
        d = (today + timedelta(days=i)).isoformat()
        free.append(all(sum(1 for (p, s, e) in books if p == pl and s <= d <= e) < cap.get(pl, 0) for pl in pkg["placements"]))
    starts = [i for i in range(HORIZON) if all(free[i:i + pkg["days"]])]
    fmt = lambda i: (today + timedelta(days=i)).isoformat()  # noqa: E731
    return {"days": [{"date": fmt(i), "free": free[i]} for i in range(HORIZON)], "starts": [fmt(i) for i in starts],
            "nearest": {"start": fmt(starts[0]), "end": fmt(starts[0] + pkg["days"] - 1)} if starts else None}


@router.get("/ad-packages/{pid}/availability")
async def package_availability(pid: str):
    pkg = await db.ad_packages.find_one({"_id": oid(pid), "active": True})
    if not pkg:
        raise HTTPException(404, "الباقة غير موجودة")
    return await availability(pkg)


# ---------- «أعلن معنا» requests ----------
class AdRequestIn(BaseModel):
    business: str = Field(min_length=2, max_length=80)
    contact: str = Field(min_length=2, max_length=60)
    phone: str = Field(min_length=8, max_length=20)
    email: EmailStr
    city: str = Field(min_length=2, max_length=60)
    package_id: Optional[str] = None
    notes: str = Field("", max_length=500)
    image: str = Field("", max_length=300)  # Object Storage path only, never inline data
    start_date: Optional[str] = Field(None, pattern=r"^\d{4}-\d{2}-\d{2}$")  # chosen slot start (needs a package)


REQ_LIMIT, REQ_WINDOW = 5, 3600  # anonymous form: max 5 requests per IP per hour (stored in Mongo → survives restarts)
INDEXES.update({"ad_request_hits": [IndexModel([("at", ASCENDING)], name="ttl", expireAfterSeconds=REQ_WINDOW),
                                    IndexModel([("ip", ASCENDING)], name="ip")]})


async def _rate_limit(request: Request):
    # last X-Forwarded-For hop is appended by our ingress (the left-most entries are client-controlled)
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[-1].strip()
    since = datetime.now(timezone.utc) - timedelta(seconds=REQ_WINDOW)
    if await db.ad_request_hits.count_documents({"ip": ip, "at": {"$gte": since}}) >= REQ_LIMIT:
        raise HTTPException(429, "طلبات كثيرة، حاول لاحقاً")
    await db.ad_request_hits.insert_one({"ip": ip, "at": datetime.now(timezone.utc)})


@router.post("/ad-requests")
async def create_request(body: AdRequestIn, request: Request):
    if body.image and (body.image.startswith("data:") or "://" in body.image):
        raise HTTPException(400, "صورة غير صالحة")
    user = await get_current_user(request) if request.headers.get("authorization") else None  # «أعلن معنا» is open to everyone
    if not re.fullmatch(r"[\d+\s-]{8,20}", body.phone):
        raise HTTPException(400, "رقم الجوال غير صحيح")
    pkg = await db.ad_packages.find_one({"_id": oid(body.package_id)}) if body.package_id else None
    if body.package_id and not pkg:
        raise HTTPException(400, "الباقة غير موجودة")
    slot: dict = {}
    if body.start_date:
        if not pkg:
            raise HTTPException(400, "اختر باقة لحجز موعد")
        if body.start_date not in (await availability(pkg))["starts"]:
            raise HTTPException(409, "هذا الموعد لم يعد متاحاً، اختر موعداً آخر")
        end = (date.fromisoformat(body.start_date) + timedelta(days=pkg["days"] - 1)).isoformat()
        slot = {"starts_on": body.start_date, "ends_on": end, "placements": pkg["placements"], "region": pkg.get("region", ""),
                "hold_until": (datetime.now(timezone.utc) + timedelta(hours=HOLD_HOURS)).isoformat()}
    await _rate_limit(request)  # only valid submissions count
    await db.ad_requests.insert_one({**body.model_dump(exclude={"start_date"}), **slot, "package_name": pkg["name"] if pkg else "",
                                     "user_id": user.id if user else None, "status": "new", "created_at": now_iso()})
    async for o in db.users.find({"role": "owner"}, {"_id": 1}):
        await notify(str(o["_id"]), "ad_request", "طلب إعلان جديد", f"{body.business} — {pkg['name'] if pkg else 'بدون باقة'} • {body.phone}" + (f" • {slot['starts_on']} → {slot['ends_on']}" if slot else ""), None)
    return {"ok": True}


@router.get("/admin/ad-requests")
async def admin_requests(user: CurrentUser):
    store.require_owner(user)
    out = []
    async for d in db.ad_requests.find().sort("created_at", -1).limit(200):
        pkg = await db.ad_packages.find_one({"_id": ObjectId(d["package_id"])}) if d.get("package_id") else None
        held = bool(d.get("starts_on")) and (d["status"] == "approved" or (d["status"] == "new" and d.get("hold_until", "") > now_iso()))
        out.append({**{k: v for k, v in d.items() if k != "_id"}, "id": str(d["_id"]), "package": await package_out(pkg) if pkg else None, "held": held})
    return out


class StatusIn(BaseModel):
    status: Literal["new", "contacted", "approved", "converted", "rejected"]


@router.put("/admin/ad-requests/{rid}")
async def set_request_status(rid: str, body: StatusIn, user: CurrentUser):
    store.require_owner(user)
    d = await db.ad_requests.find_one({"_id": oid(rid)})
    if not d:
        raise HTTPException(404, "الطلب غير موجود")
    if body.status == "approved" and d.get("starts_on"):  # approving keeps the slot; re-check it if the hold already lapsed
        pkg = await db.ad_packages.find_one({"_id": ObjectId(d["package_id"])}) if d.get("package_id") else None
        if pkg and d["starts_on"] not in (await availability(pkg, exclude_request=rid))["starts"] and d.get("hold_until", "") <= now_iso():
            raise HTTPException(409, "انتهت مهلة الحجز وأصبح الموعد محجوزاً — اقترح موعداً آخر")
    await db.ad_requests.update_one({"_id": d["_id"]}, {"$set": {"status": body.status}})
    return {"ok": True}


@router.delete("/admin/ad-requests/{rid}")
async def delete_request(rid: str, user: CurrentUser):
    store.require_owner(user)
    res = await db.ad_requests.delete_one({"_id": oid(rid)})
    if not res.deleted_count:
        raise HTTPException(404, "الطلب غير موجود")
    return {"ok": True}


async def seed_packages():
    if await db.ad_packages.count_documents({}):
        return
    for name, en, pl, days, price in [("أسبوع في الرئيسية", "1 week on Home", ["home"], 7, 300),
                                      ("30 يوماً رئيسية + الأنشطة", "30 days Home + Feed", ["home", "feed"], 30, 1200),
                                      ("90 يوماً كل الأماكن", "90 days everywhere", list(PLACEMENTS), 90, 3000)]:
        await db.ad_packages.insert_one({"name": name, "name_en": en, "placements": pl, "days": days, "region": "", "city": "", "price": price,
                                         "expected_override": None, "active": True, "created_at": now_iso()})


__all__ = ["router", "GAME_EN", "localized_title", "lang_of", "seed_packages", "store"]
