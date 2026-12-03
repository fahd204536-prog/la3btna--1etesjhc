"""Phase 6b — organizer edits / cancels their activity (participants + pending requesters notified, chat system message)."""
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import fees
from server import AUDIENCE_FOR, UNLIMITED_CAP, Activity, CurrentUser, activity_out, db, notify, now_iso, oid
from social import Message

router = APIRouter(prefix="/api")
KSA = timezone(timedelta(hours=3))
DAYS = ["الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]


def ksa_label(iso: str) -> str:
    d = datetime.fromisoformat(iso).astimezone(KSA)
    h = d.hour % 12 or 12
    return f"{DAYS[d.weekday()]} {d.day}/{d.month} {h}:{d.minute:02d} {'م' if d.hour >= 12 else 'ص'}"


async def load_own(aid: str, user) -> dict:
    doc = await db.activities.find_one({"_id": oid(aid)})
    if not doc:
        raise HTTPException(404, "النشاط غير موجود")
    if doc["organizer_id"] != user.id:
        raise HTTPException(403, "التعديل للمنظم فقط")
    if doc.get("status") == "cancelled":
        raise HTTPException(400, "النشاط ملغى")
    if doc["starts_at"] <= now_iso():
        raise HTTPException(400, "لا يمكن التعديل أو الإلغاء بعد بدء النشاط")
    return doc


async def tell_everyone(doc: dict, ntype: str, title: str, body: str, chat_text: str):
    aid = str(doc["_id"])
    pend = [r["user_id"] async for r in db.join_requests.find({"activity_id": aid, "status": "pending"}, {"user_id": 1})]
    for uid in set(doc["participants"] + pend) - {doc["organizer_id"]}:
        await notify(uid, ntype, title, body, aid)
    await db.messages.insert_one(Message(activity_id=aid, user_id="system", user_name="لعبتنا", text=chat_text, system=True).to_mongo())


class EditIn(BaseModel):
    title: Optional[str] = Field(None, min_length=3, max_length=80)
    description: Optional[str] = Field(None, max_length=500)
    starts_at: Optional[datetime] = None
    region: Optional[str] = None
    city: Optional[str] = None
    district: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    platform: Optional[str] = None
    max_participants: Optional[int] = Field(None, ge=2, le=100)
    unlimited: Optional[bool] = None
    audience: Optional[Literal["men", "women"]] = None
    min_level: Optional[Literal["", "beginner", "amateur", "intermediate", "advanced", "pro"]] = None  # "" = open
    age_min: Optional[int] = Field(None, ge=0, le=99)  # 0 = no limit
    age_max: Optional[int] = Field(None, ge=0, le=99)


@router.put("/activities/{aid}")
async def edit_activity(aid: str, body: EditIn, user: CurrentUser):
    doc = await load_own(aid, user)
    game = await db.games.find_one({"key": doc["game_key"]}) or {}
    upd = {k: v for k, v in body.model_dump(exclude_unset=True).items() if k != "starts_at" and (v is not None or k in ("min_level", "age_min", "age_max"))}
    changes = []
    if body.starts_at:
        st = body.starts_at if body.starts_at.tzinfo else body.starts_at.replace(tzinfo=timezone.utc)
        if st <= datetime.now(timezone.utc):
            raise HTTPException(400, "الموعد الجديد مضى")
        iso = st.astimezone(timezone.utc).isoformat()
        if iso != doc["starts_at"]:
            upd["starts_at"] = iso
            changes.append(f"تغيّر الموعد إلى {ksa_label(iso)}")
    unlimited = upd.get("unlimited", doc.get("unlimited", False))
    if unlimited and not game.get("allow_unlimited"):
        raise HTTPException(400, "العدد المفتوح غير متاح لهذه اللعبة")
    if unlimited:
        upd["max_participants"] = UNLIMITED_CAP
        if not doc.get("unlimited"):
            changes.append("أصبح العدد مفتوحاً بلا حد")
    elif "max_participants" in upd or doc.get("unlimited"):
        mx = upd.get("max_participants") or (doc["max_participants"] if not doc.get("unlimited") else None)
        if not mx:
            raise HTTPException(400, "حدد العدد المطلوب")
        if mx < len(doc["participants"]):
            raise HTTPException(400, f"لا يمكن أن يقل العدد عن المقبولين حالياً ({len(doc['participants'])})")
        upd["max_participants"] = mx
        if mx != doc["max_participants"]:
            changes.append(f"تغيّر العدد المطلوب إلى {mx}")
    if "audience" in upd and upd["audience"] != doc.get("audience"):
        if game.get("gender_policy") != "separate":
            raise HTTPException(400, "هذه اللعبة مفتوحة للجميع")
        if len(doc["participants"]) > 1:
            raise HTTPException(400, "لا يمكن تغيير الفئة بعد قبول مشاركين")
        if AUDIENCE_FOR.get(user.gender or "") != upd["audience"]:
            raise HTTPException(400, "لا يمكنك تنظيم نشاط لفئة مختلفة عن فئتك")
        changes.append("تغيّرت الفئة")
    else:
        upd.pop("audience", None)
    if doc.get("mode") == "in_person" and any(k in upd and upd[k] != doc.get(k) for k in ("city", "district", "lat", "lng")):
        changes.append(f"تغيّر المكان إلى {'، '.join(x for x in (upd.get('district', doc.get('district')), upd.get('city', doc.get('city'))) if x)}")
    if "title" in upd and upd["title"] != doc["title"]:
        changes.append(f"تغيّر العنوان إلى «{upd['title']}»")
    if "description" in upd and upd["description"] != doc.get("description", ""):
        changes.append("تحدّث وصف النشاط")
    for k in ("min_level", "age_min", "age_max"):
        if k in upd and not upd[k]:
            upd[k] = None
    lo, hi = upd.get("age_min", doc.get("age_min")), upd.get("age_max", doc.get("age_max"))
    if lo and hi and lo > hi:
        raise HTTPException(400, "الحد الأدنى للعمر أكبر من الأعلى")
    if any(k in upd and upd[k] != doc.get(k) for k in ("min_level", "age_min", "age_max")):
        changes.append("تغيّر المستوى أو الفئة العمرية المطلوبة")
    if not upd:
        raise HTTPException(400, "لا يوجد تعديل")
    await db.activities.update_one({"_id": doc["_id"]}, {"$set": upd})
    new = await db.activities.find_one({"_id": doc["_id"]})
    if changes:
        text = " • ".join(changes)
        await tell_everyone(new, "activity_update", f"تعديل على «{new['title']}»", text, f"عدّل المنظم النشاط: {text}")
    return {**activity_out(Activity.from_mongo(new)), "changes": changes}


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


@router.post("/activities/{aid}/cancel")
async def cancel_activity(aid: str, body: CancelIn, user: CurrentUser):
    doc = await load_own(aid, user)
    r = await db.activities.update_one({"_id": doc["_id"], "status": {"$ne": "cancelled"}}, {"$set": {"status": "cancelled", "cancel_reason": body.reason}})
    if not r.modified_count:
        raise HTTPException(400, "النشاط ملغى مسبقاً")
    await tell_everyone(doc, "activity_cancelled", "أُلغي النشاط", f"ألغى المنظم «{doc['title']}»: {body.reason}", f"أُلغي النشاط: {body.reason}")
    await db.join_requests.update_many({"activity_id": aid, "status": "pending"}, {"$set": {"status": "rejected"}})
    note = None
    if doc.get("booking_id"):  # participants' confirmation fees come back; the venue booking itself stays with the organizer
        await fees.refund_fees([aid], f"إلغاء «{doc['title']}»")
        note = "أُعيدت رسوم الجدية للمشاركين. حجز الملعب ما زال قائماً — ألغِه من «حجوزاتي» إذا لم تعد بحاجة إليه."
    return {"ok": True, "note": note}
