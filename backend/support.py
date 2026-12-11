"""Customer support: FAQ and in-app support tickets answered by the owner from the admin panel."""
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator
from pymongo import ASCENDING, DESCENDING, IndexModel

import security
from server import INDEXES, CurrentUser, User, db, notify, now_iso, oid

router = APIRouter(prefix="/api")

INDEXES.update({"support_tickets": [IndexModel([("user_id", ASCENDING), ("updated_at", DESCENDING)], name="user_updated"),
                                    IndexModel([("status", ASCENDING), ("updated_at", DESCENDING)], name="status_updated")]})
security.RATE_LIMITS.setdefault("support_ticket", (5, 3600))  # new tickets per user per hour
security.RATE_LIMITS.setdefault("support_message", (30, 3600))  # replies per user per hour

MAX_OPEN = 3  # open tickets per user at a time
MAX_MESSAGES = 100  # per ticket
CATEGORIES = Literal["account", "booking", "payment", "activity", "partner", "bug", "suggestion", "other"]
Status = Literal["open", "answered", "closed"]

FAQ = {
    "ar": [
        ("كيف أنضم لنشاط؟", "افتح النشاط من الرئيسية أو الخريطة واضغط «اطلب الانضمام». يصلك إشعار لما يقبلك المنظم."),
        ("كيف أحجز ملعب؟ وكيف أدفع؟", "من صفحة الملعب اختر اليوم والوقت ثم أكّد الحجز. سعر الملعب يُدفع كاش في الملعب، وتظهر حجوزاتك في «حجوزاتي»."),
        ("وش هي رسوم الجدية؟", "مبلغ رمزي (0.5 ريال) يُضاف لمستحقاتك عند تأكيد مقعدك في نشاط مرتبط بحجز ملعب، لضمان الحضور. يُسترد إذا ألغى الملعب، وتقدر تسدده من «مستحقاتي»."),
        ("ما وصلني رمز التحقق على البريد", "تأكد من مجلد الرسائل غير المرغوبة، وانتظر دقيقة قبل طلب رمز جديد. إذا استمرت المشكلة افتح تذكرة دعم."),
        ("نسيت كلمة المرور", "من شاشة الدخول اضغط «نسيت كلمة المرور» ويصلك رمز على بريدك لتعيينها."),
        ("كيف ألغي حجز أو أنسحب من نشاط؟", "الحجوزات من «حجوزاتي»، والأنشطة من صفحة النشاط نفسه. الإلغاء المتكرر قبل الموعد بوقت قصير يأثر على تقييمك."),
        ("شخص أزعجني، وش أسوي؟", "افتح ملفه الشخصي واضغط «حظر» أو «إبلاغ». الإدارة تراجع البلاغات وتتخذ الإجراء المناسب."),
        ("كيف أسجّل ملعبي أو أكاديميتي؟", "من «ملفي» اضغط «انضم كشريك» وعبّ البيانات. نراجع الطلب ونتواصل معك."),
        ("كيف أحذف حسابي؟", "من «ملفي» ← «الأمان والحساب» ← «حذف الحساب»."),
    ],
    "en": [
        ("How do I join an activity?", "Open the activity from Home or the map and tap “Request to join”. You get a notification when the organizer accepts you."),
        ("How do I book a court and pay?", "On the venue page pick the day and time and confirm. The court price is paid in cash at the venue; your bookings are in “My bookings”."),
        ("What is the confirmation fee?", "A small amount (0.5 SAR) added to your dues when you confirm a spot in an activity linked to a venue booking, to make sure people show up. It is refunded if the venue cancels; pay it from “My dues”."),
        ("I didn't get the email code", "Check your spam folder and wait a minute before asking for a new code. If it keeps happening, open a support ticket."),
        ("I forgot my password", "On the sign-in screen tap “Forgot password” and we email you a code to set a new one."),
        ("How do I cancel a booking or leave an activity?", "Bookings from “My bookings”, activities from the activity page. Frequent last-minute cancellations affect your rating."),
        ("Someone is bothering me", "Open their profile and tap “Block” or “Report”. The team reviews reports and takes action."),
        ("How do I list my venue or academy?", "From Profile tap “Become a partner” and fill in the form. We review it and get back to you."),
        ("How do I delete my account?", "Profile → Security & account → Delete account."),
    ],
}


class TicketIn(BaseModel):
    category: CATEGORIES = "other"
    subject: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=5, max_length=3000)
    app_version: Optional[str] = Field(default=None, max_length=40)
    platform: Optional[str] = Field(default=None, max_length=20)

    @field_validator("subject", "message")
    @classmethod
    def strip(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("النص قصير جداً")
        return v


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=3000)

    @field_validator("text")
    @classmethod
    def strip(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("اكتب رسالة")
        return v.strip()


def ticket_out(d: dict, full: bool = False) -> dict:
    out = {"id": str(d["_id"]), "category": d["category"], "subject": d["subject"], "status": d["status"],
           "created_at": d["created_at"], "updated_at": d["updated_at"], "user_id": d["user_id"], "user_name": d.get("user_name", ""),
           "unread_user": d.get("unread_user", False), "unread_owner": d.get("unread_owner", False),
           "last_message": (d.get("messages") or [{}])[-1].get("text", "")[:140]}
    if full:
        out["messages"] = d.get("messages", [])
        out["user_email"] = d.get("user_email", "")
        out["app_version"], out["platform"] = d.get("app_version"), d.get("platform")
    return out


async def owner_ids() -> list:
    return [str(u["_id"]) async for u in db.users.find({"role": "owner", "status": {"$ne": "deleted"}}, {"_id": 1})]


async def load(tid: str, user: User) -> dict:
    d = await db.support_tickets.find_one({"_id": oid(tid)})
    if not d or (d["user_id"] != user.id and user.role != "owner"):
        raise HTTPException(404, "غير موجود")
    return d


@router.get("/support/faq")
async def faq(lang: str = "ar"):
    return [{"q": q, "a": a} for q, a in FAQ["en" if lang == "en" else "ar"]]


@router.post("/support/tickets")
async def create_ticket(body: TicketIn, user: CurrentUser):
    if await db.support_tickets.count_documents({"user_id": user.id, "status": {"$ne": "closed"}}) >= MAX_OPEN:
        raise HTTPException(400, "عندك تذاكر مفتوحة — تابعها أو أغلقها قبل فتح تذكرة جديدة")
    await security.rate_limit("support_ticket", user.id)
    now = now_iso()
    doc = {"user_id": user.id, "user_name": user.name, "user_email": user.email, "category": body.category, "subject": body.subject,
           "status": "open", "created_at": now, "updated_at": now, "unread_user": False, "unread_owner": True,
           "app_version": body.app_version, "platform": body.platform,
           "messages": [{"from": "user", "text": body.message, "at": now}]}
    res = await db.support_tickets.insert_one(doc)
    for oid_ in await owner_ids():
        await notify(oid_, "support_admin", "تذكرة دعم جديدة", f"{user.name}: {body.subject}", str(res.inserted_id))
    doc["_id"] = res.inserted_id
    return ticket_out(doc, full=True)


@router.get("/support/tickets")
async def my_tickets(user: CurrentUser):
    return [ticket_out(d) async for d in db.support_tickets.find({"user_id": user.id}).sort("updated_at", -1).limit(50)]


@router.get("/support/tickets/{tid}")
async def get_ticket(tid: str, user: CurrentUser):
    d = await load(tid, user)
    flag = "unread_user" if d["user_id"] == user.id else "unread_owner"
    if d.get(flag):
        await db.support_tickets.update_one({"_id": d["_id"]}, {"$set": {flag: False}})
        d[flag] = False
    return ticket_out(d, full=True)


@router.post("/support/tickets/{tid}/messages")
async def add_message(tid: str, body: MessageIn, user: CurrentUser):
    d = await load(tid, user)
    if d["status"] == "closed":
        raise HTTPException(400, "التذكرة مغلقة — افتح تذكرة جديدة")
    if len(d.get("messages", [])) >= MAX_MESSAGES:
        raise HTTPException(400, "وصلت التذكرة للحد الأقصى من الرسائل — افتح تذكرة جديدة")
    from_support = user.role == "owner" and d["user_id"] != user.id
    if not from_support:
        await security.rate_limit("support_message", user.id)
    now = now_iso()
    upd = {"updated_at": now, "status": "answered" if from_support else "open",
           "unread_user": from_support, "unread_owner": not from_support}
    await db.support_tickets.update_one({"_id": d["_id"]}, {"$set": upd, "$push": {"messages": {"from": "support" if from_support else "user", "text": body.text, "at": now}}})
    if from_support:
        await notify(d["user_id"], "support", "رد من خدمة العملاء", d["subject"], tid)
    else:
        for oid_ in await owner_ids():
            await notify(oid_, "support_admin", "رد جديد على تذكرة دعم", f"{d.get('user_name', '')}: {d['subject']}", tid)
    return ticket_out(await db.support_tickets.find_one({"_id": d["_id"]}), full=True)


@router.post("/support/tickets/{tid}/close")
async def close_ticket(tid: str, user: CurrentUser):
    d = await load(tid, user)
    by_support = user.role == "owner" and d["user_id"] != user.id
    await db.support_tickets.update_one({"_id": d["_id"]}, {"$set": {"status": "closed", "updated_at": now_iso(),
                                                                     "unread_user": by_support, "unread_owner": False}})
    if by_support:
        await notify(d["user_id"], "support", "تم إغلاق تذكرة الدعم", d["subject"], tid)
    return {"ok": True}


@router.get("/admin/support")
async def admin_tickets(user: CurrentUser, status: Optional[Status] = None, limit: int = 100):
    if user.role != "owner":
        raise HTTPException(403, "للمالك فقط")
    q = {"status": status} if status else {"status": {"$ne": "closed"}}
    cur = db.support_tickets.find(q).sort([("unread_owner", -1), ("updated_at", -1)]).limit(max(1, min(limit, 200)))
    return [ticket_out(d) async for d in cur]

