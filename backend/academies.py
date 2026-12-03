"""Phase 5.2 C — academies (أكاديميات): profile, programs, announcements, registration requests (no in-app payment)."""
from datetime import date
from typing import List, Literal, Optional

import math
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

import store
from seed_data import GAMES
from server import INDEXES, BaseDocument, app_settings, CurrentUser, User, db, hash_password, notify, now_iso, oid

router = APIRouter(prefix="/api")
ACADEMY_TYPE = "أكاديمية"
GENDER_FOR = {"male": "boys", "female": "girls"}
GENDER_AR = {"boys": "بنين", "girls": "بنات"}
KIND_AR = {"tryouts": "اختبارات قبول", "camp": "معسكر", "program": "برنامج جديد", "offer": "عرض تسجيل"}
GAME_IMG = {g["key"]: g["image"] for g in GAMES}

INDEXES.update({"academy_registrations": [IndexModel([("academy_id", ASCENDING), ("status", ASCENDING)], name="academy_status"),
                                          IndexModel([("user_id", ASCENDING)], name="user")]})


class Academy(BaseDocument):
    partner_id: str
    owner_user_id: str
    name: str
    logo: str = ""
    cover: str = ""
    description: str = ""
    sports: List[str] = []
    age_min: int = 5
    age_max: int = 18
    gender: Literal["boys", "girls"]
    region: str = ""
    city: str = ""
    district: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    phone: str = ""
    is_demo: bool = False
    created_at: str = Field(default_factory=now_iso)


class AcademyIn(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    logo: str = ""
    cover: str = ""
    description: str = Field("", max_length=1000)
    sports: List[str] = Field(min_length=1)
    age_min: int = Field(ge=3, le=60)
    age_max: int = Field(ge=3, le=60)
    gender: Literal["boys", "girls"]
    region: str = Field(min_length=2)
    city: str = Field(min_length=2)
    district: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    phone: str = Field(min_length=8, max_length=20)


class Program(BaseDocument):
    academy_id: str
    title: str
    description: str = ""
    sport: str
    age_min: int
    age_max: int
    schedule: str = ""
    price_info: str = ""
    created_at: str = Field(default_factory=now_iso)


class ProgramIn(BaseModel):
    title: str = Field(min_length=3, max_length=80)
    description: str = Field("", max_length=600)
    sport: str
    age_min: int = Field(ge=3, le=60)
    age_max: int = Field(ge=3, le=60)
    schedule: str = Field("", max_length=200)
    price_info: str = Field("", max_length=120)


class Announcement(BaseDocument):
    academy_id: str
    academy_name: str
    academy_gender: str
    city: str
    kind: Literal["tryouts", "camp", "program", "offer"]
    title: str
    body: str = ""
    image: str = ""
    featured: bool = False  # owner's manual flag
    featured_until: Optional[str] = None  # paid weekly featuring
    created_at: str = Field(default_factory=now_iso)


class AnnouncementIn(BaseModel):
    kind: Literal["tryouts", "camp", "program", "offer"]
    title: str = Field(min_length=3, max_length=80)
    body: str = Field("", max_length=600)
    image: str = ""


class Registration(BaseDocument):
    academy_id: str
    academy_name: str
    academy_owner_id: str
    program_id: Optional[str] = None
    program_title: str = ""
    user_id: str
    user_name: str
    player_name: str
    player_age: int
    phone: str
    note: str = ""
    status: Literal["pending", "accepted", "rejected"] = "pending"
    decision_note: str = ""
    created_at: str = Field(default_factory=now_iso)


class RegisterIn(BaseModel):
    program_id: Optional[str] = None
    player_name: str = Field(min_length=2, max_length=60)
    player_age: int = Field(ge=3, le=60)
    phone: str = Field(min_length=8, max_length=20)
    note: str = Field("", max_length=300)


def academy_out(a: Academy, programs: int = 0) -> dict:
    return {**a.model_dump(), "cover": a.cover or GAME_IMG.get((a.sports or ["football"])[0], ""), "gender_label": GENDER_AR[a.gender], "programs_count": programs}


def ann_out(x: Announcement) -> dict:
    paid = bool(x.featured_until and x.featured_until > now_iso())
    return {**x.model_dump(), "kind_label": KIND_AR[x.kind], "gender_label": GENDER_AR.get(x.academy_gender, ""), "is_featured": x.featured or paid}


def km(a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b_lng - a_lng) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def check_ages(lo: int, hi: int):
    if lo > hi:
        raise HTTPException(400, "الحد الأدنى للعمر أكبر من الأعلى")


async def my_academy_partner(user: User) -> store.Partner:
    p = await store.my_partner(user)
    if not p or p.business_type != ACADEMY_TYPE:
        raise HTTPException(403, "لوحة الأكاديمية متاحة لشركاء الأكاديميات فقط")
    return p


async def my_academy(user: User) -> Academy:
    p = await my_academy_partner(user)
    doc = await db.academies.find_one({"partner_id": p.id})
    if not doc:
        raise HTTPException(400, "أنشئ ملف الأكاديمية أولاً")
    return Academy.from_mongo(doc)


# ---------- Public ----------
@router.get("/academies")
async def list_academies(user: CurrentUser, sport: str = "", city: str = "", region: str = "", age: Optional[int] = None, gender: str = ""):
    q: dict = {}
    if sport:
        q["sports"] = sport
    if city:
        q["city"] = city
    if region:
        q["region"] = region
    if age is not None:
        q.update(age_min={"$lte": age}, age_max={"$gte": age})
    if gender in GENDER_AR:
        q["gender"] = gender
    docs = await db.academies.find(q).sort("created_at", -1).to_list(100)
    counts = {d["_id"]: d["n"] async for d in db.academy_programs.aggregate([{"$group": {"_id": "$academy_id", "n": {"$sum": 1}}}])}
    return [academy_out(Academy.from_mongo(d), counts.get(str(d["_id"]), 0)) for d in docs]


@router.get("/academies/{aid}")
async def get_academy(aid: str, user: CurrentUser):
    doc = await db.academies.find_one({"_id": oid(aid)})
    if not doc:
        raise HTTPException(404, "الأكاديمية غير موجودة")
    progs = [Program.from_mongo(p).model_dump() async for p in db.academy_programs.find({"academy_id": aid}).sort("created_at", 1)]
    anns = [ann_out(Announcement.from_mongo(x)) async for x in db.academy_announcements.find({"academy_id": aid}).sort("created_at", -1)]
    mine = [Registration.from_mongo(r).model_dump() async for r in db.academy_registrations.find({"academy_id": aid, "user_id": user.id}).sort("created_at", -1)]
    a = Academy.from_mongo(doc)
    return {**academy_out(a, len(progs)), "programs": progs, "announcements": anns, "my_registrations": mine,
            "can_register": GENDER_FOR.get(user.gender or "") == a.gender}


@router.post("/academies/{aid}/register")
async def register(aid: str, body: RegisterIn, user: CurrentUser):
    doc = await db.academies.find_one({"_id": oid(aid)})
    if not doc:
        raise HTTPException(404, "الأكاديمية غير موجودة")
    a = Academy.from_mongo(doc)
    if not user.gender:
        raise HTTPException(400, "أكمل بيانات ملفك (الجنس وتاريخ الميلاد) أولاً")
    if GENDER_FOR[user.gender] != a.gender:  # no-mixing rule
        raise HTTPException(403, f"هذه الأكاديمية مخصصة لـ{GENDER_AR[a.gender]} فقط")
    prog = None
    if body.program_id:
        p = await db.academy_programs.find_one({"_id": oid(body.program_id), "academy_id": aid})
        if not p:
            raise HTTPException(400, "البرنامج غير موجود")
        prog = Program.from_mongo(p)
    lo, hi = (prog.age_min, prog.age_max) if prog else (a.age_min, a.age_max)
    if not lo <= body.player_age <= hi:
        raise HTTPException(400, f"العمر المسموح من {lo} إلى {hi} سنة")
    if await db.academy_registrations.find_one({"academy_id": aid, "user_id": user.id, "program_id": body.program_id, "status": "pending",
                                                "player_name": body.player_name.strip()}):
        raise HTTPException(400, "لديك طلب تسجيل قيد المراجعة")
    r = Registration(academy_id=aid, academy_name=a.name, academy_owner_id=a.owner_user_id, program_id=body.program_id,
                     program_title=prog.title if prog else "", user_id=user.id, user_name=user.name,
                     player_name=body.player_name.strip(), player_age=body.player_age, phone=body.phone, note=body.note)
    r.id = str((await db.academy_registrations.insert_one(r.to_mongo())).inserted_id)
    await notify(a.owner_user_id, "academy", "طلب تسجيل جديد", f"{r.player_name} ({r.player_age} سنة) يطلب التسجيل" + (f" في {r.program_title}" if r.program_title else ""), None)
    return r.model_dump()


@router.get("/me/academy-registrations")
async def my_registrations(user: CurrentUser):
    return [Registration.from_mongo(r).model_dump() async for r in db.academy_registrations.find({"user_id": user.id}).sort("created_at", -1)]


@router.get("/featured/announcements")
async def featured_announcements(user: CurrentUser, region: str = "", city: str = "", lat: Optional[float] = None, lng: Optional[float] = None):
    """Featured (manual or paid) announcements for the user's gender section and area (selected city/region, else within 100 km, else all)."""
    q: dict = {"$or": [{"featured": True}, {"featured_until": {"$gt": now_iso()}}]}
    if user.gender in GENDER_FOR:
        q["academy_gender"] = GENDER_FOR[user.gender]
    docs = await db.academy_announcements.find(q).sort("created_at", -1).to_list(50)
    acads = {str(a["_id"]): a async for a in db.academies.find({"_id": {"$in": [ObjectId(d["academy_id"]) for d in docs]}})}
    out = []
    for d in docs:
        a = acads.get(d["academy_id"])
        if not a:
            continue
        if city and a.get("city") != city:
            continue
        if region and not city and a.get("region") != region:
            continue
        if not (region or city) and lat is not None and lng is not None and a.get("lat") is not None and km(lat, lng, a["lat"], a["lng"]) > 100:
            continue
        out.append(ann_out(Announcement.from_mongo(d)))
    return out[:10]


# ---------- Academy dashboard ----------
@router.get("/manage/academy")
async def manage_academy(user: CurrentUser):
    p = await my_academy_partner(user)
    doc = await db.academies.find_one({"partner_id": p.id})
    if not doc:
        return {"academy": None, "partner": {"company_name": p.company_name, "city": p.city, "phone": p.phone}}
    aid = str(doc["_id"])
    return {"week_price": await week_price(), "academy": academy_out(Academy.from_mongo(doc)), "partner": {"company_name": p.company_name, "city": p.city, "phone": p.phone},
            "programs": [Program.from_mongo(x).model_dump() async for x in db.academy_programs.find({"academy_id": aid}).sort("created_at", 1)],
            "announcements": [ann_out(Announcement.from_mongo(x)) async for x in db.academy_announcements.find({"academy_id": aid}).sort("created_at", -1)]}


@router.put("/manage/academy")
async def save_academy(body: AcademyIn, user: CurrentUser):
    p = await my_academy_partner(user)
    check_ages(body.age_min, body.age_max)
    data = body.model_dump()
    existing = await db.academies.find_one({"partner_id": p.id})
    if existing:
        await db.academies.update_one({"_id": existing["_id"]}, {"$set": data})
        await db.academy_announcements.update_many({"academy_id": str(existing["_id"])}, {"$set": {"academy_name": body.name, "academy_gender": body.gender, "city": body.city}})
    else:
        await db.academies.insert_one(Academy(partner_id=p.id, owner_user_id=user.id, **data).to_mongo())
    return await manage_academy(user)


async def own(coll, xid: str, academy_id: str) -> dict:
    doc = await coll.find_one({"_id": oid(xid), "academy_id": academy_id})
    if not doc:
        raise HTTPException(404, "غير موجود")
    return doc


@router.post("/manage/academy/programs")
async def add_program(body: ProgramIn, user: CurrentUser):
    a = await my_academy(user)
    check_ages(body.age_min, body.age_max)
    p = Program(academy_id=a.id, **body.model_dump())
    p.id = str((await db.academy_programs.insert_one(p.to_mongo())).inserted_id)
    return p.model_dump()


@router.put("/manage/academy/programs/{pid}")
async def edit_program(pid: str, body: ProgramIn, user: CurrentUser):
    a = await my_academy(user)
    check_ages(body.age_min, body.age_max)
    doc = await own(db.academy_programs, pid, a.id)
    await db.academy_programs.update_one({"_id": doc["_id"]}, {"$set": body.model_dump()})
    return {"ok": True}


@router.delete("/manage/academy/programs/{pid}")
async def delete_program(pid: str, user: CurrentUser):
    a = await my_academy(user)
    doc = await own(db.academy_programs, pid, a.id)
    await db.academy_programs.delete_one({"_id": doc["_id"]})
    return {"ok": True}


@router.post("/manage/academy/announcements")
async def add_announcement(body: AnnouncementIn, user: CurrentUser):
    a = await my_academy(user)
    x = Announcement(academy_id=a.id, academy_name=a.name, academy_gender=a.gender, city=a.city, **body.model_dump())
    x.id = str((await db.academy_announcements.insert_one(x.to_mongo())).inserted_id)
    return ann_out(x)


@router.put("/manage/academy/announcements/{xid}")
async def edit_announcement(xid: str, body: AnnouncementIn, user: CurrentUser):
    a = await my_academy(user)
    doc = await own(db.academy_announcements, xid, a.id)
    await db.academy_announcements.update_one({"_id": doc["_id"]}, {"$set": body.model_dump()})
    return {"ok": True}


@router.delete("/manage/academy/announcements/{xid}")
async def delete_announcement(xid: str, user: CurrentUser):
    a = await my_academy(user)
    doc = await own(db.academy_announcements, xid, a.id)
    await db.academy_announcements.delete_one({"_id": doc["_id"]})
    return {"ok": True}


@router.get("/manage/academy/registrations")
async def academy_registrations(user: CurrentUser):
    a = await my_academy(user)
    return [Registration.from_mongo(r).model_dump() async for r in db.academy_registrations.find({"academy_id": a.id}).sort("created_at", -1).limit(200)]


class DecideIn(BaseModel):
    accept: bool
    note: str = Field("", max_length=300)


@router.post("/manage/academy/registrations/{rid}/decide")
async def decide_registration(rid: str, body: DecideIn, user: CurrentUser):
    a = await my_academy(user)
    r = await db.academy_registrations.find_one_and_update({"_id": oid(rid), "academy_id": a.id, "status": "pending"},
                                                           {"$set": {"status": "accepted" if body.accept else "rejected", "decision_note": body.note}})
    if not r:
        raise HTTPException(400, "الطلب غير موجود أو تمت معالجته")
    msg = f"قبلت {a.name} تسجيل {r['player_name']}" if body.accept else f"اعتذرت {a.name} عن تسجيل {r['player_name']}"
    await notify(r["user_id"], "academy_registration", "تم قبول التسجيل" if body.accept else "لم يتم قبول التسجيل", msg + (f" — {body.note}" if body.note else ""), a.id)
    return {"ok": True}


# ---------- Weekly paid featuring of an announcement (Stripe) ----------
async def week_price() -> float:
    return float((await app_settings()).get("ann_week_price", 30))


class FeatureIn(BaseModel):
    weeks: int = Field(ge=1, le=4)
    return_url: Optional[str] = None


@router.post("/manage/academy/announcements/{xid}/feature")
async def buy_feature(xid: str, body: FeatureIn, request: Request, user: CurrentUser):
    a = await my_academy(user)
    doc = await own(db.academy_announcements, xid, a.id)
    price = round(await week_price() * body.weeks, 2)
    res = await db.ann_feature_purchases.insert_one({"announcement_id": str(doc["_id"]), "academy_id": a.id, "user_id": user.id, "weeks": body.weeks,
                                                     "price": price, "status": "pending", "created_at": now_iso()})
    pid = str(res.inserted_id)
    session = await store.start_checkout(request, price, body.return_url, "ann_feature", pid, user.id)
    await db.ann_feature_purchases.update_one({"_id": res.inserted_id}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "ann_feature", pid, user.id, price)
    return {"purchase": {"id": pid, "price": price}, "checkout_url": session.url, "session_id": session.session_id}


async def on_feature_paid(tx: dict):
    p = await db.ann_feature_purchases.find_one_and_update({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    if not p:
        return
    x = await db.academy_announcements.find_one({"_id": ObjectId(p["announcement_id"])})
    if not x:
        return
    now = datetime.now(timezone.utc)
    cur = x.get("featured_until")
    base = datetime.fromisoformat(cur) if cur and cur > now.isoformat() else now  # extend, else start now
    until = (base + timedelta(weeks=p["weeks"])).isoformat()
    await db.academy_announcements.update_one({"_id": x["_id"]}, {"$set": {"featured_until": until}})
    await notify(p["user_id"], "academy", "تم تمييز الإعلان", f"«{x['title']}» مميز حتى {until[:10]}", None)


async def on_feature_expired(tx: dict):
    await db.ann_feature_purchases.update_one({"_id": ObjectId(tx["ref_id"]), "status": "pending"}, {"$set": {"status": "expired"}})


store.PAID_HANDLERS["ann_feature"] = on_feature_paid
store.EXPIRE_HANDLERS["ann_feature"] = on_feature_expired


class PriceIn(BaseModel):
    price: float = Field(gt=0, le=100000)


@router.put("/admin/ann-week-price")
async def set_week_price(body: PriceIn, user: CurrentUser):
    store.require_owner(user)
    await db.settings.update_one({"key": "app"}, {"$set": {"ann_week_price": body.price}}, upsert=True)
    return {"ok": True}


@router.get("/admin/ann-week-price")
async def get_week_price(user: CurrentUser):
    store.require_owner(user)
    return {"price": await week_price()}


# ---------- Owner ----------
@router.get("/admin/announcements")
async def admin_announcements(user: CurrentUser):
    store.require_owner(user)
    return [ann_out(Announcement.from_mongo(x)) async for x in db.academy_announcements.find().sort("created_at", -1).limit(200)]


class OnIn(BaseModel):
    on: bool


@router.put("/admin/announcements/{xid}/featured")
async def feature_announcement(xid: str, body: OnIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.academy_announcements.update_one({"_id": oid(xid)}, {"$set": {"featured": body.on}})
    if not res.matched_count:
        raise HTTPException(404, "الإعلان غير موجود")
    return {"ok": True}


# ---------- Demo academy ----------
DEMO = {"email": "academy@leabatna.com", "password": "Academy123", "name": "مدير أكاديمية النجوم", "company": "أكاديمية النجوم - تجريبي"}


async def seed_demo_academy():
    u = await db.users.find_one({"email": DEMO["email"]})
    uid = str(u["_id"]) if u else str((await db.users.insert_one(User(
        name=DEMO["name"], email=DEMO["email"], password_hash=hash_password(DEMO["password"]), role="partner", dob="1985-03-12", gender="male",
        pledge_version=(await app_settings())["pledge_version"], pledge_accepted_at=now_iso()).to_mongo())).inserted_id)
    p = await db.partners.find_one({"user_id": uid})
    if p:
        pid = str(p["_id"])
    else:
        partner = store.Partner(user_id=uid, user_name=DEMO["name"], company_name=DEMO["company"], contact_name=DEMO["name"], phone="0555555555",
                                email=DEMO["email"], city="جدة", business_type=ACADEMY_TYPE, offering="أكاديمية كرة قدم وبادل للناشئين (حساب تجريبي)",
                                status="approved", contract=store.Contract(commission_percent=0, discount_percent=0, start_date=date.today().isoformat(),
                                                                         notes="عقد أكاديمية تجريبي — رسوم شهرية للعلم فقط", monthly_fee=0),
                                decided_at=now_iso(), description="أكاديمية تجريبية لتجربة التسجيل في لعبتنا")
        pid = str((await db.partners.insert_one(partner.to_mongo())).inserted_id)
    if await db.academies.find_one({"partner_id": pid}):
        return
    a = Academy(partner_id=pid, owner_user_id=uid, name=DEMO["company"], description="تدريب احترافي لكرة القدم والبادل للبنين من 6 إلى 16 سنة بإشراف مدربين معتمدين — حساب تجريبي",
                cover=GAME_IMG["football"], sports=["football", "padel"], age_min=6, age_max=16, gender="boys",
                region="منطقة مكة المكرمة", city="جدة", district="الشاطئ", lat=21.5810, lng=39.1090, phone="0555555555", is_demo=True)
    aid = str((await db.academies.insert_one(a.to_mongo())).inserted_id)
    for t, sport, lo, hi, sch, price in [("برنامج البراعم - كرة قدم", "football", 6, 10, "الأحد والثلاثاء 5-6 م", "350 ر.س شهرياً (يُدفع للأكاديمية)"),
                                         ("بادل الناشئين", "padel", 11, 16, "الإثنين والأربعاء 6-7 م", "450 ر.س شهرياً (يُدفع للأكاديمية)")]:
        await db.academy_programs.insert_one(Program(academy_id=aid, title=t, sport=sport, age_min=lo, age_max=hi, schedule=sch, price_info=price,
                                                     description="تدريب أساسيات ومهارات مع تقييم دوري").to_mongo())
    for kind, title, body, feat in [("tryouts", "اختبارات قبول فريق تحت 14", "اختبارات مفتوحة يوم السبت القادم 4 م في ملعب الأكاديمية", True),
                                    ("camp", "معسكر الصيف المكثف", "معسكر لمدة أسبوعين لتطوير المهارات — المقاعد محدودة", False)]:
        await db.academy_announcements.insert_one(Announcement(academy_id=aid, academy_name=a.name, academy_gender=a.gender, city=a.city, kind=kind,
                                                               title=title, body=body, featured=feat).to_mongo())


__all__ = ["router", "seed_demo_academy"]
