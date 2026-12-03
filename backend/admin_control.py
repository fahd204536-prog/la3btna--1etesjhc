"""Phase 5.2 B — owner control panel: games, home banners, users, activities."""
import re
from datetime import datetime, timezone
from typing import List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import security
import social
import store
from server import (AUDIENCE_FOR, Activity, BaseDocument, CurrentUser, Game, activity_out, age_of, db, notify, now_iso, oid)

router = APIRouter(prefix="/api")


# ---------- Games ----------
class GameIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    icon: str = Field(min_length=2, max_length=60)
    image: str = ""
    gender_policy: Literal["separate", "open"] = "separate"
    hidden: bool = False
    allow_unlimited: bool = False


@router.get("/admin/games")
async def admin_games(user: CurrentUser):
    store.require_owner(user)
    return [Game.from_mongo(d).model_dump() async for d in db.games.find().sort("order", 1)]


@router.post("/admin/games")
async def create_game(body: GameIn, user: CurrentUser):
    store.require_owner(user)
    last = await db.games.find_one(sort=[("order", -1)])
    g = Game(key=f"g{str(ObjectId())[-9:]}", order=(last or {}).get("order", 0) + 1, **body.model_dump())
    g.id = str((await db.games.insert_one(g.to_mongo())).inserted_id)
    return g.model_dump()


@router.put("/admin/games/{key}")
async def update_game(key: str, body: GameIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.games.find_one_and_update({"key": key}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "اللعبة غير موجودة")
    return Game.from_mongo(res).model_dump()


class KeysIn(BaseModel):
    keys: List[str] = Field(min_length=1, max_length=100)


@router.post("/admin/games/reorder")
async def reorder_games(body: KeysIn, user: CurrentUser):
    store.require_owner(user)
    if await db.games.count_documents({"key": {"$in": body.keys}}) != len(set(body.keys)):
        raise HTTPException(400, "لعبة غير موجودة في الترتيب")
    for i, k in enumerate(body.keys):
        await db.games.update_one({"key": k}, {"$set": {"order": i}})
    return {"ok": True}


# ---------- Home hero banners ----------
class Banner(BaseDocument):
    image: str
    title: str = ""
    subtitle: str = ""
    link: str = ""
    order: int = 0
    active: bool = True
    created_at: str = Field(default_factory=now_iso)


class BannerIn(BaseModel):
    image: str = Field(min_length=3)
    title: str = Field("", max_length=80)
    subtitle: str = Field("", max_length=160)
    link: str = Field("", max_length=300)
    order: int = Field(0, ge=0, le=1000)
    active: bool = True


@router.get("/banners")
async def banners():
    return [Banner.from_mongo(d).model_dump() async for d in db.banners.find({"active": True}).sort("order", 1)]


@router.get("/admin/banners")
async def admin_banners(user: CurrentUser):
    store.require_owner(user)
    return [Banner.from_mongo(d).model_dump() async for d in db.banners.find().sort("order", 1)]


@router.post("/admin/banners")
async def create_banner(body: BannerIn, user: CurrentUser):
    store.require_owner(user)
    b = Banner(**body.model_dump())
    b.id = str((await db.banners.insert_one(b.to_mongo())).inserted_id)
    return b.model_dump()


@router.put("/admin/banners/{bid}")
async def update_banner(bid: str, body: BannerIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.banners.find_one_and_update({"_id": oid(bid)}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "البنر غير موجود")
    return Banner.from_mongo(res).model_dump()


@router.delete("/admin/banners/{bid}")
async def delete_banner(bid: str, user: CurrentUser):
    store.require_owner(user)
    if not (await db.banners.delete_one({"_id": oid(bid)})).deleted_count:
        raise HTTPException(404, "البنر غير موجود")
    return {"ok": True}


# ---------- Users ----------
def user_row(u: dict) -> dict:
    return {"id": str(u["_id"]), "name": u["name"], "email": u["email"], "role": u.get("role", "user"), "gender": u.get("gender"),
            "age": age_of(u.get("dob")), "status": u.get("status", "active"), "suspended_until": u.get("suspended_until"), "photo": u.get("photo", "")}


@router.get("/admin/users")
async def admin_users(user: CurrentUser, q: str = ""):
    store.require_owner(user)
    flt: dict = {}
    if q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        by_phone = [ObjectId(p["user_id"]) async for p in db.partners.find({"phone": rx}, {"user_id": 1})]
        flt = {"$or": [{"name": rx}, {"email": rx}, {"phone": rx}, {"_id": {"$in": by_phone}}]}
    return [user_row(u) async for u in db.users.find(flt).sort("created_at", -1).limit(50)]


@router.get("/admin/users/{uid}")
async def admin_user(uid: str, user: CurrentUser):
    store.require_owner(user)
    u = await db.users.find_one({"_id": oid(uid)})
    if not u:
        raise HTTPException(404, "المستخدم غير موجود")
    rating = (await social.rating_stats([uid])).get(uid, {"avg": None, "count": 0})
    comps = await db.complaints.find({"target_id": uid}).sort("created_at", -1).to_list(20)
    return {**user_row(u), "created_at": u.get("created_at"), "rating": rating,
            "organized": await db.activities.count_documents({"organizer_id": uid}),
            "joined": await db.activities.count_documents({"participants": uid, "organizer_id": {"$ne": uid}}),
            "complaints": len(comps), "open_complaints": sum(c.get("status") == "open" for c in comps),
            "recent_complaints": [{"reason": c.get("reason", ""), "note": c.get("description", ""), "by": c.get("complainant_name", ""), "status": c.get("status"), "created_at": c["created_at"]} for c in comps[:5]],
            "dues": round(u.get("dues", 0) or 0, 2), "credit": round(u.get("credit", 0) or 0, 2),
            "otp_exempt": u.get("otp_exempt", False), "locked_until": await security.lock_info(u["email"])}


# ---------- Activities ----------
@router.get("/admin/activities")
async def admin_activities(user: CurrentUser, q: str = "", game: str = "", status: str = "", city: str = ""):
    store.require_owner(user)
    flt: dict = {}
    if q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        flt["$or"] = [{"title": rx}, {"organizer_name": rx}, {"city": rx}]
    if game:
        flt["game_key"] = game
    if city:
        flt["city"] = city
    if status == "past":
        flt.update(starts_at={"$lt": now_iso()}, status={"$ne": "cancelled"})
    elif status in ("open", "confirmed", "cancelled"):
        flt["status"] = status
        if status != "cancelled":
            flt["starts_at"] = {"$gte": now_iso()}
    return [activity_out(Activity.from_mongo(d)) async for d in db.activities.find(flt).sort("starts_at", -1).limit(100)]


class AdminActivityIn(BaseModel):
    title: Optional[str] = Field(None, min_length=3, max_length=80)
    description: Optional[str] = Field(None, max_length=500)
    starts_at: Optional[datetime] = None
    max_participants: Optional[int] = Field(None, ge=2, le=100)
    region: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    platform: Optional[str] = None
    audience: Optional[Literal["men", "women", "open"]] = None
    game_key: Optional[str] = None


@router.put("/admin/activities/{aid}")
async def admin_edit_activity(aid: str, body: AdminActivityIn, user: CurrentUser):
    store.require_owner(user)
    doc = await db.activities.find_one({"_id": oid(aid)})
    if not doc:
        raise HTTPException(404, "الفعالية غير موجودة")
    upd = body.model_dump(exclude_none=True)
    if not upd:
        raise HTTPException(400, "لا يوجد تعديل")
    if "starts_at" in upd:
        st = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
        upd["starts_at"] = st.astimezone(timezone.utc).isoformat()
    if "max_participants" in upd and upd["max_participants"] < len(doc["participants"]):
        raise HTTPException(400, f"العدد أقل من المشاركين الحاليين ({len(doc['participants'])})")
    game = await db.games.find_one({"key": upd.get("game_key", doc["game_key"])})
    if not game:
        raise HTTPException(400, "اللعبة غير موجودة")
    aud = upd.get("audience", doc.get("audience", "open"))
    if (game.get("gender_policy") == "separate") != (aud in ("men", "women")):
        raise HTTPException(400, "الفئة لا تتوافق مع سياسة اللعبة (فصل/مفتوح)")
    await db.activities.update_one({"_id": doc["_id"]}, {"$set": upd})
    if "starts_at" in upd and upd["starts_at"] != doc["starts_at"]:
        for uid in set(doc["participants"]):
            await notify(uid, "activity_update", "تغيير موعد الفعالية", f"عدّلت إدارة لعبتنا موعد «{upd.get('title', doc['title'])}»", aid)
    return activity_out(Activity.from_mongo(await db.activities.find_one({"_id": doc["_id"]})))


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.post("/admin/activities/{aid}/cancel")
async def admin_cancel_activity(aid: str, body: CancelIn, user: CurrentUser):
    store.require_owner(user)
    doc = await db.activities.find_one_and_update({"_id": oid(aid), "status": {"$ne": "cancelled"}},
                                                  {"$set": {"status": "cancelled", "cancel_reason": body.reason}})
    if not doc:
        raise HTTPException(400, "الفعالية غير موجودة أو ملغاة")
    await db.join_requests.update_many({"activity_id": aid, "status": "pending"}, {"$set": {"status": "rejected"}})
    for uid in set(doc["participants"]):
        await notify(uid, "activity_cancelled", "أُلغيت الفعالية", f"ألغت إدارة لعبتنا «{doc['title']}»: {body.reason}", aid)
    return {"ok": True}


@router.delete("/admin/activities/{aid}")
async def admin_delete_activity(aid: str, user: CurrentUser):
    store.require_owner(user)
    res = await db.activities.delete_one({"_id": oid(aid)})
    if not res.deleted_count:
        raise HTTPException(404, "الفعالية غير موجودة")
    for coll in (db.join_requests, db.messages, db.chat_reads):
        await coll.delete_many({"activity_id": aid})
    return {"ok": True}


__all__ = ["router", "AUDIENCE_FOR"]
