"""Venues (ملاعب): venue profiles, courts, hourly booking, subscription plans, negotiations and subscriptions."""
import calendar
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional, Union

from bson import ObjectId
import os

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from pymongo import ASCENDING, IndexModel
from pymongo.errors import DuplicateKeyError

import fees
import store
from server import (AUDIENCE_AR, AUDIENCE_FOR, INDEXES, BaseDocument, CurrentUser, User, db, hash_password, notify, now_iso, oid)
from seed_data import GAMES

router = APIRouter(prefix="/api")
SUBSCRIPTIONS_ENABLED = os.environ.get("SUBSCRIPTIONS_ENABLED", "false").lower() == "true"


def subs_on():
    """Venue plans / subscriptions / negotiations are disabled for now (feature flag)."""
    if not SUBSCRIPTIONS_ENABLED:
        raise HTTPException(404, "الاشتراكات غير متاحة حالياً")
KSA = timezone(timedelta(hours=3))
HOLD_MINUTES = 20  # unpaid card bookings hold the slot this long
AMENITIES = ["مواقف", "غرف تبديل", "دورات مياه", "إنارة ليلية", "مدرجات", "كافيه", "مصلى", "واي فاي", "تكييف", "عشب صناعي"]
GAME_IMG = {g["key"]: g["image"] for g in GAMES}

INDEXES.update({
    "venues": [IndexModel([("partner_id", ASCENDING)], name="partner", unique=True), IndexModel([("sports", ASCENDING)], name="sports")],
    "courts": [IndexModel([("venue_id", ASCENDING)], name="venue")],
    "bookings": [IndexModel([("slot_key", ASCENDING)], name="slot", unique=True, partialFilterExpression={"active_slot": True}),
                 IndexModel([("user_id", ASCENDING)], name="user"), IndexModel([("venue_id", ASCENDING)], name="venue")],
    "plans": [IndexModel([("venue_id", ASCENDING)], name="venue")],
    "negotiations": [IndexModel([("user_id", ASCENDING)], name="user"), IndexModel([("venue_id", ASCENDING)], name="venue")],
    "subscriptions": [IndexModel([("user_id", ASCENDING)], name="user"), IndexModel([("venue_id", ASCENDING)], name="venue")],
})


# ---------- Models ----------
class DayHours(BaseModel):
    open: int = Field(16, ge=0, le=23)
    close: int = Field(24, ge=1, le=24)
    closed: bool = False


def default_hours() -> Dict[str, DayHours]:
    return {str(d): DayHours() for d in range(7)}  # keys = Python weekday (0=Monday)


class Venue(BaseDocument):
    partner_id: str
    owner_user_id: str
    name: str
    description: str = ""
    cover: str = ""
    photos: List[str] = []
    sports: List[str] = []
    region: str
    city: str
    district: str = ""
    lat: float
    lng: float
    amenities: List[str] = []
    hours: Dict[str, DayHours] = Field(default_factory=default_hours)
    blocked_dates: List[str] = []
    featured_from: Optional[str] = None
    featured_until: Optional[str] = None
    featured_women: bool = False
    slot_minutes: int = 60
    active: bool = True
    is_demo: bool = False
    created_at: str = Field(default_factory=now_iso)


class VenueIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field("", max_length=1000)
    cover: str = Field("", max_length=300)
    photos: List[str] = Field([], max_length=8)
    sports: List[str] = Field(min_length=1, max_length=8)
    region: str = Field(min_length=2)
    city: str = Field(min_length=2)
    district: str = Field("", max_length=60)
    lat: float = Field(ge=15, le=33)
    lng: float = Field(ge=34, le=56)
    amenities: List[str] = []
    hours: Dict[str, DayHours]
    blocked_dates: List[str] = Field([], max_length=200)
    active: bool = True

    @field_validator("hours")
    @classmethod
    def check_hours(cls, v: Dict[str, DayHours]):
        if set(v) != {str(d) for d in range(7)}:
            raise ValueError("أدخل ساعات العمل لكل أيام الأسبوع")
        for h in v.values():
            if not h.closed and h.close <= h.open:
                raise ValueError("وقت الإغلاق يجب أن يكون بعد وقت الفتح")
        return v

    @field_validator("blocked_dates")
    @classmethod
    def check_dates(cls, v: List[str]):
        for d in v:
            date.fromisoformat(d)
        return sorted(set(v))


class Court(BaseDocument):
    venue_id: str
    name: str
    sport: str
    gender: Literal["men", "women", "open"]
    price_per_hour: float
    size_label: str = ""  # e.g. خماسي / سباعي (informational)
    capacity: Optional[int] = None  # recommended players (informational)
    active: bool = True


class CourtIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    sport: str
    gender: Literal["men", "women", "open"]
    price_per_hour: float = Field(gt=0, le=10000)
    size_label: str = Field("", max_length=30)
    capacity: Optional[int] = Field(None, ge=1, le=200)
    active: bool = True


class Booking(BaseDocument):
    venue_id: str
    venue_name: str
    partner_id: str
    court_id: str
    court_name: str
    sport: str
    gender: str
    capacity: Optional[int] = None
    user_id: str
    user_name: str
    date: str
    start: str
    end: str
    starts_at: str
    price: float
    payment_method: Literal["stripe", "venue"]
    payment_status: Literal["unpaid", "paid"] = "unpaid"
    status: Literal["pending_payment", "confirmed", "cancelled"]
    slot_key: Union[str, List[str]]  # one key per hour; the multikey partial unique index blocks overlaps
    hours: int = 1
    active_slot: bool = True
    commission_percent: float = 0
    commission: float = 0
    refund_required: bool = False
    collected: float = 0  # paid in-app by activity participants (cost split)
    cancel_reason: str = ""
    session_id: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)


class BookingIn(BaseModel):
    court_id: str
    date: str
    start: str = Field(pattern=r"^\d{2}:00$")
    hours: int = Field(1, ge=1, le=4)  # consecutive hours booked as ONE booking
    payment_method: Literal["stripe", "venue"]
    return_url: Optional[str] = None


class Plan(BaseDocument):
    venue_id: str
    title: str
    description: str = ""
    duration_value: int
    duration_unit: Literal["days", "months"]
    sessions: Optional[int] = None  # None = unlimited
    price: float
    max_people: Optional[int] = None
    active: bool = True
    created_at: str = Field(default_factory=now_iso)


class PlanIn(BaseModel):
    title: str = Field(min_length=2, max_length=80)
    description: str = Field("", max_length=600)
    duration_value: int = Field(ge=1, le=365)
    duration_unit: Literal["days", "months"]
    sessions: Optional[int] = Field(None, ge=1, le=1000)
    price: float = Field(gt=0, le=1000000)
    max_people: Optional[int] = Field(None, ge=1, le=500)
    active: bool = True


class Terms(BaseModel):
    price: float = Field(gt=0, le=1000000)
    people: int = Field(1, ge=1, le=500)
    duration_value: int = Field(ge=1, le=365)
    duration_unit: Literal["days", "months"]
    notes: str = Field("", max_length=500)


class Offer(Terms):
    by: Literal["user", "venue"]
    at: str = Field(default_factory=now_iso)


class Negotiation(BaseDocument):
    plan_id: str
    plan_title: str
    venue_id: str
    venue_name: str
    venue_user_id: str
    user_id: str
    user_name: str
    status: Literal["open", "agreed", "rejected", "withdrawn", "paid"] = "open"
    awaiting: Literal["user", "venue"] = "venue"
    offers: List[Offer] = []
    subscription_id: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)
    updated_at: str = Field(default_factory=now_iso)


class Subscription(BaseDocument):
    user_id: str
    user_name: str
    venue_id: str
    venue_name: str
    partner_id: str
    plan_id: str
    plan_title: str
    price: float
    people: int = 1
    duration_value: int
    duration_unit: str
    sessions: Optional[int] = None
    status: Literal["pending_payment", "active", "cancelled"] = "pending_payment"
    payment_status: Literal["unpaid", "paid"] = "unpaid"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    negotiation_id: Optional[str] = None
    commission_percent: float = 0
    commission: float = 0
    session_id: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)


class SubscribeIn(BaseModel):
    plan_id: str
    people: int = Field(1, ge=1, le=500)
    return_url: Optional[str] = None


class RespondIn(BaseModel):
    action: Literal["accept", "reject", "counter", "withdraw"]
    terms: Optional[Terms] = None


class NegotiationIn(Terms):
    plan_id: str


class PayIn(BaseModel):
    return_url: Optional[str] = None


# ---------- Helpers ----------
async def games_policy() -> dict:
    return {g["key"]: g.get("gender_policy", "separate") async for g in db.games.find({}, {"key": 1, "gender_policy": 1})}


async def my_venue_partner(user: User) -> store.Partner:
    p = await store.my_partner(user)
    if not p or p.business_type not in store.VENUE_TYPES:
        raise HTTPException(403, "إدارة الملعب متاحة لشركاء الملاعب والأندية فقط")
    return p


async def my_venue(user: User) -> Venue:
    p = await my_venue_partner(user)
    doc = await db.venues.find_one({"partner_id": p.id})
    if not doc:
        raise HTTPException(400, "أنشئ ملف الملعب أولاً")
    return Venue.from_mongo(doc)


async def load(coll, id_: str, msg: str):
    doc = await coll.find_one({"_id": oid(id_)})
    if not doc:
        raise HTTPException(404, msg)
    return doc


def ksa_now() -> datetime:
    return datetime.now(KSA)


def add_duration(start: date, value: int, unit: str) -> date:
    if unit == "days":
        return start + timedelta(days=value)
    m = start.month - 1 + value
    y, m = start.year + m // 12, m % 12 + 1
    return date(y, m, min(start.day, calendar.monthrange(y, m)[1]))


async def release_stale():
    """Frees slots held by card bookings that were never paid."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=HOLD_MINUTES)).isoformat()
    await db.bookings.update_many({"status": "pending_payment", "active_slot": True, "created_at": {"$lt": cutoff}},
                                  {"$set": {"status": "cancelled", "active_slot": False, "cancel_reason": "انتهت مهلة الدفع"}})


def day_slots(v: Venue, d: date) -> List[int]:
    if d.isoformat() in v.blocked_dates:
        return []
    h = v.hours.get(str(d.weekday()))
    if not h or h.closed:
        return []
    hours = list(range(h.open, h.close))
    now = ksa_now()
    if d == now.date():
        hours = [x for x in hours if x > now.hour]
    return hours


def hhmm(h: int) -> str:
    return f"{h % 24:02d}:00"


def venue_out(v: Venue, courts: List[Court], plans: Optional[List[Plan]] = None) -> dict:
    d = v.model_dump()
    live = [c for c in courts if c.active]
    d["courts"] = [c.model_dump() for c in live]
    d["min_price"] = min((c.price_per_hour for c in live), default=None)
    d["genders"] = sorted({c.gender for c in live})
    if plans is not None:
        d["plans"] = [p.model_dump() for p in plans if p.active]
    now = now_iso()
    d["is_featured"] = bool(v.featured_until and (v.featured_from or "") <= now <= v.featured_until)
    d["image"] = v.cover or (v.photos[0] if v.photos else GAME_IMG.get((v.sports or ["football"])[0], ""))
    return d


def check_gender(user: User, gender: str):
    if gender == "open":
        return
    if not user.gender:
        raise HTTPException(400, "أكمل بيانات ملفك (الجنس وتاريخ الميلاد) أولاً")
    if AUDIENCE_FOR[user.gender] != gender:
        raise HTTPException(400, f"هذا الملعب مخصص {'للرجال' if gender == 'men' else 'للنساء'} فقط")


# ---------- Public browsing ----------
@router.get("/venues/meta")
async def venues_meta():
    return {"amenities": AMENITIES}


@router.get("/venues")
async def list_venues(sport: Optional[str] = None, region: Optional[str] = None, city: Optional[str] = None):
    q: dict[str, Any] = {"active": True}
    if sport:
        q["sports"] = sport
    if region:
        q["region"] = region
    if city:
        q["city"] = city
    venues = [Venue.from_mongo(d) for d in await db.venues.find(q).sort("created_at", 1).to_list(200)]
    courts = [Court.from_mongo(c) for c in await db.courts.find({"venue_id": {"$in": [v.id for v in venues]}}).to_list(2000)]
    out = [venue_out(v, [c for c in courts if c.venue_id == v.id]) for v in venues]
    return sorted(out, key=lambda x: not x["is_featured"])  # featured venues first


@router.get("/venues/{vid}")
async def get_venue(vid: str):
    v = Venue.from_mongo(await load(db.venues, vid, "الملعب غير موجود"))
    courts = [Court.from_mongo(c) for c in await db.courts.find({"venue_id": v.id}).to_list(200)]
    plans = [Plan.from_mongo(p) for p in await db.plans.find({"venue_id": v.id}).sort("price", 1).to_list(200)] if SUBSCRIPTIONS_ENABLED else []
    return venue_out(v, courts, plans)


@router.get("/plans/{pid}", dependencies=[Depends(subs_on)])
async def get_plan(pid: str):
    p = Plan.from_mongo(await load(db.plans, pid, "الباقة غير موجودة"))
    v = await db.venues.find_one({"_id": ObjectId(p.venue_id)}, {"name": 1})
    return {**p.model_dump(), "venue_name": (v or {}).get("name", "")}


@router.get("/courts/{cid}/slots")
async def court_slots(cid: str, date_: str = Query(alias="date")):
    try:
        d = date.fromisoformat(date_)
    except ValueError:
        raise HTTPException(400, "تاريخ غير صحيح")
    c = Court.from_mongo(await load(db.courts, cid, "الملعب غير موجود"))
    v = Venue.from_mongo(await load(db.venues, c.venue_id, "الملعب غير موجود"))
    await release_stale()
    taken = set()
    async for b in db.bookings.find({"court_id": cid, "date": d.isoformat(), "active_slot": True}, {"slot_key": 1}):
        keys = b["slot_key"] if isinstance(b["slot_key"], list) else [b["slot_key"]]
        taken |= {k.rsplit("|", 1)[1] for k in keys}
    return [{"start": hhmm(h), "end": hhmm(h + 1), "price": c.price_per_hour} for h in day_slots(v, d) if hhmm(h) not in taken]


# ---------- Booking ----------
@router.post("/bookings")
async def create_booking(body: BookingIn, request: Request, user: CurrentUser):
    c = Court.from_mongo(await load(db.courts, body.court_id, "الملعب غير موجود"))
    v = Venue.from_mongo(await load(db.venues, c.venue_id, "الملعب غير موجود"))
    if not (c.active and v.active):
        raise HTTPException(400, "الملعب غير متاح للحجز حالياً")
    check_gender(user, c.gender)
    if body.payment_method != "venue":
        raise HTTPException(400, "إيجار الملعب يُدفع نقداً في الملعب")
    await fees.check_debt(user.id)
    try:
        d = date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(400, "تاريخ غير صحيح")
    if d > ksa_now().date() + timedelta(days=60):
        raise HTTPException(400, "الحجز متاح لمدة 60 يوماً قادمة فقط")
    h = int(body.start[:2])
    open_hours = day_slots(v, d)
    hours = list(range(h, h + body.hours))
    if any(x not in open_hours for x in hours):
        raise HTTPException(400, "هذا الموعد غير متاح" if body.hours == 1 else "الساعات المتتالية غير متاحة كلها")
    await release_stale()
    pct = await store.commission_of(v.partner_id)
    starts = datetime(d.year, d.month, d.day, h, tzinfo=KSA)
    b = Booking(venue_id=v.id, venue_name=v.name, partner_id=v.partner_id, court_id=c.id, court_name=c.name, sport=c.sport, gender=c.gender,
                capacity=c.capacity, user_id=user.id, user_name=user.name, date=d.isoformat(), start=hhmm(h), end=hhmm(h + body.hours),
                starts_at=starts.astimezone(timezone.utc).isoformat(), price=c.price_per_hour * body.hours, payment_method=body.payment_method, hours=body.hours,
                status="pending_payment" if body.payment_method == "stripe" else "confirmed",
                slot_key=[f"{c.id}|{d.isoformat()}|{hhmm(x)}" for x in hours], commission_percent=pct,
                commission=round(c.price_per_hour * body.hours * pct / 100, 2))
    oid_ = ObjectId()
    b.id = str(oid_)
    try:  # the partial unique index on slot_key makes double booking impossible
        await db.bookings.insert_one({"_id": oid_, **b.to_mongo()})
    except DuplicateKeyError:
        raise HTTPException(409, "هذا الموعد محجوز للتو، اختر موعداً آخر")
    if body.payment_method == "venue":
        await booking_confirmed(b)
        fee = await fees.charge_fee(user.id, f"تأكيد حجز {c.name}", b.id)
        import featured  # noqa: PLC0415
        await featured.accrue(v.id, b.id, user.id)
        return {"booking": b.model_dump(), "checkout_url": None, "fee": fee}
    try:
        session = await store.start_checkout(request, b.price, body.return_url, "booking", b.id, user.id)
    except HTTPException:
        await db.bookings.update_one({"_id": oid_}, {"$set": {"status": "cancelled", "active_slot": False}})
        raise
    await db.bookings.update_one({"_id": oid_}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "booking", b.id, user.id, b.price)
    return {"booking": b.model_dump(), "checkout_url": session.url, "session_id": session.session_id}


async def booking_confirmed(b: Booking):
    pay = "مدفوع بالبطاقة" if b.payment_status == "paid" else "الدفع في الملعب"
    await notify(b.user_id, "booking", "تم تأكيد حجزك", f"{b.venue_name} • {b.court_name} • {b.date} الساعة {b.start} ({pay})", b.id)
    v = await db.venues.find_one({"_id": ObjectId(b.venue_id)})
    if v:
        await notify(v["owner_user_id"], "venue_booking", "حجز جديد", f"{b.user_name} حجز {b.court_name} يوم {b.date} الساعة {b.start} ({pay})", b.id)


async def on_booking_paid(tx: dict):
    doc = await db.bookings.find_one({"_id": ObjectId(tx["ref_id"])})
    if not doc:
        return
    if not doc.get("active_slot"):  # hold expired before payment: try to take the slot back
        try:
            await db.bookings.update_one({"_id": doc["_id"]}, {"$set": {"active_slot": True}})
        except DuplicateKeyError:
            await db.bookings.update_one({"_id": doc["_id"]}, {"$set": {"payment_status": "paid", "status": "cancelled", "refund_required": True,
                                                                         "cancel_reason": "حُجز الموعد قبل اكتمال الدفع"}})
            await notify(doc["user_id"], "booking", "تعذر تأكيد الحجز", "حُجز الموعد قبل اكتمال الدفع — سيتم استرداد المبلغ", str(doc["_id"]))
            await store.notify_owners("admin_order", "حجز يحتاج استرداد", f"حجز #{str(doc['_id'])[-6:]} مدفوع لكن الموعد محجوز", None)
            return
    await db.bookings.update_one({"_id": doc["_id"]}, {"$set": {"payment_status": "paid", "status": "confirmed", "cancel_reason": ""}})
    await booking_confirmed(Booking.from_mongo(await db.bookings.find_one({"_id": doc["_id"]})))


async def on_booking_expired(tx: dict):
    await db.bookings.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending_payment"},
                                 {"$set": {"status": "cancelled", "active_slot": False, "cancel_reason": "انتهت جلسة الدفع"}})


@router.get("/bookings/mine")
async def my_bookings(user: CurrentUser):
    docs = await db.bookings.find({"user_id": user.id, "status": {"$ne": "pending_payment"}}).sort("starts_at", -1).to_list(300)
    return [Booking.from_mongo(d).model_dump() for d in docs]


@router.post("/bookings/{bid}/cancel")
async def user_cancel_booking(bid: str, user: CurrentUser):
    res = await db.bookings.find_one_and_update(
        {"_id": oid(bid), "user_id": user.id, "payment_status": "unpaid",
         "status": {"$in": ["pending_payment", "confirmed"]}},
        {"$set": {"status": "cancelled", "active_slot": False, "cancel_reason": "ألغاه اللاعب"}})
    if not res:
        raise HTTPException(400, "لا يمكن إلغاء هذا الحجز من التطبيق، تواصل مع الملعب")
    await db.venue_fees.delete_many({"booking_id": bid})
    v = await db.venues.find_one({"_id": ObjectId(res["venue_id"])})
    if v:
        await notify(v["owner_user_id"], "venue_booking", "إلغاء حجز", f"{res['user_name']} ألغى حجز {res['court_name']} يوم {res['date']} الساعة {res['start']}", bid)
    return {"ok": True}


# ---------- Venue management (partner of type ملعب/نادي) ----------
@router.get("/manage/venue")
async def manage_venue(user: CurrentUser):
    p = await my_venue_partner(user)
    doc = await db.venues.find_one({"partner_id": p.id})
    if not doc:
        return {"venue": None, "partner": {"company_name": p.company_name, "city": p.city}}
    v = Venue.from_mongo(doc)
    courts = [Court.from_mongo(c) for c in await db.courts.find({"venue_id": v.id}).to_list(200)]
    plans = [Plan.from_mongo(x) for x in await db.plans.find({"venue_id": v.id}).sort("created_at", 1).to_list(200)] if SUBSCRIPTIONS_ENABLED else []
    out = venue_out(v, courts)
    out["courts"] = [c.model_dump() for c in courts]
    out["plans"] = [x.model_dump() for x in plans]
    return {"venue": out, "partner": {"company_name": p.company_name, "city": p.city}}


@router.put("/manage/venue")
async def save_venue(body: VenueIn, user: CurrentUser):
    p = await my_venue_partner(user)
    policy = await games_policy()
    if any(s not in policy for s in body.sports):
        raise HTTPException(400, "الرياضة غير صحيحة")
    body.amenities = [a for a in dict.fromkeys(body.amenities) if a in AMENITIES]
    data = body.model_dump()
    existing = await db.venues.find_one({"partner_id": p.id})
    if existing:
        await db.venues.update_one({"_id": existing["_id"]}, {"$set": data})
    else:
        await db.venues.insert_one(Venue(partner_id=p.id, owner_user_id=user.id, **data).to_mongo())
    return await manage_venue(user)


async def check_court(body: CourtIn, v: Venue):
    policy = await games_policy()
    if body.sport not in v.sports:
        raise HTTPException(400, "اختر رياضة من رياضات الملعب")
    if body.gender == "open" and policy.get(body.sport) != "open":
        raise HTTPException(400, "هذه الرياضة تتطلب فصلاً: اختر رجال أو نساء")


@router.post("/manage/venue/courts")
async def add_court(body: CourtIn, user: CurrentUser):
    v = await my_venue(user)
    await check_court(body, v)
    c = Court(venue_id=v.id, **body.model_dump())
    res = await db.courts.insert_one(c.to_mongo())
    c.id = str(res.inserted_id)
    return c.model_dump()


@router.put("/manage/venue/courts/{cid}")
async def update_court(cid: str, body: CourtIn, user: CurrentUser):
    v = await my_venue(user)
    await check_court(body, v)
    res = await db.courts.find_one_and_update({"_id": oid(cid), "venue_id": v.id}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "الملعب غير موجود")
    return Court.from_mongo(res).model_dump()


@router.delete("/manage/venue/courts/{cid}")
async def delete_court(cid: str, user: CurrentUser):
    v = await my_venue(user)
    if await db.bookings.find_one({"court_id": cid, "active_slot": True, "starts_at": {"$gte": now_iso()}}):
        raise HTTPException(400, "يوجد حجوزات قادمة على هذا الملعب — أوقفه بدلاً من حذفه")
    res = await db.courts.delete_one({"_id": oid(cid), "venue_id": v.id})
    if not res.deleted_count:
        raise HTTPException(404, "الملعب غير موجود")
    return {"ok": True}


@router.get("/manage/venue/bookings")
async def venue_bookings(user: CurrentUser):
    v = await my_venue(user)
    docs = await db.bookings.find({"venue_id": v.id, "status": {"$ne": "pending_payment"}}).sort("starts_at", -1).to_list(500)
    return [Booking.from_mongo(d).model_dump() for d in docs]


class CancelIn(BaseModel):
    reason: str = Field("", max_length=200)


@router.post("/manage/venue/bookings/{bid}/cancel")
async def venue_cancel_booking(bid: str, body: CancelIn, user: CurrentUser):
    v = await my_venue(user)
    doc = await db.bookings.find_one({"_id": oid(bid), "venue_id": v.id})
    if not doc or doc["status"] == "cancelled":
        raise HTTPException(400, "لا يمكن إلغاء هذا الحجز")
    paid = doc["payment_status"] == "paid"
    act = await db.activities.find_one({"booking_id": bid})
    await fees.refund_fees([bid] + ([str(act["_id"])] if act else []), f"ألغى {v.name} الحجز")
    await db.venue_fees.delete_many({"booking_id": bid})
    if act:  # tell the players of the linked activity
        for uid in set(act["participants"]) - {doc["user_id"]}:
            await notify(uid, "booking", "أُلغي حجز الملعب", f"ألغى {v.name} حجز «{act['title']}»", str(act["_id"]))
    await db.bookings.update_one({"_id": doc["_id"]}, {"$set": {"status": "cancelled", "active_slot": False, "refund_required": paid,
                                                               "cancel_reason": body.reason or "ألغاه الملعب"}})
    await notify(doc["user_id"], "booking", "تم إلغاء حجزك",
                 f"ألغى {v.name} حجزك يوم {doc['date']} الساعة {doc['start']}" + (f": {body.reason}" if body.reason else "") +
                 (" — سيتم استرداد المبلغ" if paid else ""), bid)
    if paid:
        await store.notify_owners("admin_order", "حجز يحتاج استرداد", f"ألغى {v.name} حجزاً مدفوعاً #{bid[-6:]} — استرداد {doc['price']:g} ر.س", None)
    return {"ok": True}


@router.post("/manage/venue/plans", dependencies=[Depends(subs_on)])
async def add_plan(body: PlanIn, user: CurrentUser):
    v = await my_venue(user)
    p = Plan(venue_id=v.id, **body.model_dump())
    res = await db.plans.insert_one(p.to_mongo())
    p.id = str(res.inserted_id)
    return p.model_dump()


@router.put("/manage/venue/plans/{pid}", dependencies=[Depends(subs_on)])
async def update_plan(pid: str, body: PlanIn, user: CurrentUser):
    v = await my_venue(user)
    res = await db.plans.find_one_and_update({"_id": oid(pid), "venue_id": v.id}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "الباقة غير موجودة")
    return Plan.from_mongo(res).model_dump()


@router.delete("/manage/venue/plans/{pid}", dependencies=[Depends(subs_on)])
async def delete_plan(pid: str, user: CurrentUser):
    v = await my_venue(user)
    res = await db.plans.delete_one({"_id": oid(pid), "venue_id": v.id})
    if not res.deleted_count:
        raise HTTPException(404, "الباقة غير موجودة")
    return {"ok": True}


@router.get("/manage/venue/subscriptions", dependencies=[Depends(subs_on)])
async def venue_subscriptions(user: CurrentUser):
    v = await my_venue(user)
    docs = await db.subscriptions.find({"venue_id": v.id, "status": {"$ne": "pending_payment"}}).sort("created_at", -1).to_list(500)
    return [Subscription.from_mongo(d).model_dump() for d in docs]


@router.get("/manage/venue/negotiations", dependencies=[Depends(subs_on)])
async def venue_negotiations(user: CurrentUser):
    v = await my_venue(user)
    docs = await db.negotiations.find({"venue_id": v.id}).sort("updated_at", -1).to_list(500)
    return [Negotiation.from_mongo(d).model_dump() for d in docs]


# ---------- Subscriptions ----------
async def new_subscription(user: User, plan: Plan, terms: Terms, negotiation_id: Optional[str] = None) -> Subscription:
    v = Venue.from_mongo(await load(db.venues, plan.venue_id, "الملعب غير موجود"))
    pct = await store.commission_of(v.partner_id)
    s = Subscription(user_id=user.id, user_name=user.name, venue_id=v.id, venue_name=v.name, partner_id=v.partner_id, plan_id=plan.id,
                     plan_title=plan.title, price=terms.price, people=terms.people, duration_value=terms.duration_value,
                     duration_unit=terms.duration_unit, sessions=plan.sessions, negotiation_id=negotiation_id,
                     commission_percent=pct, commission=round(terms.price * pct / 100, 2))
    res = await db.subscriptions.insert_one(s.to_mongo())
    s.id = str(res.inserted_id)
    return s


async def checkout_subscription(request: Request, s: Subscription, return_url: Optional[str]) -> dict:
    session = await store.start_checkout(request, s.price, return_url, "subscription", s.id, s.user_id)
    await db.subscriptions.update_one({"_id": ObjectId(s.id)}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "subscription", s.id, s.user_id, s.price)
    return {"subscription": s.model_dump(), "checkout_url": session.url, "session_id": session.session_id}


@router.post("/subscriptions", dependencies=[Depends(subs_on)])
async def subscribe(body: SubscribeIn, request: Request, user: CurrentUser):
    plan = Plan.from_mongo(await load(db.plans, body.plan_id, "الباقة غير موجودة"))
    if not plan.active:
        raise HTTPException(400, "الباقة غير متاحة")
    if plan.max_people and body.people > plan.max_people:
        raise HTTPException(400, f"الحد الأقصى لهذه الباقة {plan.max_people} أشخاص")
    s = await new_subscription(user, plan, Terms(price=plan.price, people=body.people, duration_value=plan.duration_value,
                                                 duration_unit=plan.duration_unit))
    return await checkout_subscription(request, s, body.return_url)


async def on_subscription_paid(tx: dict):
    doc = await db.subscriptions.find_one({"_id": ObjectId(tx["ref_id"])})
    if not doc or doc["status"] == "active":
        return
    s = Subscription.from_mongo(doc)
    start = ksa_now().date()
    end = add_duration(start, s.duration_value, s.duration_unit)
    await db.subscriptions.update_one({"_id": doc["_id"]}, {"$set": {"status": "active", "payment_status": "paid",
                                                                    "start_date": start.isoformat(), "end_date": end.isoformat()}})
    if s.negotiation_id:
        await db.negotiations.update_one({"_id": ObjectId(s.negotiation_id)}, {"$set": {"status": "paid", "subscription_id": s.id, "updated_at": now_iso()}})
    await notify(s.user_id, "subscription", "تم تفعيل اشتراكك", f"«{s.plan_title}» في {s.venue_name} من {start} إلى {end}", s.id)
    v = await db.venues.find_one({"_id": ObjectId(s.venue_id)})
    if v:
        await notify(v["owner_user_id"], "venue_subscription", "اشتراك جديد", f"{s.user_name} اشترك في «{s.plan_title}» ({s.price:g} ر.س)", s.id)


async def on_subscription_expired(tx: dict):
    await db.subscriptions.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending_payment"}, {"$set": {"status": "cancelled"}})


@router.get("/subscriptions/mine", dependencies=[Depends(subs_on)])
async def my_subscriptions(user: CurrentUser):
    docs = await db.subscriptions.find({"user_id": user.id, "status": {"$ne": "pending_payment"}}).sort("created_at", -1).to_list(200)
    return [Subscription.from_mongo(d).model_dump() for d in docs]


# ---------- Negotiations ----------
@router.post("/negotiations", dependencies=[Depends(subs_on)])
async def start_negotiation(body: NegotiationIn, user: CurrentUser):
    plan = Plan.from_mongo(await load(db.plans, body.plan_id, "الباقة غير موجودة"))
    v = Venue.from_mongo(await load(db.venues, plan.venue_id, "الملعب غير موجود"))
    if v.owner_user_id == user.id:
        raise HTTPException(400, "لا يمكنك التفاوض مع ملعبك")
    if await db.negotiations.find_one({"plan_id": plan.id, "user_id": user.id, "status": {"$in": ["open", "agreed"]}}):
        raise HTTPException(400, "لديك تفاوض قائم على هذه الباقة")
    n = Negotiation(plan_id=plan.id, plan_title=plan.title, venue_id=v.id, venue_name=v.name, venue_user_id=v.owner_user_id,
                    user_id=user.id, user_name=user.name, offers=[Offer(by="user", **body.model_dump(exclude={"plan_id"}))])
    res = await db.negotiations.insert_one(n.to_mongo())
    n.id = str(res.inserted_id)
    await notify(v.owner_user_id, "negotiation", "عرض تفاوض جديد", f"{user.name} يقترح {body.price:g} ر.س على «{plan.title}»", n.id)
    return n.model_dump()


@router.get("/negotiations/mine", dependencies=[Depends(subs_on)])
async def my_negotiations(user: CurrentUser):
    docs = await db.negotiations.find({"user_id": user.id}).sort("updated_at", -1).to_list(200)
    return [Negotiation.from_mongo(d).model_dump() for d in docs]


def negotiation_role(n: Negotiation, user: User) -> str:
    if n.user_id == user.id:
        return "user"
    if n.venue_user_id == user.id:
        return "venue"
    if user.role == "owner":
        return "viewer"
    raise HTTPException(404, "التفاوض غير موجود")


@router.get("/negotiations/{nid}", dependencies=[Depends(subs_on)])
async def get_negotiation(nid: str, user: CurrentUser):
    n = Negotiation.from_mongo(await load(db.negotiations, nid, "التفاوض غير موجود"))
    plan = await db.plans.find_one({"_id": ObjectId(n.plan_id)})
    return {**n.model_dump(), "my_role": negotiation_role(n, user), "plan": Plan.from_mongo(plan).model_dump() if plan else None}


@router.post("/negotiations/{nid}/respond", dependencies=[Depends(subs_on)])
async def respond_negotiation(nid: str, body: RespondIn, user: CurrentUser):
    n = Negotiation.from_mongo(await load(db.negotiations, nid, "التفاوض غير موجود"))
    role = negotiation_role(n, user)
    if role == "viewer":
        raise HTTPException(403, "غير مسموح")
    other_id = n.venue_user_id if role == "user" else n.user_id
    who = n.user_name if role == "user" else n.venue_name
    upd: dict[str, Any] = {"updated_at": now_iso()}
    push = None
    if body.action == "withdraw":
        if role != "user" or n.status not in ("open", "agreed"):
            raise HTTPException(400, "لا يمكن الانسحاب الآن")
        upd["status"] = "withdrawn"
        msg = ("انسحاب من التفاوض", f"{who} انسحب من التفاوض على «{n.plan_title}»")
    else:
        if n.status != "open" or n.awaiting != role:
            raise HTTPException(400, "بانتظار رد الطرف الآخر")
        if body.action == "accept":
            upd["status"] = "agreed"
            last = n.offers[-1]
            msg = ("تم الاتفاق", f"{who} وافق على {last.price:g} ر.س لـ «{n.plan_title}»" + (" — ادفع لتفعيل الاشتراك" if role == "venue" else ""))
        elif body.action == "reject":
            if role != "venue":
                raise HTTPException(400, "استخدم الانسحاب لإنهاء التفاوض")
            upd["status"] = "rejected"
            msg = ("تم رفض العرض", f"اعتذر {who} عن عرضك على «{n.plan_title}»")
        else:
            if not body.terms:
                raise HTTPException(400, "أدخل تفاصيل العرض المقابل")
            push = Offer(by=role, **body.terms.model_dump()).model_dump()
            upd["awaiting"] = "venue" if role == "user" else "user"
            msg = ("عرض مقابل", f"{who} يقترح {body.terms.price:g} ر.س على «{n.plan_title}»")
    res = await db.negotiations.update_one({"_id": ObjectId(nid), "status": n.status, "updated_at": n.updated_at},
                                           {"$set": upd, **({"$push": {"offers": push}} if push else {})})
    if not res.modified_count:
        raise HTTPException(409, "تغيّر التفاوض، حدّث الصفحة")
    await notify(other_id, "negotiation", *msg, nid)
    return await get_negotiation(nid, user)


@router.post("/negotiations/{nid}/pay", dependencies=[Depends(subs_on)])
async def pay_negotiation(nid: str, body: PayIn, request: Request, user: CurrentUser):
    n = Negotiation.from_mongo(await load(db.negotiations, nid, "التفاوض غير موجود"))
    if n.user_id != user.id or n.status != "agreed":
        raise HTTPException(400, "لا يوجد اتفاق بانتظار الدفع")
    pending = await db.subscriptions.find_one({"negotiation_id": n.id, "status": "pending_payment"})
    if pending:  # reuse the pending subscription instead of creating one per tap
        return await checkout_subscription(request, Subscription.from_mongo(pending), body.return_url)
    plan = Plan.from_mongo(await load(db.plans, n.plan_id, "الباقة غير موجودة"))
    last = n.offers[-1]
    s = await new_subscription(user, plan, Terms(**last.model_dump(include={"price", "people", "duration_value", "duration_unit", "notes"})), n.id)
    return await checkout_subscription(request, s, body.return_url)


# ---------- Owner (read-only) ----------
@router.get("/admin/venues-activity")
async def admin_venues_activity(user: CurrentUser):
    store.require_owner(user)
    b = await db.bookings.find({"status": {"$ne": "pending_payment"}}).sort("created_at", -1).to_list(300)
    s = await db.subscriptions.find({"status": {"$ne": "pending_payment"}}).sort("created_at", -1).to_list(300) if SUBSCRIPTIONS_ENABLED else []
    n = await db.negotiations.find().sort("updated_at", -1).to_list(300) if SUBSCRIPTIONS_ENABLED else []
    return {"bookings": [Booking.from_mongo(x).model_dump() for x in b], "subscriptions": [Subscription.from_mongo(x).model_dump() for x in s],
            "negotiations": [Negotiation.from_mongo(x).model_dump() for x in n]}


store.PAID_HANDLERS.update(booking=on_booking_paid, subscription=on_subscription_paid)
store.EXPIRE_HANDLERS.update(booking=on_booking_expired, subscription=on_subscription_expired)


# ---------- Demo venue seed ----------
DEMO_COURTS = [("ملعب خماسي 1 - رجال", "football", "men", 250), ("ملعب خماسي 2 - نساء", "football", "women", 250),
               ("بادل A - رجال", "padel", "men", 200), ("بادل B - نساء", "padel", "women", 200)]
DEMO_SIZE = {"football": ("خماسي", 10), "padel": ("زوجي", 4)}
DEMO = {"email": "venue@leabatna.com", "password": "Venue123", "name": "مدير ملعب النخبة", "company": "ملعب النخبة - تجريبي"}


async def seed_demo_venue():
    u = await db.users.find_one({"email": DEMO["email"]})
    if not u:
        res = await db.users.insert_one(User(name=DEMO["name"], email=DEMO["email"], password_hash=hash_password(DEMO["password"]), role="partner",
                                             dob="1987-11-05", gender="male").to_mongo())
        uid = str(res.inserted_id)
    else:
        uid = str(u["_id"])
    p = await db.partners.find_one({"user_id": uid})
    if not p:
        partner = store.Partner(user_id=uid, user_name=DEMO["name"], company_name=DEMO["company"], contact_name=DEMO["name"], phone="0500000000",
                                email=DEMO["email"], city="الرياض", business_type="ملعب", offering="ملاعب كرة قدم وبادل للحجز بالساعة واشتراكات شهرية (حساب تجريبي)",
                                status="approved", contract=store.Contract(commission_percent=0, discount_percent=0, start_date=date.today().isoformat(),
                                                                         notes="عقد ملعب تجريبي — بدون رسوم حالياً"),
                                decided_at=now_iso(), description="ملعب تجريبي لتجربة الحجز والاشتراكات في لعبتنا")
        pid = str((await db.partners.insert_one(partner.to_mongo())).inserted_id)
    else:
        pid = str(p["_id"])
    existing = await db.venues.find_one({"partner_id": pid})
    if existing:  # backfill size/capacity on the demo courts
        for sport, (size, cap) in DEMO_SIZE.items():
            await db.courts.update_many({"venue_id": str(existing["_id"]), "sport": sport, "size_label": {"$exists": False}},
                                        {"$set": {"size_label": size, "capacity": cap}})
        return
    hours = {str(d): DayHours(open=14 if d == 4 else 16, close=24) for d in range(7)}  # Friday opens earlier
    v = Venue(partner_id=pid, owner_user_id=uid, name=DEMO["company"], description="ملاعب خماسية بعشب صناعي وملاعب بادل مكيفة — حساب تجريبي",
              cover=GAME_IMG["football"], photos=[GAME_IMG["football"], GAME_IMG["padel"]], sports=["football", "padel"],
              region="منطقة الرياض", city="الرياض", district="الملقا", lat=24.8125, lng=46.6110,
              amenities=["مواقف", "غرف تبديل", "دورات مياه", "إنارة ليلية", "مصلى", "عشب صناعي"], hours=hours, is_demo=True)
    vid = str((await db.venues.insert_one(v.to_mongo())).inserted_id)
    for name, sport, gender, price in DEMO_COURTS:
        size, cap = DEMO_SIZE[sport]
        await db.courts.insert_one(Court(venue_id=vid, name=name, sport=sport, gender=gender, price_per_hour=price, size_label=size, capacity=cap).to_mongo())
    if not SUBSCRIPTIONS_ENABLED:
        return
    await db.plans.insert_one(Plan(venue_id=vid, title="اشتراك بادل الشهري", description="8 حصص بادل خلال شهر لشخص واحد",
                                   duration_value=1, duration_unit="months", sessions=8, price=900, max_people=1).to_mongo())
    await db.plans.insert_one(Plan(venue_id=vid, title="باقة الفريق - كرة قدم", description="حصص غير محدودة لفريق حتى 10 لاعبين لمدة شهر (حسب التوفر)",
                                   duration_value=1, duration_unit="months", sessions=None, price=3500, max_people=10).to_mongo())


__all__ = ["router", "seed_demo_venue", "AUDIENCE_AR"]
