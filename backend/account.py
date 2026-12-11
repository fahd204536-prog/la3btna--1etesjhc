"""Store requirements: in-app account deletion and blocking users (Apple 5.1.1(v), Apple 1.2 / Google Play UGC policy)."""
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel

from server import INDEXES, CurrentUser, db, notify, now_iso, oid, verify_password

router = APIRouter(prefix="/api")

DELETED_NAME = "مستخدم محذوف"

INDEXES.update({
    "blocks": [IndexModel([("blocker_id", ASCENDING), ("blocked_id", ASCENDING)], name="pair", unique=True),
               IndexModel([("blocked_id", ASCENDING)], name="blocked")],
    "deleted_dues": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
})


# ---------- Blocking ----------
async def blocked_ids(user_id: str) -> set:
    """Users this user has blocked."""
    return {b["blocked_id"] async for b in db.blocks.find({"blocker_id": user_id}, {"blocked_id": 1})}


async def either_blocked(a: str, b: str) -> bool:
    return bool(await db.blocks.find_one({"$or": [{"blocker_id": a, "blocked_id": b}, {"blocker_id": b, "blocked_id": a}]}))


@router.post("/users/{uid}/block")
async def block_user(uid: str, user: CurrentUser):
    if uid == user.id:
        raise HTTPException(400, "لا يمكنك حظر نفسك")
    if not await db.users.find_one({"_id": oid(uid)}, {"_id": 1}):
        raise HTTPException(404, "المستخدم غير موجود")
    await db.blocks.update_one({"blocker_id": user.id, "blocked_id": uid},
                               {"$setOnInsert": {"blocker_id": user.id, "blocked_id": uid, "at": now_iso()}}, upsert=True)
    return {"ok": True, "blocked": True}


@router.delete("/users/{uid}/block")
async def unblock_user(uid: str, user: CurrentUser):
    await db.blocks.delete_one({"blocker_id": user.id, "blocked_id": uid})
    return {"ok": True, "blocked": False}


@router.get("/me/blocks")
async def my_blocks(user: CurrentUser):
    ids = [b["blocked_id"] async for b in db.blocks.find({"blocker_id": user.id}).sort("at", -1)]
    docs = {str(d["_id"]): d async for d in db.users.find({"_id": {"$in": [ObjectId(i) for i in ids if ObjectId.is_valid(i)]}},
                                                           {"name": 1, "photo": 1})}
    return [{"id": i, "name": docs[i]["name"], "photo": docs[i].get("photo", "")} for i in ids if i in docs]


# ---------- Account deletion ----------
class DeleteIn(BaseModel):
    password: str = Field(min_length=1, max_length=200)


@router.post("/me/delete")
async def delete_account(body: DeleteIn, user: CurrentUser):
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if not verify_password(body.password, doc.get("password_hash") or ""):
        raise HTTPException(400, "كلمة المرور غير صحيحة")
    if doc.get("role") == "owner":
        raise HTTPException(400, "لا يمكن حذف حساب المالك")
    if doc.get("role") == "partner":
        raise HTTPException(400, "حساب الشريك مرتبط بملعب أو متجر — تواصل مع إدارة لعبتنا لإغلاقه")
    now = datetime.now(timezone.utc).isoformat()
    if await db.bookings.find_one({"user_id": user.id, "status": {"$ne": "cancelled"}, "starts_at": {"$gt": now}}, {"_id": 1}):
        raise HTTPException(400, "عندك حجوزات ملاعب قادمة — ألغِها من «حجوزاتي» ثم احذف الحساب")

    # Upcoming activities this user organizes are cancelled (participants notified, fees refunded).
    import organizer  # noqa: PLC0415
    async for a in db.activities.find({"organizer_id": user.id, "status": {"$ne": "cancelled"}, "starts_at": {"$gt": now}}, {"_id": 1}):
        await organizer.cancel_activity(str(a["_id"]), organizer.CancelIn(reason="حذف المنظم حسابه"), user)
    # Leave upcoming activities and drop pending requests.
    async for a in db.activities.find({"participants": user.id, "status": {"$ne": "cancelled"}, "starts_at": {"$gt": now}},
                                      {"organizer_id": 1, "title": 1}):
        await db.activities.update_one({"_id": a["_id"]}, {"$pull": {"participants": user.id}})
        await notify(a["organizer_id"], "activity_update", "انسحاب مشارك", f"غادر مشارك «{a['title']}» بعد حذف حسابه", str(a["_id"]))
    await db.join_requests.update_many({"user_id": user.id, "status": "pending"}, {"$set": {"status": "rejected"}})

    # Unpaid confirmation fees follow the email: a new signup with it starts with the same dues.
    dues = round(doc.get("dues", 0) or 0, 2)
    if dues > 0:
        await db.deleted_dues.update_one({"email": doc["email"]}, {"$inc": {"dues": dues}, "$set": {"at": now_iso()}}, upsert=True)

    # Anonymise instead of hard-deleting: ratings, chats and ledgers of other users keep their references.
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {
        "name": DELETED_NAME, "email": f"deleted-{user.id}@deleted.invalid", "password_hash": "", "photo": "", "dob": None,
        "gender": None, "levels": {}, "ref_code": None, "status": "deleted", "deleted_at": now_iso(), "dues": 0, "credit": 0,
    }})
    await db.messages.update_many({"user_id": user.id}, {"$set": {"user_name": DELETED_NAME}})
    await db.ratings.update_many({"rater_id": user.id}, {"$set": {"rater_name": DELETED_NAME}})
    await db.activities.update_many({"organizer_id": user.id}, {"$set": {"organizer_name": DELETED_NAME}})
    await db.bookings.update_many({"user_id": user.id}, {"$set": {"user_name": DELETED_NAME}})
    await db.join_requests.update_many({"user_id": user.id}, {"$set": {"user_name": DELETED_NAME}})
    for coll, field in (("trusted_devices", "user_id"), ("notifications", "user_id"), ("chat_reads", "user_id"), ("push_tokens", "user_id"),
                        ("blocks", "blocker_id"), ("blocks", "blocked_id")):
        await db[coll].delete_many({field: user.id})
    await db.support_tickets.delete_many({"user_id": user.id})
    for coll in ("otps", "login_attempts"):
        await db[coll].delete_many({"email": doc["email"]})
    return {"ok": True}


async def carry_over_dues(user_id: ObjectId, email: str):
    """Called on signup: dues left by a deleted account with this email move to the new account."""
    d = await db.deleted_dues.find_one_and_delete({"email": email})
    if d and d.get("dues", 0) > 0:
        await db.users.update_one({"_id": user_id}, {"$inc": {"dues": round(d["dues"], 2)}})
