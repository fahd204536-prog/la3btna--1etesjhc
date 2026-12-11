from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import os as _os  # noqa: E402

if _os.environ.get("SENTRY_DSN"):  # optional server error tracking; nothing is sent without a DSN
    import sentry_sdk  # noqa: E402

    sentry_sdk.init(dsn=_os.environ["SENTRY_DSN"], environment=_os.environ.get("SENTRY_ENV", "production"),
                    traces_sample_rate=0.0, send_default_pii=False)

import asyncio
import logging
import os
from contextlib import suppress
from datetime import date, datetime, timezone, timedelta
from typing import Annotated, Any, List, Literal, Optional

import bcrypt
import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator
from pymongo import ASCENDING, IndexModel
from pymongo.errors import DuplicateKeyError
from starlette.middleware.cors import CORSMiddleware

from seed_data import GAMES, REGIONS, SEED_AUDIENCE, SEED_PROFILES, SEED_USERS, extra_seed_activities, seed_activities

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALGORITHM = "HS256"

INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "games": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "payment_refs": [IndexModel([("session_id", ASCENDING)], name="session_id", unique=True),
                     IndexModel([("provider", ASCENDING), ("provider_id", ASCENDING)], name="provider_id")],
    "activities": [
        IndexModel([("starts_at", ASCENDING)], name="starts_at"),
        IndexModel([("game_key", ASCENDING), ("city", ASCENDING)], name="game_city"),
        IndexModel([("region", ASCENDING)], name="region"),
        IndexModel([("organizer_id", ASCENDING)], name="organizer"),
        IndexModel([("participants", ASCENDING)], name="participants"),
    ],
    "join_requests": [
        IndexModel([("activity_id", ASCENDING), ("user_id", ASCENDING)], name="activity_user", unique=True),
        IndexModel([("organizer_id", ASCENDING), ("status", ASCENDING)], name="organizer_status"),
    ],
    "notifications": [IndexModel([("user_id", ASCENDING), ("created_at", ASCENDING)], name="user_created")],
    "partners": [IndexModel([("user_id", ASCENDING)], name="user"), IndexModel([("status", ASCENDING)], name="status")],
    "products": [IndexModel([("active", ASCENDING), ("source", ASCENDING), ("category", ASCENDING)], name="browse"),
                 IndexModel([("partner_id", ASCENDING)], name="partner")],
    "orders": [IndexModel([("user_id", ASCENDING)], name="user"), IndexModel([("partner_ids", ASCENDING)], name="partners"),
               IndexModel([("session_id", ASCENDING)], name="session")],
    "files": [IndexModel([("storage_path", ASCENDING)], name="path", unique=True)],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)


# ---------- Models ----------
PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc)

    def to_mongo(self) -> dict:
        data = self.model_dump(by_alias=True, exclude={"id"})
        data.pop("_id", None)
        return data

    def out(self) -> dict:
        d = self.model_dump(exclude={"password_hash"})
        if "dob" in d:
            d["age"] = age_of(d.get("dob"))
        return d


def age_of(dob: Optional[str]) -> Optional[int]:
    if not dob:
        return None
    b = date.fromisoformat(dob)
    t = date.today()
    return t.year - b.year - ((t.month, t.day) < (b.month, b.day))


def validate_dob(d: date) -> str:
    a = age_of(d.isoformat())
    if a is None or a < 6 or a > 100:
        raise ValueError("العمر يجب أن يكون بين 6 و 100 سنة")
    return d.isoformat()


Gender = Literal["male", "female"]
GENDER_AR = {"male": "ذكر", "female": "أنثى"}
AUDIENCE_FOR = {"male": "men", "female": "women"}
AUDIENCE_AR = {"men": "رجال فقط", "women": "نساء فقط", "open": "مفتوح للجميع"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class User(BaseDocument):
    name: str
    email: str
    password_hash: str = ""
    role: Literal["user", "partner", "owner"] = "user"
    dob: Optional[str] = None
    gender: Optional[Gender] = None
    photo: str = ""
    photo_visibility: Literal["all", "shared", "none"] = "all"
    status: Literal["active", "suspended", "banned", "deleted"] = "active"
    suspended_until: Optional[str] = None
    pledge_version: int = 0
    pledge_accepted_at: Optional[str] = None
    lang: Literal["ar", "en"] = "ar"
    levels: dict = {}  # game_key -> beginner|amateur|intermediate|advanced|pro
    ref_code: Optional[str] = None
    referred_by: Optional[str] = None
    email_verified: bool = True  # new signups start False until the email code is entered
    otp_exempt: bool = False
    token_version: int = 0  # bumped on password change/reset: older tokens stop working
    created_at: str = Field(default_factory=now_iso)


class Game(BaseDocument):
    key: str
    name: str
    icon: str
    image: str = ""
    order: int = 0
    gender_policy: Literal["separate", "open"] = "separate"
    hidden: bool = False
    allow_unlimited: bool = False


class Activity(BaseDocument):
    game_key: str
    title: str
    description: str = ""
    mode: Literal["in_person", "remote"]
    region: str = ""
    city: str = ""
    district: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    platform: str = ""
    starts_at: str
    max_participants: int
    unlimited: bool = False  # «عدد مفتوح بلا حد» (games with allow_unlimited)
    min_level: Optional[str] = None  # minimum level (soft rule: organizer decides)
    age_min: Optional[int] = None
    age_max: Optional[int] = None
    audience: Literal["men", "women", "open"] = "open"
    organizer_id: str
    organizer_name: str
    participants: List[str] = []
    status: Literal["open", "confirmed", "cancelled"] = "open"
    cancel_reason: str = ""
    confirmed_at: Optional[str] = None
    booking_id: Optional[str] = None
    cost_total: Optional[float] = None
    share_amount: Optional[float] = None
    featured_women: bool = False
    reminded_for: Optional[str] = None  # starts_at the T-60 reminder was sent for
    seed: bool = False
    created_at: str = Field(default_factory=now_iso)


class JoinRequest(BaseDocument):
    activity_id: str
    activity_title: str
    organizer_id: str
    user_id: str
    user_name: str
    status: Literal["pending", "accepted", "rejected"] = "pending"
    created_at: str = Field(default_factory=now_iso)


class Notification(BaseDocument):
    user_id: str
    type: str
    title: str
    body: str
    activity_id: Optional[str] = None
    read: bool = False
    created_at: str = Field(default_factory=now_iso)


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    dob: date
    gender: Gender

    @field_validator("dob")
    @classmethod
    def check_dob(cls, v: date) -> date:
        validate_dob(v)
        return v


class RegisterIn(ProfileIn):
    email: EmailStr
    password: str
    pledge_accepted: bool = False
    ref_code: Optional[str] = Field(None, max_length=20)
    lang: Literal["ar", "en"] = "ar"

    @field_validator("password")
    @classmethod
    def strong(cls, v: str) -> str:
        import security  # noqa: PLC0415
        return security.check_strength(v)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


LEVELS = ["beginner", "amateur", "intermediate", "advanced", "pro"]


def fit_warnings(a: dict, level: Optional[str], age: Optional[int]) -> list:
    """Soft checks shown to the organizer (never auto-block)."""
    w = []
    if a.get("min_level") and (not level or LEVELS.index(level) < LEVELS.index(a["min_level"])):
        w.append("المستوى أقل من المطلوب" if level else "لم يحدد مستواه")
    if age is not None and ((a.get("age_min") and age < a["age_min"]) or (a.get("age_max") and age > a["age_max"])):
        w.append("خارج الفئة العمرية")
    return w


UNLIMITED_CAP = 10000  # internal capacity for «عدد مفتوح»


class ActivityIn(BaseModel):
    game_key: str
    title: str = Field(min_length=3, max_length=80)
    description: str = Field(default="", max_length=500)
    mode: Literal["in_person", "remote"]
    region: str = ""
    city: str = ""
    district: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None
    platform: str = ""
    starts_at: datetime
    max_participants: int = Field(ge=2, le=100)
    unlimited: bool = False
    min_level: Optional[Literal["beginner", "amateur", "intermediate", "advanced", "pro"]] = None
    age_min: Optional[int] = Field(None, ge=5, le=99)
    age_max: Optional[int] = Field(None, ge=5, le=99)
    audience: Optional[Literal["men", "women"]] = None
    booking_id: Optional[str] = None


OLD_PLEDGE = "أتعهد بالالتزام بالمواعيد واحترام جميع المشاركين والحضور عند تأكيد مشاركتي، وأتحمّل إيقاف أو شطب حسابي عند تكرار المخالفات."
DEFAULT_PLEDGE = OLD_PLEDGE + " وأتعهد بسداد رسوم تأكيد الحجز المستحقة عليّ داخل التطبيق."


DEFAULT_PLEDGE_EN = ("I pledge to show up on time, respect all players and the rules of the game, keep the gender rules of each activity, "
                     "pay my commitment fees, and accept that repeated no-shows or bad behaviour may lead to suspension.")

async def app_settings() -> dict:
    doc = await db.settings.find_one({"key": "app"})
    if not doc:
        doc = {"key": "app", "pledge_text": DEFAULT_PLEDGE, "pledge_version": 1, "complaint_threshold": 3, "confirm_fee": 0.5, "debt_limit": 5}
        await db.settings.update_one({"key": "app"}, {"$setOnInsert": doc}, upsert=True)
    elif doc.get("pledge_text") == OLD_PLEDGE:  # one-time upgrade: pledge now covers confirmation fees → new version
        doc.update(pledge_text=DEFAULT_PLEDGE, pledge_version=doc["pledge_version"] + 1, confirm_fee=doc.get("confirm_fee", 0.5), debt_limit=doc.get("debt_limit", 5))
        await db.settings.update_one({"key": "app"}, {"$set": {k: doc[k] for k in ("pledge_text", "pledge_version", "confirm_fee", "debt_limit")}})
    return doc


def check_status(doc: dict):
    """Banned / suspended accounts are blocked at login and on every authenticated request."""
    st = doc.get("status", "active")
    if st == "deleted":
        raise HTTPException(401, "الحساب محذوف")
    if st == "banned":
        raise HTTPException(403, "تم شطب حسابك نهائياً بسبب مخالفات متكررة")
    if st == "suspended" and (doc.get("suspended_until") or "") > now_iso():
        until = (doc["suspended_until"] or "")[:10]
        raise HTTPException(403, f"حسابك موقوف مؤقتاً حتى {until}")


# ---------- Auth helpers ----------
def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()


def verify_password(p: str, h: str) -> bool:
    return bcrypt.checkpw(p.encode(), h.encode())


def create_token(user_id: str, token_version: int = 0) -> str:
    payload = {"sub": user_id, "type": "access", "tv": token_version, "exp": datetime.now(timezone.utc) + timedelta(days=30)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


async def get_current_user(request: Request) -> User:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "غير مصرح")
    try:
        payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.InvalidTokenError:
        raise HTTPException(401, "انتهت الجلسة")
    doc = await db.users.find_one({"_id": ObjectId(payload["sub"])})
    if not doc:
        raise HTTPException(401, "المستخدم غير موجود")
    if payload.get("tv", 0) != doc.get("token_version", 0):  # password changed since this token was issued
        raise HTTPException(401, "انتهت الجلسة — سجّل دخولك من جديد")
    check_status(doc)
    return User.from_mongo(doc)


CurrentUser = Annotated[User, Depends(get_current_user)]


def oid(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(404, "غير موجود")
    return ObjectId(value)


async def notify(user_id: str, type_: str, title: str, body: str, activity_id: str):
    import i18n  # noqa: PLC0415
    u = await db.users.find_one({"_id": ObjectId(user_id)}, {"lang": 1}) if ObjectId.is_valid(user_id) else None
    if (u or {}).get("lang") == "en":  # texts in the recipient's language (title + body)
        title, body = i18n.en(title), i18n.en(body)
    await db.notifications.insert_one(
        Notification(user_id=user_id, type=type_, title=title, body=body, activity_id=activity_id).to_mongo()
    )
    import push  # noqa: PLC0415
    push.push_later(user_id, type_, title, body, activity_id)  # best-effort remote push to the user's devices


def activity_out(a: Activity) -> dict:
    d = a.model_dump(exclude={"seed"})
    d["participants_count"] = len(a.participants)
    d["is_full"] = not a.unlimited and len(a.participants) >= a.max_participants
    return d


# ---------- App ----------
app = FastAPI()
api = APIRouter(prefix="/api")


@api.get("/")
async def root():
    return {"message": "Leabatna API"}


@api.post("/auth/register")
async def register(body: RegisterIn, request: Request):
    import security  # noqa: PLC0415
    await security.rate_limit("register", security.client_ip(request))
    email = body.email.lower()
    if not body.pledge_accepted:
        raise HTTPException(400, "يجب الموافقة على التعهد لإنشاء الحساب")
    if await db.banned_emails.find_one({"email": email}):
        raise HTTPException(403, "لا يمكن التسجيل بهذا البريد الإلكتروني")
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "البريد الإلكتروني مستخدم مسبقاً")
    cfg = await app_settings()
    ref = await db.users.find_one({"ref_code": body.ref_code.strip().upper()}, {"_id": 1}) if body.ref_code and body.ref_code.strip() else None
    user = User(name=body.name.strip(), email=email, password_hash=hash_password(body.password), email_verified=False,
                referred_by=str(ref["_id"]) if ref else None, lang=body.lang,
                dob=body.dob.isoformat(), gender=body.gender, pledge_version=cfg["pledge_version"], pledge_accepted_at=now_iso())
    res = await db.users.insert_one(user.to_mongo())
    if security.EMAIL_VERIFICATION_DISABLED:  # testing only: no email code, signed in at once
        await account.carry_over_dues(res.inserted_id, email)
        await db.users.update_one({"_id": res.inserted_id}, {"$set": {"email_verified": True}})
        doc = await db.users.find_one({"_id": res.inserted_id})
        await security.p6c.reward_referral(doc)
        return await security.issue(doc)
    try:  # email must be verified before the first token
        out = await security.start_otp({"_id": res.inserted_id, "email": email, "name": user.name, "lang": body.lang}, "signup")
    except HTTPException:
        await db.users.delete_one({"_id": res.inserted_id})  # let the user retry signup
        raise
    await account.carry_over_dues(res.inserted_id, email)  # dues left by a deleted account with this email
    return out


async def me_out(user: User) -> dict:
    cfg = await app_settings()
    if not user.ref_code:  # personal invite code («شارك واربح»), created lazily
        import secrets as _s  # noqa: PLC0415
        user.ref_code = "L" + _s.token_hex(3).upper()
        await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"ref_code": user.ref_code}})
    d = user.out()
    d["pledge_required"] = user.pledge_version < cfg["pledge_version"]
    d["pledge_text"] = cfg["pledge_text"]
    d["pledge_text_en"] = cfg.get("pledge_text_en") or DEFAULT_PLEDGE_EN
    return d


@api.get("/pledge")
async def get_pledge():
    cfg = await app_settings()
    return {"text": cfg["pledge_text"], "version": cfg["pledge_version"]}


@api.post("/auth/pledge")
async def accept_pledge(user: CurrentUser):
    cfg = await app_settings()
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"pledge_version": cfg["pledge_version"], "pledge_accepted_at": now_iso()}})
    return {"ok": True}


@api.get("/auth/me")
async def me(user: CurrentUser):
    return await me_out(user)


@api.patch("/auth/me")
async def update_me(body: ProfileIn, user: CurrentUser):
    if user.gender and body.gender != user.gender:  # gender is locked once set (activities are gender-restricted)
        raise HTTPException(400, "لا يمكن تغيير الجنس بعد تحديده، تواصل مع الدعم")
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": {"name": body.name.strip(), "dob": body.dob.isoformat(), "gender": body.gender}})
    return await me_out(User.from_mongo(await db.users.find_one({"_id": ObjectId(user.id)})))


class GamePolicyIn(BaseModel):
    gender_policy: Literal["separate", "open"]


@api.patch("/admin/games/{key}")
async def set_game_policy(key: str, body: GamePolicyIn, user: CurrentUser):
    if user.role != "owner":
        raise HTTPException(403, "هذه الصفحة للمالك فقط")
    res = await db.games.find_one_and_update({"key": key}, {"$set": {"gender_policy": body.gender_policy}}, return_document=True)
    if not res:
        raise HTTPException(404, "اللعبة غير موجودة")
    return Game.from_mongo(res).model_dump()


@api.get("/games")
async def list_games(request: Request):
    import p7  # noqa: PLC0415
    docs = await db.games.find({"hidden": {"$ne": True}}).sort("order", 1).to_list(100)
    en = p7.lang_of(request) == "en"
    return [{**Game.from_mongo(d).model_dump(), **({"name": d.get("name_en") or p7.GAME_EN.get(d["key"], d["name"])} if en else {})} for d in docs]



from fastapi.responses import JSONResponse as _JSONResponse  # noqa: E402
from starlette.exceptions import HTTPException as _SHTTPException  # noqa: E402


@app.exception_handler(Exception)
async def _unexpected_error(request: Request, exc: Exception):
    """Unhandled errors: logged with the path, and a JSON message the app can show (never the traceback)."""
    logging.getLogger("server").exception("Unhandled error on %s %s", request.method, request.url.path)
    import i18n  # noqa: PLC0415
    msg = "حدث خطأ غير متوقع، حاول مرة أخرى"
    if request.headers.get("accept-language", "").lower().startswith("en"):
        msg = i18n.en(msg)
    return _JSONResponse({"detail": msg}, status_code=500)


@app.exception_handler(_SHTTPException)
async def _localized_http_error(request: Request, exc: _SHTTPException):
    """Error messages in the caller's language (Accept-Language: en → English)."""
    import i18n  # noqa: PLC0415
    detail = exc.detail
    if isinstance(detail, str) and request.headers.get("accept-language", "").lower().startswith("en"):
        detail = i18n.en(detail)
    return _JSONResponse({"detail": detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))

@api.get("/regions")
async def list_regions():
    return REGIONS


@api.get("/activities")
async def list_activities(game: Optional[str] = None, region: Optional[str] = None, city: Optional[str] = None, mode: Optional[str] = None,
                          for_gender: Optional[str] = None):
    q: dict[str, Any] = {"starts_at": {"$gte": (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()}, "status": {"$ne": "cancelled"}}
    if game:
        q["game_key"] = game
    if region:
        q["region"] = region
    if city:
        q["city"] = city
    if mode:
        q["mode"] = mode
    if for_gender in AUDIENCE_FOR:
        q["audience"] = {"$in": [AUDIENCE_FOR[for_gender], "open"]}
    docs = await db.activities.find(q).sort("starts_at", 1).to_list(200)
    return [activity_out(Activity.from_mongo(d)) for d in docs]


@api.post("/activities")
async def create_activity(body: ActivityIn, user: CurrentUser):
    gdoc = await db.games.find_one({"key": body.game_key})
    if not gdoc:
        raise HTTPException(400, "اللعبة غير موجودة")
    if Game.from_mongo(gdoc).gender_policy == "separate":
        if body.audience not in ("men", "women"):
            raise HTTPException(400, "اختر الفئة: رجال فقط أو نساء فقط")
        audience = body.audience
    else:
        audience = "open"
    if body.mode == "in_person":
        if not (body.region and body.city):
            raise HTTPException(400, "اختر المنطقة والمدينة")
        if body.lat is None or body.lng is None:
            raise HTTPException(400, "حدد موقع الملعب على الخريطة")
    if body.age_min and body.age_max and body.age_min > body.age_max:
        raise HTTPException(400, "الحد الأدنى للعمر أكبر من الأعلى")
    if body.unlimited and not gdoc.get("allow_unlimited"):
        raise HTTPException(400, "العدد المفتوح غير متاح لهذه اللعبة")
    starts = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
    data = body.model_dump(exclude={"starts_at", "audience"})
    if body.unlimited:
        data["max_participants"] = UNLIMITED_CAP
    data["audience"] = audience
    if body.mode == "remote":
        data.update(lat=None, lng=None, district="")
    if body.booking_id:  # cost split for a pay-at-venue booking owned by the organizer
        b = await db.bookings.find_one({"_id": oid(body.booking_id), "user_id": user.id, "status": "confirmed"})
        if not b or b["payment_status"] == "paid":
            raise HTTPException(400, "الحجز غير صالح لتقسيم التكلفة")
        if await db.activities.find_one({"booking_id": body.booking_id}):
            raise HTTPException(400, "يوجد نشاط مرتبط بهذا الحجز")
        data.update(cost_total=b["price"], share_amount=round(b["price"] / data["max_participants"], 2) if not body.unlimited else b["price"])
    act = Activity(**data, starts_at=starts.astimezone(timezone.utc).isoformat(),
                   organizer_id=user.id, organizer_name=user.name, participants=[user.id])
    res = await db.activities.insert_one(act.to_mongo())
    act.id = str(res.inserted_id)
    return activity_out(act)


@api.get("/activities/{activity_id}")
async def get_activity(activity_id: str, user: CurrentUser):
    doc = await db.activities.find_one({"_id": oid(activity_id)})
    if not doc:
        raise HTTPException(404, "الفعالية غير موجودة")
    act = Activity.from_mongo(doc)
    users = await db.users.find({"_id": {"$in": [ObjectId(p) for p in act.participants]}}).to_list(200)
    by_id = {str(u["_id"]): u["name"] for u in users}
    out = activity_out(act)
    out["players"] = [{"id": p, "name": by_id.get(p, "لاعب"), "is_organizer": p == act.organizer_id} for p in act.participants]
    out["is_organizer"] = act.organizer_id == user.id
    out["is_participant"] = user.id in act.participants
    req = await db.join_requests.find_one({"activity_id": act.id, "user_id": user.id})
    out["my_request_status"] = req["status"] if req else None
    out["pending_count"] = await db.join_requests.count_documents({"activity_id": act.id, "status": "pending"})
    return out


@api.post("/activities/{activity_id}/join")
async def request_join(activity_id: str, user: CurrentUser):
    doc = await db.activities.find_one({"_id": oid(activity_id)})
    if not doc:
        raise HTTPException(404, "الفعالية غير موجودة")
    act = Activity.from_mongo(doc)
    if act.status == "cancelled":
        raise HTTPException(400, "أُلغيت هذه الفعالية")
    if act.organizer_id == user.id or user.id in act.participants:
        raise HTTPException(400, "أنت مشارك في هذه الفعالية")
    if await account.either_blocked(act.organizer_id, user.id):
        raise HTTPException(403, "لا يمكنك الانضمام لهذه الفعالية")
    if not act.unlimited and len(act.participants) >= act.max_participants:
        raise HTTPException(400, "الفعالية مكتملة")
    if act.audience != "open":
        if not user.gender:
            raise HTTPException(400, "أكمل بيانات ملفك (الجنس وتاريخ الميلاد) أولاً")
        if AUDIENCE_FOR[user.gender] != act.audience:
            raise HTTPException(400, f"هذه الفعالية مخصصة {'للرجال' if act.audience == 'men' else 'للنساء'} فقط")
    if act.starts_at < datetime.now(timezone.utc).isoformat():
        raise HTTPException(400, "انتهى موعد الفعالية")
    if act.booking_id:  # venue-linked activities need dues under the limit
        import fees  # noqa: PLC0415
        await fees.check_debt(user.id)
    existing = await db.join_requests.find_one({"activity_id": act.id, "user_id": user.id})
    if existing and existing["status"] != "rejected":
        raise HTTPException(400, "أرسلت طلباً مسبقاً")
    jr = JoinRequest(activity_id=act.id, activity_title=act.title, organizer_id=act.organizer_id,
                     user_id=user.id, user_name=user.name)
    if existing:
        await db.join_requests.update_one({"_id": existing["_id"]}, {"$set": {"status": "pending", "created_at": now_iso()}})
    else:
        try:
            await db.join_requests.insert_one(jr.to_mongo())
        except DuplicateKeyError:
            raise HTTPException(400, "أرسلت طلباً مسبقاً")
    await notify(act.organizer_id, "join_request", "طلب انضمام جديد",
                 f"{user.name} يريد الانضمام إلى «{act.title}»", act.id)
    return {"status": "pending"}


@api.get("/requests/incoming")
async def incoming_requests(user: CurrentUser, activity_id: Optional[str] = None, status: str = "pending"):
    q: dict[str, Any] = {"organizer_id": user.id, "status": status}
    if activity_id:
        q["activity_id"] = activity_id
    docs = await db.join_requests.find(q).sort("created_at", -1).to_list(200)
    users = await db.users.find({"_id": {"$in": [ObjectId(d["user_id"]) for d in docs]}}).to_list(200)
    by_id = {str(u["_id"]): u for u in users}
    acts = {str(a["_id"]): a async for a in db.activities.find({"_id": {"$in": [ObjectId(d["activity_id"]) for d in docs]}}, {"game_key": 1, "min_level": 1, "age_min": 1, "age_max": 1})}
    out = []
    for d in docs:
        r = JoinRequest.from_mongo(d).model_dump()
        u = by_id.get(r["user_id"], {})
        r["user_age"] = age_of(u.get("dob"))
        r["user_gender"] = u.get("gender")
        a = acts.get(r["activity_id"], {})
        r["user_level"] = (u.get("levels") or {}).get(a.get("game_key", ""))
        r["warnings"] = fit_warnings(a, r["user_level"], r["user_age"])
        out.append(r)
    import social  # noqa: PLC0415  (module imports server)
    ppl = await social.people(user, [r["user_id"] for r in out])
    for r in out:
        r["user_photo"] = ppl.get(r["user_id"], {}).get("photo", "")
        r["user_rating"] = ppl.get(r["user_id"], {}).get("rating")
    return out


async def decide(request_id: str, user: User, accept: bool):
    doc = await db.join_requests.find_one({"_id": oid(request_id)})
    if not doc or doc["organizer_id"] != user.id:
        raise HTTPException(404, "الطلب غير موجود")
    jr = JoinRequest.from_mongo(doc)
    if jr.status != "pending":
        raise HTTPException(400, "تمت معالجة الطلب مسبقاً")
    if accept:
        adoc = await db.activities.find_one({"_id": ObjectId(jr.activity_id)})
        udoc = await db.users.find_one({"_id": ObjectId(jr.user_id)})
        if adoc and adoc.get("audience", "open") != "open" and AUDIENCE_FOR.get((udoc or {}).get("gender")) != adoc["audience"]:
            raise HTTPException(400, f"لا يمكن القبول: الفعالية {'للرجال' if adoc['audience'] == 'men' else 'للنساء'} فقط")
        res = await db.activities.find_one_and_update(
            {"_id": ObjectId(jr.activity_id),
             "$expr": {"$lt": [{"$size": "$participants"}, "$max_participants"]}},
            {"$addToSet": {"participants": jr.user_id}},
            return_document=True,
        )
        if not res:
            raise HTTPException(400, "الفعالية مكتملة، لا يمكن قبول المزيد")
        await db.join_requests.update_one({"_id": doc["_id"]}, {"$set": {"status": "accepted"}})
        await notify(jr.user_id, "request_accepted", "تم قبول طلبك",
                     f"تم قبولك في «{jr.activity_title}»", jr.activity_id)
        if res.get("booking_id"):  # confirmation fee for venue-linked activities
            import fees  # noqa: PLC0415
            f = await fees.charge_fee(jr.user_id, f"تأكيد مشاركة «{jr.activity_title}»", jr.activity_id)
            import featured  # noqa: PLC0415
            b = await db.bookings.find_one({"_id": ObjectId(res["booking_id"])}, {"venue_id": 1})
            if b:
                await featured.accrue(b["venue_id"], res["booking_id"], jr.user_id)
            if f["added_to_dues"]:
                await notify(jr.user_id, "dues", "أكّد حجزك — رسوم جدية", f"أُضيفت {f['added_to_dues']:g} ريال لمستحقاتك (ادفع الآن أو لاحقاً)", jr.activity_id)
        if not res.get("unlimited") and len(res["participants"]) >= res["max_participants"] and res.get("status", "open") != "confirmed":
            await notify(user.id, "activity_full", "اكتمل العدد — أكّد المباراة", f"اكتمل عدد «{jr.activity_title}»، أكّد موعد اللعب", jr.activity_id)
        return {"status": "accepted", "participants_count": len(res["participants"])}
    await db.join_requests.update_one({"_id": doc["_id"]}, {"$set": {"status": "rejected"}})
    await notify(jr.user_id, "request_rejected", "تم رفض طلبك",
                 f"اعتذر المنظم عن قبولك في «{jr.activity_title}»", jr.activity_id)
    return {"status": "rejected"}


@api.post("/requests/{request_id}/accept")
async def accept_request(request_id: str, user: CurrentUser):
    return await decide(request_id, user, True)


@api.post("/requests/{request_id}/reject")
async def reject_request(request_id: str, user: CurrentUser):
    return await decide(request_id, user, False)


@api.get("/me/activities")
async def my_activities(user: CurrentUser):
    organized = await db.activities.find({"organizer_id": user.id}).sort("starts_at", 1).to_list(200)
    joined = await db.activities.find({"participants": user.id, "organizer_id": {"$ne": user.id}}).sort("starts_at", 1).to_list(200)
    reqs = await db.join_requests.find({"user_id": user.id}).sort("created_at", -1).to_list(200)
    return {
        "organized": [activity_out(Activity.from_mongo(d)) for d in organized],
        "joined": [activity_out(Activity.from_mongo(d)) for d in joined],
        "requests": [JoinRequest.from_mongo(d).model_dump() for d in reqs],
    }


@api.get("/notifications")
async def list_notifications(user: CurrentUser):
    docs = await db.notifications.find({"user_id": user.id}).sort("created_at", -1).to_list(100)
    return [Notification.from_mongo(d).model_dump() for d in docs]


@api.get("/notifications/unread-count")
async def unread_count(user: CurrentUser):
    n = await db.notifications.count_documents({"user_id": user.id, "read": False})
    p = await db.join_requests.count_documents({"organizer_id": user.id, "status": "pending"})
    return {"count": n, "pending_requests": p}


@api.post("/notifications/read-all")
async def read_all(user: CurrentUser):
    await db.notifications.update_many({"user_id": user.id, "read": False}, {"$set": {"read": True}})
    return {"ok": True}


import store  # noqa: E402  (imports names defined above)
import venues  # noqa: E402
import social  # noqa: E402
import fees  # noqa: E402
import featured  # noqa: E402
import admin_control  # noqa: E402
import stats  # noqa: E402
import academies  # noqa: E402
import geo  # noqa: E402
import security  # noqa: E402
import organizer  # noqa: E402
import p6c  # noqa: E402
import p7  # noqa: E402
import account  # noqa: E402
import legal  # noqa: E402
import push  # noqa: E402
import support  # noqa: E402
import places  # noqa: E402
import appconfig  # noqa: E402

app.include_router(api)
app.include_router(store.router)
app.include_router(venues.router)
app.include_router(social.router)
app.include_router(fees.router)
app.include_router(featured.router)
app.include_router(admin_control.router)
app.include_router(stats.router)
app.include_router(academies.router)
app.include_router(geo.router)
app.include_router(security.router)
app.include_router(organizer.router)
app.include_router(p6c.router)
app.include_router(p7.router)
app.include_router(account.router)
app.include_router(legal.router)
app.include_router(push.router)
app.include_router(support.router)
app.include_router(places.router)
app.include_router(appconfig.router)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


SEED_DEMO = os.environ.get("SEED_DEMO", "false").strip().lower() == "true"  # demo accounts/activities: development only


async def seed_games():
    for g in GAMES:  # games are owner-editable (name/icon/image/order/policy), so only set them on first insert
        await db.games.update_one({"key": g["key"]}, {"$setOnInsert": g}, upsert=True)
        await db.games.update_one({"key": g["key"], "gender_policy": {"$exists": False}}, {"$set": {"gender_policy": g["gender_policy"]}})
    await db.games.update_many({"allow_unlimited": {"$exists": False}}, [{"$set": {"allow_unlimited": {"$in": ["$key", ["hiking", "running"]]}}}])


async def ensure_owner():
    """Real owner account from env (OTP applies: it is NOT otp_exempt). Created once, never overwritten."""
    email, pwd = (os.environ.get("OWNER_EMAIL") or "").strip().lower(), os.environ.get("OWNER_PASSWORD") or ""
    if not email or not pwd or await db.users.find_one({"email": email}):
        return
    import security  # noqa: PLC0415
    try:
        security.check_strength(pwd)
    except ValueError as exc:
        logger.error("OWNER_PASSWORD rejected: %s", exc)
        return
    cfg = await app_settings()
    await db.users.insert_one(User(name=os.environ.get("OWNER_NAME", "المالك"), email=email, password_hash=hash_password(pwd), role="owner",
                                   email_verified=True, pledge_version=cfg["pledge_version"], pledge_accepted_at=now_iso()).to_mongo())
    logger.info("owner account created for %s", email)


async def seed_demo():
    ids = {}
    for u in SEED_USERS:
        doc = await db.users.find_one({"email": u["email"]})
        if not doc:
            res = await db.users.insert_one(User(name=u["name"], email=u["email"], password_hash=hash_password(u["password"]),
                                                 role="owner" if u["role"] == "owner" else "user", dob=u["dob"], gender=u["gender"]).to_mongo())
            ids[u["role"]] = (str(res.inserted_id), u["name"])
        else:
            ids[u["role"]] = (str(doc["_id"]), doc["name"])
    for email, dob, gender in SEED_PROFILES:
        await db.users.update_one({"email": email, "dob": None}, {"$set": {"dob": dob, "gender": gender}})
        await db.users.update_one({"email": email, "dob": {"$exists": False}}, {"$set": {"dob": dob, "gender": gender}})
    for title, aud in SEED_AUDIENCE.items():
        await db.activities.update_one({"seed": True, "title": title}, {"$set": {"audience": aud}})
    await db.activities.update_many({"audience": {"$exists": False}}, {"$set": {"audience": "open"}})
    org_id, org_name = ids["organizer"]
    for a in extra_seed_activities(datetime.now(timezone.utc)):  # hiking/running demo (open to all)
        if not await db.activities.find_one({"seed": True, "title": a["title"]}):
            await db.activities.insert_one(Activity(**a, organizer_id=org_id, organizer_name=org_name, participants=[org_id], seed=True).to_mongo())
    if await db.activities.count_documents({"seed": True, "game_key": {"$nin": ["hiking", "running"]}}) == 0:
        for a in seed_activities(datetime.now(timezone.utc)):
            await db.activities.insert_one(Activity(**a, organizer_id=org_id, organizer_name=org_name,
                                                    participants=[org_id], seed=True).to_mongo())


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await seed_games()
    await store.seed_categories()
    await p7.seed_packages()
    await ensure_owner()
    if SEED_DEMO:  # demo users have public passwords (see seed_data.py) — never enable in production
        logger.warning("SEED_DEMO=true: creating demo accounts with known passwords")
        await seed_demo()
        await venues.seed_demo_venue()
        await featured.seed_featured()
        await academies.seed_demo_academy()
        await security.seed_exempt()
    app.state.reminder_task = asyncio.create_task(featured.reminder_loop())
    app.state.maintenance_task = asyncio.create_task(security.maintenance_loop())
    try:
        store.init_storage()
    except Exception as exc:
        logger.error("Storage init failed: %s", exc)


@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
