from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

import asyncio
import logging
import os
from contextlib import suppress
from datetime import datetime, timezone, timedelta
from typing import Annotated, Any, List, Literal, Optional

import bcrypt
import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field
from pymongo import ASCENDING, IndexModel
from pymongo.errors import DuplicateKeyError
from starlette.middleware.cors import CORSMiddleware

from seed_data import GAMES, REGIONS, SEED_USERS, seed_activities

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]
JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALGORITHM = "HS256"

INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
    "games": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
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
        return self.model_dump(exclude={"password_hash"})


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class User(BaseDocument):
    name: str
    email: str
    password_hash: str = ""
    role: Literal["user", "partner", "owner"] = "user"
    created_at: str = Field(default_factory=now_iso)


class Game(BaseDocument):
    key: str
    name: str
    icon: str
    image: str = ""
    order: int = 0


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
    organizer_id: str
    organizer_name: str
    participants: List[str] = []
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


class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    email: EmailStr
    password: str = Field(min_length=6)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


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


# ---------- Auth helpers ----------
def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()


def verify_password(p: str, h: str) -> bool:
    return bcrypt.checkpw(p.encode(), h.encode())


def create_token(user_id: str) -> str:
    payload = {"sub": user_id, "type": "access", "exp": datetime.now(timezone.utc) + timedelta(days=30)}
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
    return User.from_mongo(doc)


CurrentUser = Annotated[User, Depends(get_current_user)]


def oid(value: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(404, "غير موجود")
    return ObjectId(value)


async def notify(user_id: str, type_: str, title: str, body: str, activity_id: str):
    await db.notifications.insert_one(
        Notification(user_id=user_id, type=type_, title=title, body=body, activity_id=activity_id).to_mongo()
    )


def activity_out(a: Activity) -> dict:
    d = a.model_dump(exclude={"seed"})
    d["participants_count"] = len(a.participants)
    d["is_full"] = len(a.participants) >= a.max_participants
    return d


# ---------- App ----------
app = FastAPI()
api = APIRouter(prefix="/api")


@api.get("/")
async def root():
    return {"message": "Leabatna API"}


@api.post("/auth/register")
async def register(body: RegisterIn):
    email = body.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(400, "البريد الإلكتروني مستخدم مسبقاً")
    user = User(name=body.name.strip(), email=email, password_hash=hash_password(body.password))
    res = await db.users.insert_one(user.to_mongo())
    user.id = str(res.inserted_id)
    return {"token": create_token(user.id), "user": user.out()}


@api.post("/auth/login")
async def login(body: LoginIn):
    doc = await db.users.find_one({"email": body.email.lower()})
    if not doc or not verify_password(body.password, doc["password_hash"]):
        raise HTTPException(401, "البريد الإلكتروني أو كلمة المرور غير صحيحة")
    user = User.from_mongo(doc)
    return {"token": create_token(user.id), "user": user.out()}


@api.get("/auth/me")
async def me(user: CurrentUser):
    return user.out()


@api.get("/games")
async def list_games():
    docs = await db.games.find().sort("order", 1).to_list(100)
    return [Game.from_mongo(d).model_dump() for d in docs]


@api.get("/regions")
async def list_regions():
    return REGIONS


@api.get("/activities")
async def list_activities(game: Optional[str] = None, region: Optional[str] = None, city: Optional[str] = None, mode: Optional[str] = None):
    q: dict[str, Any] = {"starts_at": {"$gte": (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()}}
    if game:
        q["game_key"] = game
    if region:
        q["region"] = region
    if city:
        q["city"] = city
    if mode:
        q["mode"] = mode
    docs = await db.activities.find(q).sort("starts_at", 1).to_list(200)
    return [activity_out(Activity.from_mongo(d)) for d in docs]


@api.post("/activities")
async def create_activity(body: ActivityIn, user: CurrentUser):
    if not await db.games.find_one({"key": body.game_key}):
        raise HTTPException(400, "اللعبة غير موجودة")
    if body.mode == "in_person":
        if not (body.region and body.city):
            raise HTTPException(400, "اختر المنطقة والمدينة")
        if body.lat is None or body.lng is None:
            raise HTTPException(400, "حدد موقع الملعب على الخريطة")
    starts = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
    data = body.model_dump(exclude={"starts_at"})
    if body.mode == "remote":
        data.update(lat=None, lng=None, district="")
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
    if act.organizer_id == user.id or user.id in act.participants:
        raise HTTPException(400, "أنت مشارك في هذه الفعالية")
    if len(act.participants) >= act.max_participants:
        raise HTTPException(400, "الفعالية مكتملة")
    if act.starts_at < datetime.now(timezone.utc).isoformat():
        raise HTTPException(400, "انتهى موعد الفعالية")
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
    return [JoinRequest.from_mongo(d).model_dump() for d in docs]


async def decide(request_id: str, user: User, accept: bool):
    doc = await db.join_requests.find_one({"_id": oid(request_id)})
    if not doc or doc["organizer_id"] != user.id:
        raise HTTPException(404, "الطلب غير موجود")
    jr = JoinRequest.from_mongo(doc)
    if jr.status != "pending":
        raise HTTPException(400, "تمت معالجة الطلب مسبقاً")
    if accept:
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

app.include_router(api)
app.include_router(store.router)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


async def seed():
    for g in GAMES:
        await db.games.update_one({"key": g["key"]}, {"$set": g}, upsert=True)
    ids = {}
    for u in SEED_USERS:
        doc = await db.users.find_one({"email": u["email"]})
        if not doc:
            res = await db.users.insert_one(User(name=u["name"], email=u["email"], password_hash=hash_password(u["password"]),
                                                 role="owner" if u["role"] == "owner" else "user").to_mongo())
            ids[u["role"]] = (str(res.inserted_id), u["name"])
        else:
            ids[u["role"]] = (str(doc["_id"]), doc["name"])
    if await db.activities.count_documents({"seed": True}) == 0:
        org_id, org_name = ids["organizer"]
        for a in seed_activities(datetime.now(timezone.utc)):
            await db.activities.insert_one(Activity(**a, organizer_id=org_id, organizer_name=org_name,
                                                    participants=[org_id], seed=True).to_mongo())


@app.on_event("startup")
async def startup():
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await seed()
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
