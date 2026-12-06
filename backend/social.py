"""Phase 4 coordination & trust: activity chat, play confirmation, booking cost split, profile photo privacy,
ratings, complaints/bans and owner settings."""
from datetime import datetime, timedelta, timezone
from typing import Any, List, Literal, Optional

from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo import ASCENDING, IndexModel
from pymongo.errors import DuplicateKeyError

import store
from server import INDEXES, Activity, BaseDocument, CurrentUser, User, activity_out, app_settings, db, notify, now_iso, oid

router = APIRouter(prefix="/api")
ENDED_AFTER = timedelta(hours=1)  # an activity counts as finished 1h after its start

INDEXES.update({
    "messages": [IndexModel([("activity_id", ASCENDING), ("created_at", ASCENDING)], name="activity_time")],
    "chat_reads": [IndexModel([("activity_id", ASCENDING), ("user_id", ASCENDING)], name="activity_user", unique=True)],
    "ratings": [IndexModel([("activity_id", ASCENDING), ("rater_id", ASCENDING), ("ratee_id", ASCENDING)], name="once", unique=True),
                IndexModel([("ratee_id", ASCENDING)], name="ratee")],
    "complaints": [IndexModel([("target_id", ASCENDING), ("status", ASCENDING)], name="target"),
                   IndexModel([("complainant_id", ASCENDING), ("target_id", ASCENDING), ("activity_id", ASCENDING)], name="once", unique=True)],
    "share_payments": [IndexModel([("activity_id", ASCENDING)], name="activity"),
                       IndexModel([("activity_id", ASCENDING), ("user_id", ASCENDING)], name="one_paid", unique=True,
                                  partialFilterExpression={"status": "paid"})],
    "banned_emails": [IndexModel([("email", ASCENDING)], name="email", unique=True)],
})


class Message(BaseDocument):
    activity_id: str
    user_id: str
    user_name: str
    text: str
    system: bool = False
    created_at: str = Field(default_factory=now_iso)


class Rating(BaseDocument):
    activity_id: str
    activity_title: str
    rater_id: str
    rater_name: str
    ratee_id: str
    stars: int
    comment: str = ""
    created_at: str = Field(default_factory=now_iso)


class Complaint(BaseDocument):
    target_id: str
    target_name: str
    complainant_id: str
    complainant_name: str
    reason: Literal["no_show", "behavior", "late", "other"]
    description: str = ""
    activity_id: Optional[str] = None
    activity_title: str = ""
    status: Literal["open", "dismissed", "actioned"] = "open"
    created_at: str = Field(default_factory=now_iso)


class SharePayment(BaseDocument):
    activity_id: str
    booking_id: str
    venue_id: str
    user_id: str
    user_name: str
    amount: float
    # superseded = an older checkout replaced by a newer one (still counted if it is the one that gets paid)
    # refund = paid but not counted (player already paid, or booking already fully collected)
    status: Literal["pending", "superseded", "paid", "refund"] = "pending"
    refund_reason: str = ""
    commission_percent: float = 0
    commission: float = 0
    session_id: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)


REASON_AR = {"no_show": "لم يحضر", "behavior": "سلوك سيء", "late": "تأخر", "other": "أخرى"}


# ---------- Helpers ----------
async def load_activity(aid: str) -> Activity:
    doc = await db.activities.find_one({"_id": oid(aid)})
    if not doc:
        raise HTTPException(404, "الفعالية غير موجودة")
    return Activity.from_mongo(doc)


def is_member(a: Activity, uid: str) -> bool:
    return uid == a.organizer_id or uid in a.participants


def ended(a: Activity) -> bool:
    return datetime.fromisoformat(a.starts_at) + ENDED_AFTER < datetime.now(timezone.utc)


async def visible_photos(viewer: User, users: List[dict]) -> dict:
    """Return {user_id: photo_path} only for photos the viewer may see (enforced server-side)."""
    out, shared_ids = {}, []
    for u in users:
        uid, photo, vis = str(u["_id"]), u.get("photo") or "", u.get("photo_visibility", "all")
        if not photo:
            continue
        if uid == viewer.id or vis == "all" or viewer.role == "owner":
            out[uid] = photo
        elif vis == "shared":
            shared_ids.append(uid)
    if shared_ids:
        async for a in db.activities.find({"participants": viewer.id}, {"participants": 1, "organizer_id": 1}):
            for uid in set(shared_ids) & set(a["participants"]):
                out[uid] = next(u["photo"] for u in users if str(u["_id"]) == uid)
        # organizers the target asked to join may see the target's photo
        async for jr in db.join_requests.find({"organizer_id": viewer.id, "user_id": {"$in": shared_ids}}, {"user_id": 1}):
            out[jr["user_id"]] = next(u["photo"] for u in users if str(u["_id"]) == jr["user_id"])
        # the viewer may see organizers they requested to join
        async for jr in db.join_requests.find({"user_id": viewer.id, "organizer_id": {"$in": shared_ids}}, {"organizer_id": 1}):
            out[jr["organizer_id"]] = next(u["photo"] for u in users if str(u["_id"]) == jr["organizer_id"])
    return out


async def rating_stats(uids: List[str]) -> dict:
    pipe = [{"$match": {"ratee_id": {"$in": uids}}}, {"$group": {"_id": "$ratee_id", "avg": {"$avg": "$stars"}, "n": {"$sum": 1}}}]
    return {d["_id"]: {"avg": round(d["avg"], 1), "count": d["n"]} async for d in db.ratings.aggregate(pipe)}


async def people(viewer: User, uids: List[str]) -> dict:
    users = await db.users.find({"_id": {"$in": [ObjectId(u) for u in uids if ObjectId.is_valid(u)]}}).to_list(500)
    photos = await visible_photos(viewer, users)
    stats = await rating_stats(uids)
    return {str(u["_id"]): {"id": str(u["_id"]), "name": u["name"], "photo": photos.get(str(u["_id"]), ""),
                            "rating": stats.get(str(u["_id"]), {"avg": None, "count": 0})} for u in users}


# ---------- Activity extras (players with photos/ratings, chat meta, cost split) ----------
@router.get("/activities/{aid}/extras")
async def activity_extras(aid: str, user: CurrentUser):
    a = await load_activity(aid)
    member = is_member(a, user.id)
    ppl = await people(user, list({a.organizer_id, *a.participants}))
    unread = 0
    if member:
        r = await db.chat_reads.find_one({"activity_id": a.id, "user_id": user.id})
        unread = await db.messages.count_documents({"activity_id": a.id, "user_id": {"$ne": user.id}, "created_at": {"$gt": (r or {}).get("at", "")}})
    cost = None
    if a.booking_id:
        pays = await db.share_payments.find({"activity_id": a.id, "status": "paid"}).to_list(200)
        bk = await db.bookings.find_one({"_id": ObjectId(a.booking_id)}, {"status": 1})
        cost = {"total": a.cost_total, "share": a.share_amount, "paid_total": round(sum(p["amount"] for p in pays), 2),
                "booking_cancelled": (bk or {}).get("status") == "cancelled",
                "payers": [{"user_id": p["user_id"], "name": p["user_name"], "amount": p["amount"]} for p in pays]}
    rated = [r["ratee_id"] async for r in db.ratings.find({"activity_id": a.id, "rater_id": user.id}, {"ratee_id": 1})]
    return {"people": ppl, "is_member": member, "unread": unread, "cost": cost, "ended": ended(a), "rated_ids": rated,
            "is_full": not a.unlimited and len(a.participants) >= a.max_participants}


# ---------- Chat ----------
CHAT_PAGE = 200  # newest messages per request; older pages via ?before=<created_at>


@router.get("/activities/{aid}/messages")
async def get_messages(aid: str, user: CurrentUser, after: str = "", before: str = ""):
    a = await load_activity(aid)
    if not is_member(a, user.id):
        raise HTTPException(403, "انضم لتشارك في الدردشة")
    q: dict[str, Any] = {"activity_id": a.id}
    if after:
        q["created_at"] = {"$gt": after}
    elif before:
        q["created_at"] = {"$lt": before}
    docs = (await db.messages.find(q).sort("created_at", -1).limit(CHAT_PAGE).to_list(CHAT_PAGE))[::-1]  # newest page, oldest first
    import account  # noqa: PLC0415
    hidden = await account.blocked_ids(user.id)  # messages from users this viewer blocked are not shown
    msgs = [Message.from_mongo(d).model_dump() for d in docs if d.get("user_id") not in hidden]
    ppl = await people(user, list({m["user_id"] for m in msgs}))
    for m in msgs:
        m["photo"] = ppl.get(m["user_id"], {}).get("photo", "")
        m["is_organizer"] = m["user_id"] == a.organizer_id
    if before:  # loading history: don't touch read markers
        return msgs
    await db.chat_reads.update_one({"activity_id": a.id, "user_id": user.id}, {"$set": {"at": now_iso()}}, upsert=True)
    await db.notifications.update_many({"user_id": user.id, "type": "chat", "activity_id": a.id, "read": False}, {"$set": {"read": True}})
    return msgs


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@router.post("/activities/{aid}/messages")
async def post_message(aid: str, body: MessageIn, user: CurrentUser):
    a = await load_activity(aid)
    if not is_member(a, user.id):
        raise HTTPException(403, "انضم لتشارك في الدردشة")
    m = Message(activity_id=a.id, user_id=user.id, user_name=user.name, text=body.text.strip())
    if not m.text:
        raise HTTPException(400, "اكتب رسالة")
    m.id = str((await db.messages.insert_one(m.to_mongo())).inserted_id)
    await db.chat_reads.update_one({"activity_id": a.id, "user_id": user.id}, {"$set": {"at": m.created_at}}, upsert=True)
    for uid in {a.organizer_id, *a.participants} - {user.id}:  # batched: one unread chat notification per activity
        if not await db.notifications.find_one({"user_id": uid, "type": "chat", "activity_id": a.id, "read": False}):
            await notify(uid, "chat", "رسائل جديدة", f"رسائل جديدة في دردشة «{a.title}»", a.id)
    return {**m.model_dump(), "is_organizer": user.id == a.organizer_id, "photo": user.photo}


# ---------- Play confirmation ----------
class ConfirmIn(BaseModel):
    starts_at: Optional[datetime] = None


@router.post("/activities/{aid}/confirm")
async def confirm_activity(aid: str, body: ConfirmIn, user: CurrentUser):
    a = await load_activity(aid)
    if a.organizer_id != user.id:
        raise HTTPException(403, "التأكيد للمنظم فقط")
    if not a.unlimited and len(a.participants) < a.max_participants:
        raise HTTPException(400, "لم يكتمل العدد بعد")
    starts = a.starts_at
    if body.starts_at:
        st = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
        if st < datetime.now(timezone.utc):
            raise HTTPException(400, "الموعد المختار مضى")
        starts = st.astimezone(timezone.utc).isoformat()
    await db.activities.update_one({"_id": ObjectId(a.id)}, {"$set": {"status": "confirmed", "confirmed_at": now_iso(), "starts_at": starts}})
    when = datetime.fromisoformat(starts).astimezone(timezone(timedelta(hours=3))).strftime("%Y-%m-%d الساعة %H:%M")
    for uid in set(a.participants) - {user.id}:
        await notify(uid, "activity_confirmed", "تم تأكيد المباراة ✓", f"«{a.title}» مؤكدة: {when}", a.id)
    return activity_out(await load_activity(aid))


# ---------- Cost split ----------
class ShareIn(BaseModel):
    amount: float = Field(gt=0, le=100000)


@router.patch("/activities/{aid}/share")
async def set_share(aid: str, body: ShareIn, user: CurrentUser):
    a = await load_activity(aid)
    if a.organizer_id != user.id or not a.booking_id:
        raise HTTPException(403, "غير مسموح")
    if body.amount > (a.cost_total or 0):
        raise HTTPException(400, "النصيب لا يمكن أن يتجاوز تكلفة الحجز")
    await db.activities.update_one({"_id": ObjectId(a.id)}, {"$set": {"share_amount": round(body.amount, 2)}})
    return {"ok": True}


class PayShareIn(BaseModel):
    return_url: Optional[str] = None


# retired: venue rental is now paid in cash at the venue (function kept, no longer routed)
async def pay_share(aid: str, body: PayShareIn, request: Request, user: CurrentUser):
    a = await load_activity(aid)
    if not a.booking_id or not is_member(a, user.id):
        raise HTTPException(403, "الدفع للمشاركين فقط")
    if await db.share_payments.find_one({"activity_id": a.id, "user_id": user.id, "status": "paid"}):
        raise HTTPException(400, "دفعت نصيبك مسبقاً")
    b = await db.bookings.find_one({"_id": ObjectId(a.booking_id)})
    if not b or b["status"] != "confirmed":
        raise HTTPException(400, "الحجز غير متاح")
    if (b.get("collected", 0) or 0) + (a.share_amount or 0) > b["price"] + 0.01:
        raise HTTPException(400, "تم تحصيل كامل تكلفة الحجز")
    pending = await db.share_payments.find_one({"activity_id": a.id, "user_id": user.id, "status": "pending"})
    if pending:  # one live checkout per player; the old one stays valid if it is the one that gets paid
        await db.share_payments.update_one({"_id": pending["_id"], "status": "pending"}, {"$set": {"status": "superseded"}})
    pct = await store.commission_of(b["partner_id"])
    amt = a.share_amount or 0
    sp = SharePayment(activity_id=a.id, booking_id=a.booking_id, venue_id=b["venue_id"], user_id=user.id, user_name=user.name,
                      amount=amt, commission_percent=pct, commission=round(amt * pct / 100, 2))
    sp.id = str((await db.share_payments.insert_one(sp.to_mongo())).inserted_id)
    session = await store.start_checkout(request, amt, body.return_url, "share", sp.id, user.id)
    await db.share_payments.update_one({"_id": ObjectId(sp.id)}, {"$set": {"session_id": session.session_id}})
    await store.record_tx(session.session_id, "share", sp.id, user.id, amt)
    return {"share": sp.model_dump(), "checkout_url": session.url, "session_id": session.session_id}


async def share_refund(sp: dict, reason: str):
    await db.share_payments.update_one({"_id": sp["_id"]}, {"$set": {"status": "refund", "refund_reason": reason}})
    a = await db.activities.find_one({"_id": ObjectId(sp["activity_id"])}, {"title": 1})
    title = (a or {}).get("title", "")
    await notify(sp["user_id"], "share_paid", "دفعة ستُسترد", f"{reason} — سيتم استرداد {sp['amount']:g} ر.س («{title}»)", sp["activity_id"])
    await store.notify_owners("admin_order", "دفعة نصيب تحتاج استرداد",
                              f"{sp['user_name']} • «{title}» • {sp['amount']:g} ر.س • {reason} • جلسة {(sp.get('session_id') or '')[-8:]}", None)


async def on_share_paid(tx: dict):
    sp = await db.share_payments.find_one({"_id": ObjectId(tx["ref_id"])})
    if not sp or sp["status"] not in ("pending", "superseded"):
        return
    try:  # unique partial index: at most one counted share per player
        res = await db.share_payments.update_one({"_id": sp["_id"], "status": sp["status"]}, {"$set": {"status": "paid"}})
    except DuplicateKeyError:
        await share_refund(sp, "دفعت نصيبك مسبقاً")
        return
    if not res.modified_count:
        return
    b = await db.bookings.find_one({"_id": ObjectId(sp["booking_id"])}, {"price": 1})
    inc = await db.bookings.update_one(  # atomic cap: never collect more than the booking price
        {"_id": ObjectId(sp["booking_id"]), "status": "confirmed",
         "$expr": {"$lte": [{"$add": [{"$ifNull": ["$collected", 0]}, sp["amount"]]}, (b or {}).get("price", 0) + 0.01]}},
        {"$inc": {"collected": sp["amount"], "collected_commission": sp["commission"]}})
    if not inc.modified_count:
        await share_refund(sp, "تم تحصيل كامل تكلفة الحجز أو أُلغي")
        return
    # any other open checkout of this player is now obsolete
    await db.share_payments.update_many({"activity_id": sp["activity_id"], "user_id": sp["user_id"], "status": {"$in": ["pending", "superseded"]}},
                                        {"$set": {"status": "superseded"}})
    a = await db.activities.find_one({"_id": ObjectId(sp["activity_id"])})
    if a and a["organizer_id"] != sp["user_id"]:
        await notify(a["organizer_id"], "share_paid", "تم دفع نصيب", f"{sp['user_name']} دفع {sp['amount']:g} ر.س في «{a['title']}»", sp["activity_id"])
    v = await db.venues.find_one({"_id": ObjectId(sp["venue_id"])})
    if v:
        await notify(v["owner_user_id"], "venue_booking", "دفعة من لاعب", f"{sp['user_name']} دفع {sp['amount']:g} ر.س من تكلفة حجز", sp["booking_id"])


async def on_share_expired(tx: dict):
    await db.share_payments.delete_one({"_id": ObjectId(tx["ref_id"]), "status": "pending"})


store.PAID_HANDLERS["share"] = on_share_paid
store.EXPIRE_HANDLERS["share"] = on_share_expired


# ---------- Profile photo & privacy ----------
class PhotoIn(BaseModel):
    photo: str = Field("", max_length=300)
    photo_visibility: Literal["all", "shared", "none"] = "all"


@router.put("/me/photo")
async def set_photo(body: PhotoIn, user: CurrentUser):
    await db.users.update_one({"_id": ObjectId(user.id)}, {"$set": body.model_dump()})
    return {"ok": True}


@router.get("/users/{uid}/profile")
async def user_profile(uid: str, user: CurrentUser):
    doc = await db.users.find_one({"_id": oid(uid)})
    if not doc:
        raise HTTPException(404, "المستخدم غير موجود")
    p = (await people(user, [uid]))[uid]
    played = await db.activities.count_documents({"participants": uid, "starts_at": {"$lt": (datetime.now(timezone.utc) - ENDED_AFTER).isoformat()}})
    recent = await db.ratings.find({"ratee_id": uid}).sort("created_at", -1).to_list(10)
    blocked = bool(await db.blocks.find_one({"blocker_id": user.id, "blocked_id": uid}, {"_id": 1}))
    return {**p, "played": played, "gender": doc.get("gender"), "blocked": blocked, "deleted": doc.get("status") == "deleted",
            "comments": [{"stars": r["stars"], "comment": r["comment"], "rater_name": r["rater_name"], "activity_title": r["activity_title"],
                          "created_at": r["created_at"]} for r in recent if r.get("comment")][:5]}


# ---------- Ratings ----------
class RatingIn(BaseModel):
    ratee_id: str
    stars: int = Field(ge=1, le=5)
    comment: str = Field("", max_length=300)


@router.post("/activities/{aid}/ratings")
async def rate(aid: str, body: RatingIn, user: CurrentUser):
    a = await load_activity(aid)
    if not is_member(a, user.id) or not is_member(a, body.ratee_id) or body.ratee_id == user.id:
        raise HTTPException(400, "يمكن تقييم المشاركين في نفس الفعالية فقط")
    if not ended(a):
        raise HTTPException(400, "التقييم متاح بعد انتهاء الفعالية")
    r = Rating(activity_id=a.id, activity_title=a.title, rater_id=user.id, rater_name=user.name, ratee_id=body.ratee_id,
               stars=body.stars, comment=body.comment.strip())
    try:
        await db.ratings.insert_one(r.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(400, "قيّمت هذا اللاعب مسبقاً في هذه الفعالية")
    await notify(body.ratee_id, "rating", "تقييم جديد", f"حصلت على {body.stars} نجوم في «{a.title}»", a.id)
    return {"ok": True}


@router.get("/me/to-rate")
async def to_rate(user: CurrentUser):
    """Finished activities (last 30 days) where the user still has people to rate."""
    now = datetime.now(timezone.utc)
    docs = await db.activities.find({"participants": user.id, "starts_at": {"$lt": (now - ENDED_AFTER).isoformat(), "$gt": (now - timedelta(days=30)).isoformat()}}).to_list(100)
    out = []
    for d in docs:
        a = Activity.from_mongo(d)
        if len(a.participants) < 2:
            continue
        done = await db.ratings.count_documents({"activity_id": a.id, "rater_id": user.id})
        if done < len(set(a.participants) - {user.id}):
            out.append({"id": a.id, "title": a.title, "starts_at": a.starts_at})
    return out


# ---------- Complaints & moderation ----------
class ComplaintIn(BaseModel):
    target_id: str
    reason: Literal["no_show", "behavior", "late", "other"]
    description: str = Field("", max_length=1000)
    activity_id: Optional[str] = None


@router.post("/complaints")
async def create_complaint(body: ComplaintIn, user: CurrentUser):
    if body.target_id == user.id:
        raise HTTPException(400, "لا يمكنك الإبلاغ عن نفسك")
    t = await db.users.find_one({"_id": oid(body.target_id)})
    if not t:
        raise HTTPException(404, "المستخدم غير موجود")
    shared = await db.activities.find_one({"participants": {"$all": [user.id, body.target_id]}}, {"_id": 1}) or \
        await db.join_requests.find_one({"$or": [{"user_id": user.id, "organizer_id": body.target_id}, {"user_id": body.target_id, "organizer_id": user.id}]}, {"_id": 1})
    if not shared and user.role != "owner":
        raise HTTPException(403, "يمكنك الإبلاغ فقط عن لاعبين شاركتهم فعالية أو دردشة")
    if await db.complaints.find_one({"complainant_id": user.id, "target_id": body.target_id, "activity_id": body.activity_id}):
        raise HTTPException(400, "سبق أن أرسلت شكوى على هذا اللاعب" + (" في هذه الفعالية" if body.activity_id else ""))
    title = ""
    if body.activity_id:
        a = await db.activities.find_one({"_id": oid(body.activity_id)}, {"title": 1})
        title = (a or {}).get("title", "")
    before = len(await db.complaints.distinct("complainant_id", {"target_id": body.target_id, "status": "open"}))
    c = Complaint(target_id=body.target_id, target_name=t["name"], complainant_id=user.id, complainant_name=user.name,
                  reason=body.reason, description=body.description.strip(), activity_id=body.activity_id, activity_title=title)
    try:
        await db.complaints.insert_one(c.to_mongo())
    except DuplicateKeyError:
        raise HTTPException(400, "سبق أن أرسلت شكوى على هذا اللاعب")
    after = len(await db.complaints.distinct("complainant_id", {"target_id": body.target_id, "status": "open"}))
    threshold = (await app_settings())["complaint_threshold"]
    if before < threshold <= after:
        await store.notify_owners("complaint_alert", "تنبيه شكاوى", f"«{t['name']}» وصل إلى {after} شكاوى من أشخاص مختلفين — راجع واتخذ قراراً", body.target_id)
    return {"ok": True}


@router.get("/admin/complaints")
async def admin_complaints(user: CurrentUser):
    store.require_owner(user)
    docs = await db.complaints.find().sort("created_at", -1).to_list(1000)
    threshold = (await app_settings())["complaint_threshold"]
    groups: dict[str, dict] = {}
    for d in docs:
        c = Complaint.from_mongo(d).model_dump()
        c["reason_ar"] = REASON_AR[c["reason"]]
        g = groups.setdefault(c["target_id"], {"target_id": c["target_id"], "target_name": c["target_name"], "complaints": [], "open_complainants": set()})
        g["complaints"].append(c)
        if c["status"] == "open":
            g["open_complainants"].add(c["complainant_id"])
    users = {str(u["_id"]): u async for u in db.users.find({"_id": {"$in": [ObjectId(k) for k in groups]}})}
    out = []
    for k, g in groups.items():
        u = users.get(k, {})
        n = len(g.pop("open_complainants"))
        out.append({**g, "distinct_open": n, "over_threshold": n >= threshold, "status": u.get("status", "active"),
                    "suspended_until": u.get("suspended_until"), "email": u.get("email", "")})
    out.sort(key=lambda x: (-x["distinct_open"], x["target_name"]))
    return {"threshold": threshold, "users": out}


class ActionIn(BaseModel):
    action: Literal["dismiss", "warn", "suspend", "ban", "reactivate"]
    days: int = Field(7, ge=1, le=365)
    note: str = Field("", max_length=300)


@router.post("/admin/users/{uid}/action")
async def admin_user_action(uid: str, body: ActionIn, user: CurrentUser):
    store.require_owner(user)
    t = await db.users.find_one({"_id": oid(uid)})
    if not t or t.get("role") == "owner":
        raise HTTPException(400, "لا يمكن تنفيذ الإجراء")
    note = f" {body.note}" if body.note else ""
    if body.action == "dismiss":
        await db.complaints.update_many({"target_id": uid, "status": "open"}, {"$set": {"status": "dismissed"}})
        return {"ok": True}
    await db.complaints.update_many({"target_id": uid, "status": "open"}, {"$set": {"status": "actioned"}})
    if body.action == "warn":
        await notify(uid, "warning", "إنذار من إدارة لعبتنا", "وصلتنا شكاوى بخصوص التزامك. تكرار المخالفات قد يؤدي لإيقاف حسابك." + note, None)
    elif body.action == "suspend":
        until = (datetime.now(timezone.utc) + timedelta(days=body.days)).isoformat()
        await db.users.update_one({"_id": t["_id"]}, {"$set": {"status": "suspended", "suspended_until": until}})
        await notify(uid, "warning", "تم إيقاف حسابك مؤقتاً", f"حسابك موقوف لمدة {body.days} يوم." + note, None)
    elif body.action == "ban":
        await db.users.update_one({"_id": t["_id"]}, {"$set": {"status": "banned"}})
        await db.banned_emails.update_one({"email": t["email"]}, {"$set": {"email": t["email"], "at": now_iso()}}, upsert=True)
    else:
        await db.users.update_one({"_id": t["_id"]}, {"$set": {"status": "active", "suspended_until": None}})
        await db.banned_emails.delete_one({"email": t["email"]})
    return {"ok": True}


def pledge_en(cfg: dict) -> str:
    from server import DEFAULT_PLEDGE_EN  # noqa: PLC0415
    return cfg.get("pledge_text_en") or DEFAULT_PLEDGE_EN


class SettingsIn(BaseModel):
    # every field is optional: omitted fields keep their stored value
    complaint_threshold: Optional[int] = Field(None, ge=1, le=50)
    confirm_fee: Optional[float] = Field(None, ge=0, le=100)
    debt_limit: Optional[float] = Field(None, ge=0.5, le=1000)
    pledge_text: Optional[str] = Field(None, min_length=10, max_length=2000)
    pledge_text_en: Optional[str] = Field(None, min_length=10, max_length=2000)  # English version (no re-accept needed)


@router.get("/admin/settings")
async def get_settings(user: CurrentUser):
    store.require_owner(user)
    cfg = await app_settings()
    return {"complaint_threshold": cfg["complaint_threshold"], "pledge_text": cfg["pledge_text"], "pledge_text_en": pledge_en(cfg), "pledge_version": cfg["pledge_version"],
            "confirm_fee": cfg.get("confirm_fee", 0.5), "debt_limit": cfg.get("debt_limit", 5)}


@router.put("/admin/settings")
async def put_settings(body: SettingsIn, user: CurrentUser):
    store.require_owner(user)
    cfg = await app_settings()
    upd: dict[str, Any] = {k: v for k, v in body.model_dump(exclude={"pledge_text"}).items() if v is not None}
    if body.pledge_text is not None and body.pledge_text.strip() != cfg["pledge_text"]:  # new pledge version → everyone re-accepts
        upd.update(pledge_text=body.pledge_text.strip(), pledge_version=cfg["pledge_version"] + 1)
    await db.settings.update_one({"key": "app"}, {"$set": upd})
    return await get_settings(user)
