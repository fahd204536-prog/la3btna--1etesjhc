"""Phase 6b — security: strong passwords, login lockout, email OTP (Resend), trusted devices, password reset."""
import asyncio
import hashlib
import ipaddress
import logging
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from html import escape
from html.parser import HTMLParser
from typing import Literal, Optional
from urllib.parse import urlparse

import httpx
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from pymongo import ASCENDING, IndexModel

import p6c
import store

from server import INDEXES, JWT_SECRET, CurrentUser, User, check_status, create_token, db, hash_password, me_out, now_iso, oid, verify_password

router = APIRouter(prefix="/api")
log = logging.getLogger(__name__)
RESEND_URL = "https://api.resend.com/emails"
# TESTING ONLY: skip the email code on signup/login (no verified sending domain yet). Never enable in production.
EMAIL_VERIFICATION_DISABLED = os.environ.get("EMAIL_VERIFICATION_DISABLED", "").strip().lower() == "true"
if EMAIL_VERIFICATION_DISABLED:
    log.warning("EMAIL_VERIFICATION_DISABLED=true — signups and logins skip the email code (testing only)")
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
EMAIL_FROM = os.environ.get("EMAIL_FROM", "")  # an address on a domain verified in Resend, e.g. no-reply@yourdomain.com
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "Leabatna")
if not (RESEND_API_KEY and EMAIL_FROM):
    log.warning("RESEND_API_KEY / EMAIL_FROM not set: OTP emails will fail")
MAX_FAILS, LOCK_MIN = 5, 15
OTP_TTL_MIN, OTP_TRIES, RESEND_SEC, DEVICE_DAYS = 10, 5, 60, 30
Purpose = Literal["signup", "login", "reset"]
SEED_EMAILS = ["owner@leabatna.com", "organizer@leabatna.com", "player@leabatna.com", "player2@leabatna.com",
               "partner@leabatna.com", "venue@leabatna.com", "academy@leabatna.com"]


def check_strength(p: str) -> str:
    if len(p) < 8 or not re.search(r"[A-Za-z\u0600-\u06FF]", p) or not re.search(r"\d", p):
        raise ValueError("كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي على حروف وأرقام")
    return p


def h(s: str) -> str:
    return hashlib.sha256(f"{s}:{JWT_SECRET}".encode()).hexdigest()


# ---------- Email (guardrail gate per playbook) ----------
_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv", "send us your password",
             "enter your password below", "confirm your card number", "your full card number", "seed phrase", "recovery phrase",
             "verify your card", "social security number", "confirm your bank details")


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


class _Scan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls = set(), []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _Scan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"credential ask {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://") or not _host_ok(urlparse(low).hostname or "") or urlparse(low).username is not None:
            raise ValueError(f"unsafe url {url!r} (G3)")


async def send_email(*, to: str, subject: str, html: str) -> None:
    _assert_safe_email(subject, html)
    if not (RESEND_API_KEY and EMAIL_FROM):
        log.error("email not configured (RESEND_API_KEY / EMAIL_FROM)")
        raise HTTPException(503, "تعذر إرسال رمز التحقق إلى بريدك حالياً — حاول مرة أخرى بعد قليل")
    try:
        async with httpx.AsyncClient(timeout=30) as c:
            r = await c.post(RESEND_URL, headers={"Authorization": f"Bearer {RESEND_API_KEY}"},
                             json={"from": f"{EMAIL_FROM_NAME} <{EMAIL_FROM}>", "to": [to], "subject": subject, "html": html})
        r.raise_for_status()
    except httpx.HTTPStatusError as e:
        try:
            err = e.response.json()
            code = str(err.get("name") or err.get("code") or "")
        except (ValueError, AttributeError):
            code = ""
        log.warning("email send failed %s %s", e.response.status_code, code)
        if e.response.status_code == 429 or code in ("rate_limit_exceeded", "daily_quota_exceeded"):
            wait = e.response.headers.get("retry-after")
            raise HTTPException(429, f"خدمة البريد مزدحمة حالياً — انتظر {wait + ' ثانية' if wait and wait.isdigit() else 'دقيقة'} ثم أعد المحاولة")
        raise HTTPException(503, "تعذر إرسال رمز التحقق إلى بريدك حالياً — حاول مرة أخرى بعد قليل")
    except Exception as exc:
        log.error("email send error: %s", exc)
        raise HTTPException(503, "تعذر إرسال رمز التحقق إلى بريدك حالياً — حاول مرة أخرى بعد قليل")


TITLES = {"signup": "تأكيد بريدك الإلكتروني", "login": "رمز تسجيل الدخول", "reset": "إعادة تعيين كلمة المرور", "email": "تأكيد بريدك الإلكتروني الجديد"}


TITLES_EN = {"signup": "Confirm your email", "login": "Your sign-in code", "reset": "Reset your password", "email": "Confirm your new email"}


def otp_html(name: str, code: str, purpose: str, lang: str = "ar") -> str:
    if lang == "en":
        return f"""<table role="presentation" width="100%" style="background:#0E0C0D;padding:24px 0"><tr><td align="center">
<table role="presentation" width="480" style="max-width:480px;background:#1A1517;border:1px solid #D9B46C;border-radius:16px;font-family:Arial,sans-serif;text-align:left">
<tr><td style="background:#7D1A35;border-radius:16px 16px 0 0;padding:22px;text-align:center">
<div style="font-size:30px;font-weight:bold;color:#D9B46C">&#9917; Leabatna</div>
<div style="font-size:13px;color:#F5EFE6;margin-top:4px">Meet up and play</div></td></tr>
<tr><td style="padding:24px;color:#F5EFE6;font-size:15px;line-height:1.7">
<p style="margin:0 0 8px">Hi {escape(name)},</p>
<p style="margin:0 0 16px">{TITLES_EN[purpose]} — use this code in the Leabatna app:</p>
<div style="font-size:34px;letter-spacing:10px;font-weight:bold;color:#D9B46C;text-align:center;background:#0E0C0D;border:1px dashed #D9B46C;border-radius:12px;padding:14px">{code}</div>
<p style="margin:16px 0 0;font-size:13px;color:#CFC5B8">Valid for {OTP_TTL_MIN} minutes. If you didn't request it, ignore this email.</p>
</td></tr><tr><td style="padding:14px 24px;border-top:1px solid #3a2e31;font-size:11px;color:#A0958A">Sent by Leabatna. We will never ask for your password or code by email.</td></tr>
</table></td></tr></table>"""
    # fixed server-side template; only the escaped name and the code are interpolated (G2/G4)
    return f"""<table role="presentation" width="100%" style="background:#0E0C0D;padding:24px 0" dir="rtl"><tr><td align="center">
<table role="presentation" width="480" style="max-width:480px;background:#1A1517;border:1px solid #D9B46C;border-radius:16px;font-family:Tahoma,Arial,sans-serif;text-align:right">
<tr><td style="background:#7D1A35;border-radius:16px 16px 0 0;padding:22px;text-align:center">
<div style="font-size:30px;font-weight:bold;color:#D9B46C">&#9917; لعبتنا</div>
<div style="font-size:13px;color:#F5EFE6;margin-top:4px">نلقى بعض ونلعب</div></td></tr>
<tr><td style="padding:24px;color:#F5EFE6;font-size:15px;line-height:1.8">
<p style="margin:0 0 8px">مرحباً {escape(name)}،</p>
<p style="margin:0 0 16px">{TITLES[purpose]} — استخدم هذا الرمز داخل تطبيق لعبتنا:</p>
<div style="font-size:34px;letter-spacing:10px;font-weight:bold;color:#D9B46C;text-align:center;background:#0E0C0D;border:1px dashed #D9B46C;border-radius:12px;padding:14px;direction:ltr">{code}</div>
<p style="margin:16px 0 0;font-size:13px;color:#CFC5B8">صالح لمدة {OTP_TTL_MIN} دقائق. إذا لم تطلب هذا الرمز فتجاهل الرسالة.</p>
</td></tr><tr><td style="padding:14px 24px;border-top:1px solid #3a2e31;font-size:11px;color:#A0958A">أُرسلت من {escape(EMAIL_FROM_NAME)}. لن نطلب منك كلمة المرور أو الرمز عبر البريد أبداً.</td></tr>
</table></td></tr></table>"""


async def start_otp(user: dict, purpose: str, force: bool = True, extra: Optional[dict] = None, key: Optional[str] = None) -> dict:
    key = key or user["email"]  # otp lookup key (email-change uses a per-user key)
    prev = await db.otps.find_one({"email": key, "purpose": purpose})
    if prev and prev["sent_at"] > (datetime.now(timezone.utc) - timedelta(seconds=RESEND_SEC)).isoformat():
        if not force:
            raise HTTPException(429, "انتظر دقيقة قبل طلب رمز جديد")
        return {"otp_required": True, "purpose": purpose, "email": user["email"], "resend_in": RESEND_SEC}
    code = f"{secrets.randbelow(1000000):06d}"
    en = user.get("lang") == "en"
    await send_email(to=user["email"], subject=f"{TITLES_EN[purpose]} — Leabatna" if en else f"{TITLES[purpose]} — لعبتنا",
                     html=otp_html(user["name"], code, purpose, "en" if en else "ar"))
    await db.otps.update_one({"email": key, "purpose": purpose},
                             {"$set": {**(extra or {}), "code_hash": h(code), "tries": 0, "sent_at": now_iso(),
                                       "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=OTP_TTL_MIN)).isoformat()}}, upsert=True)
    return {"otp_required": True, "purpose": purpose, "email": user["email"], "resend_in": RESEND_SEC}


async def check_otp(email: str, purpose: str, code: str):
    o = await db.otps.find_one({"email": email, "purpose": purpose})
    if not o or o["expires_at"] < now_iso():
        raise HTTPException(400, "انتهت صلاحية الرمز — اطلب رمزاً جديداً")
    if o["tries"] >= OTP_TRIES:
        raise HTTPException(429, "تجاوزت عدد المحاولات — اطلب رمزاً جديداً")
    if not secrets.compare_digest(o["code_hash"], h(code.strip())):
        await db.otps.update_one({"_id": o["_id"]}, {"$inc": {"tries": 1}})
        left = OTP_TRIES - o["tries"] - 1
        raise HTTPException(400, f"الرمز غير صحيح — تبقّى {left} محاولات" if left else "الرمز غير صحيح — اطلب رمزاً جديداً")
    await db.otps.delete_one({"_id": o["_id"]})


# ---------- Rate limits (Mongo-backed, so they survive restarts) ----------
RATE_LIMITS = {  # bucket: (max requests, window seconds)
    "register": (5, 3600),       # per IP
    "forgot_ip": (10, 3600),     # per IP
    "forgot_email": (3, 3600),   # per email (on top of the 60 s resend gap)
    "resend_ip": (15, 3600),     # per IP
}
INDEXES.update({"rate_hits": [IndexModel([("at", ASCENDING)], name="ttl", expireAfterSeconds=86400),
                              IndexModel([("bucket", ASCENDING), ("key", ASCENDING), ("at", ASCENDING)], name="bucket_key_at")]})


def client_ip(request: Request) -> str:
    # last X-Forwarded-For hop is appended by our ingress (the left-most entries are client-controlled)
    return (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[-1].strip()


async def rate_limit(bucket: str, key: str):
    limit, window = RATE_LIMITS[bucket]
    now = datetime.now(timezone.utc)
    if await db.rate_hits.count_documents({"bucket": bucket, "key": key, "at": {"$gte": now - timedelta(seconds=window)}}) >= limit:
        raise HTTPException(429, "محاولات كثيرة — حاول مرة أخرى بعد ساعة")
    await db.rate_hits.insert_one({"bucket": bucket, "key": key, "at": now})


async def issue(doc: dict, remember: bool = False) -> dict:
    out = {"token": create_token(str(doc["_id"]), doc.get("token_version", 0)), "user": await me_out(User.from_mongo(doc))}
    if remember:
        dt = secrets.token_urlsafe(32)
        await db.trusted_devices.insert_one({"user_id": str(doc["_id"]), "token_hash": h(dt),
                                             "expires_at": (datetime.now(timezone.utc) + timedelta(days=DEVICE_DAYS)).isoformat()})
        out["device_token"] = dt
    return out


# ---------- Login (lockout + OTP) ----------
class LoginIn(BaseModel):
    email: EmailStr
    password: str
    device_token: Optional[str] = None


@router.post("/auth/login")
async def login(body: LoginIn, request: Request):
    email = body.email.lower()
    att = await db.login_attempts.find_one({"email": email})
    if att and att.get("locked_until") and att["locked_until"] > now_iso():
        mins = max(1, int((datetime.fromisoformat(att["locked_until"]) - datetime.now(timezone.utc)).total_seconds() // 60) + 1)
        raise HTTPException(429, f"تم قفل الدخول مؤقتاً بسبب محاولات خاطئة متكررة — حاول بعد {mins} دقيقة")
    doc = await db.users.find_one({"email": email})
    if not doc or not verify_password(body.password, doc["password_hash"]):
        n = (att or {}).get("count", 0) + 1
        upd = {"count": n, "ip": request.client.host if request.client else "", "at": now_iso()}
        if n >= MAX_FAILS:
            upd.update(count=0, locked_until=(datetime.now(timezone.utc) + timedelta(minutes=LOCK_MIN)).isoformat())
        await db.login_attempts.update_one({"email": email}, {"$set": upd}, upsert=True)
        if n >= MAX_FAILS:
            raise HTTPException(429, f"تم قفل الدخول {LOCK_MIN} دقيقة بسبب {MAX_FAILS} محاولات خاطئة")
        raise HTTPException(401, f"البريد الإلكتروني أو كلمة المرور غير صحيحة — تبقّى {MAX_FAILS - n} محاولات")
    check_status(doc)
    await db.login_attempts.delete_one({"email": email})
    if doc.get("otp_exempt") or EMAIL_VERIFICATION_DISABLED:
        if doc.get("email_verified") is False:  # exempt (test) accounts count as verified
            await db.users.update_one({"_id": doc["_id"]}, {"$set": {"email_verified": True}})
            await p6c.reward_referral(doc)
        return await issue(doc)
    if doc.get("email_verified") is False:
        return await start_otp(doc, "signup")
    if body.device_token and await db.trusted_devices.find_one({"user_id": str(doc["_id"]), "token_hash": h(body.device_token), "expires_at": {"$gt": now_iso()}}):
        return await issue(doc)
    return await start_otp(doc, "login")


class VerifyIn(BaseModel):
    email: EmailStr
    purpose: Literal["signup", "login"]
    code: str = Field(min_length=6, max_length=6)
    remember_device: bool = False


@router.post("/auth/otp/verify")
async def verify(body: VerifyIn):
    email = body.email.lower()
    doc = await db.users.find_one({"email": email})
    if not doc:
        raise HTTPException(400, "الحساب غير موجود")
    await check_otp(email, body.purpose, body.code)
    check_status(doc)
    if body.purpose == "signup":
        await db.users.update_one({"_id": doc["_id"]}, {"$set": {"email_verified": True}})
        doc["email_verified"] = True
        await p6c.reward_referral(doc)
    return await issue(doc, body.remember_device)


class ResendIn(BaseModel):
    email: EmailStr
    purpose: Purpose


@router.post("/auth/otp/resend")
async def resend(body: ResendIn, request: Request):
    await rate_limit("resend_ip", client_ip(request))
    doc = await db.users.find_one({"email": body.email.lower()})
    if not doc or not await db.otps.find_one({"email": doc["email"], "purpose": body.purpose}):
        raise HTTPException(400, "لا يوجد طلب رمز نشط — ابدأ من جديد")
    return await start_otp(doc, body.purpose, force=False)


# ---------- Forgot / change password ----------
class ForgotIn(BaseModel):
    email: EmailStr


@router.post("/auth/forgot")
async def forgot(body: ForgotIn, request: Request):
    await rate_limit("forgot_ip", client_ip(request))
    await rate_limit("forgot_email", h(body.email.lower()))  # same limit whether or not the account exists
    doc = await db.users.find_one({"email": body.email.lower()})
    if doc:  # same answer either way (no account enumeration)
        await start_otp(doc, "reset", force=True)
    return {"ok": True, "resend_in": RESEND_SEC}


class ResetIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)
    new_password: str

    _v = field_validator("new_password")(classmethod(lambda cls, v: check_strength(v)))


@router.post("/auth/reset")
async def reset(body: ResetIn):
    email = body.email.lower()
    doc = await db.users.find_one({"email": email})
    if not doc:
        raise HTTPException(400, "الرمز غير صحيح")
    await check_otp(email, "reset", body.code)
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"password_hash": hash_password(body.new_password), "email_verified": True},
                                                    "$inc": {"token_version": 1}})  # signs out every device
    await db.login_attempts.delete_one({"email": email})
    await db.trusted_devices.delete_many({"user_id": str(doc["_id"])})
    return {"ok": True}


class ChangeIn(BaseModel):
    current_password: str
    new_password: str

    _v = field_validator("new_password")(classmethod(lambda cls, v: check_strength(v)))


@router.post("/auth/change-password")
async def change_password(body: ChangeIn, user: CurrentUser):
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if not verify_password(body.current_password, doc["password_hash"]):
        raise HTTPException(400, "كلمة المرور الحالية غير صحيحة")
    tv = doc.get("token_version", 0) + 1
    await db.users.update_one({"_id": doc["_id"]}, {"$set": {"password_hash": hash_password(body.new_password), "token_version": tv}})
    await db.trusted_devices.delete_many({"user_id": user.id})  # sign out remembered devices
    return {"ok": True, "token": create_token(user.id, tv)}  # other devices are signed out; this one keeps a fresh token


# ---------- Change email (OTP to the new address, notice to the old one) ----------
class EmailChangeIn(BaseModel):
    new_email: EmailStr
    password: str


@router.post("/auth/email/change")
async def email_change(body: EmailChangeIn, user: CurrentUser):
    new = body.new_email.lower()
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    if not verify_password(body.password, doc["password_hash"]):
        raise HTTPException(400, "كلمة المرور غير صحيحة")
    if new == doc["email"]:
        raise HTTPException(400, "هذا هو بريدك الحالي")
    if await db.users.find_one({"email": new}) or await db.banned_emails.find_one({"email": new}):
        raise HTTPException(400, "البريد الإلكتروني مستخدم أو غير متاح")
    prev = await db.otps.find_one({"user_id": user.id, "purpose": "email"})
    if prev and prev["sent_at"] > (datetime.now(timezone.utc) - timedelta(seconds=RESEND_SEC)).isoformat():
        raise HTTPException(429, "انتظر دقيقة قبل طلب رمز جديد")
    await db.otps.delete_many({"user_id": user.id, "purpose": "email"})
    return await start_otp({"email": new, "name": doc["name"], "lang": doc.get("lang", "ar")}, "email", extra={"user_id": user.id, "new_email": new}, key=f"chg:{user.id}")


class EmailVerifyIn(BaseModel):
    code: str = Field(min_length=6, max_length=6)


@router.post("/auth/email/verify")
async def email_verify(body: EmailVerifyIn, user: CurrentUser):
    o = await db.otps.find_one({"user_id": user.id, "purpose": "email"})
    if not o:
        raise HTTPException(400, "لا يوجد طلب تغيير بريد نشط")
    new = o["new_email"]
    await check_otp(o["email"], "email", body.code)
    if await db.users.find_one({"email": new}):
        raise HTTPException(400, "البريد الإلكتروني مستخدم")
    doc = await db.users.find_one({"_id": ObjectId(user.id)})
    upd = {"email": new, "email_verified": True}
    if doc.get("role") == "owner":  # the owner moved to a real inbox — OTP now applies
        upd["otp_exempt"] = False
    await db.users.update_one({"_id": doc["_id"]}, {"$set": upd})
    await db.partners.update_many({"user_id": user.id}, {"$set": {"email": new}})
    await db.login_attempts.delete_one({"email": doc["email"]})
    try:  # courtesy notice to the old address
        if doc.get("lang") == "en":
            await send_email(to=doc["email"], subject="Your account email was changed — Leabatna", html=notice_html_en(doc["name"], new))
        else:
            await send_email(to=doc["email"], subject="تم تغيير بريد حسابك — لعبتنا", html=notice_html(doc["name"], new))
    except HTTPException:
        pass
    return await me_out(User.from_mongo(await db.users.find_one({"_id": doc["_id"]})))


def notice_html(name: str, new: str) -> str:
    masked = new[:2] + "***" + new[new.index("@"):]
    return f"""<table role="presentation" width="100%" style="background:#0E0C0D;padding:24px 0" dir="rtl"><tr><td align="center">
<table role="presentation" width="480" style="max-width:480px;background:#1A1517;border:1px solid #D9B46C;border-radius:16px;font-family:Tahoma,Arial,sans-serif;text-align:right">
<tr><td style="background:#7D1A35;border-radius:16px 16px 0 0;padding:22px;text-align:center"><div style="font-size:30px;font-weight:bold;color:#D9B46C">&#9917; لعبتنا</div></td></tr>
<tr><td style="padding:24px;color:#F5EFE6;font-size:15px;line-height:1.8"><p style="margin:0 0 8px">مرحباً {escape(name)}،</p>
<p style="margin:0">تم تغيير البريد الإلكتروني لحسابك في لعبتنا إلى {escape(masked)}. إذا لم تقم بهذا التغيير فتواصل مع دعم لعبتنا فوراً من داخل التطبيق.</p></td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #3a2e31;font-size:11px;color:#A0958A">أُرسلت من {escape(EMAIL_FROM_NAME)}.</td></tr></table></td></tr></table>"""


def notice_html_en(name: str, new: str) -> str:
    masked = new[:2] + "***" + new[new.index("@"):]
    return f"""<table role="presentation" width="100%" style="background:#0E0C0D;padding:24px 0" dir="ltr"><tr><td align="center">
<table role="presentation" width="480" style="max-width:480px;background:#1A1517;border:1px solid #D9B46C;border-radius:16px;font-family:Tahoma,Arial,sans-serif;text-align:left">
<tr><td style="background:#7D1A35;border-radius:16px 16px 0 0;padding:22px;text-align:center"><div style="font-size:30px;font-weight:bold;color:#D9B46C">&#9917; Leabatna</div></td></tr>
<tr><td style="padding:24px;color:#F5EFE6;font-size:15px;line-height:1.8"><p style="margin:0 0 8px">Hi {escape(name)},</p>
<p style="margin:0">Your Leabatna account email was changed to {escape(masked)}. If you didn't make this change, contact Leabatna support from inside the app right away.</p></td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #3a2e31;font-size:11px;color:#A0958A">Sent by {escape(EMAIL_FROM_NAME)}.</td></tr></table></td></tr></table>"""


# ---------- Owner ----------
@router.post("/admin/users/{uid}/unlock")
async def unlock(uid: str, user: CurrentUser):
    store.require_owner(user)
    t = await db.users.find_one({"_id": oid(uid)})
    if not t:
        raise HTTPException(404, "المستخدم غير موجود")
    await db.login_attempts.delete_one({"email": t["email"]})
    return {"ok": True}


class OnIn(BaseModel):
    on: bool


@router.put("/admin/users/{uid}/otp-exempt")
async def otp_exempt(uid: str, body: OnIn, user: CurrentUser):
    store.require_owner(user)
    res = await db.users.update_one({"_id": oid(uid)}, {"$set": {"otp_exempt": body.on}})
    if not res.matched_count:
        raise HTTPException(404, "المستخدم غير موجود")
    return {"ok": True}


async def lock_info(email: str) -> Optional[str]:
    a = await db.login_attempts.find_one({"email": email})
    return a["locked_until"] if a and a.get("locked_until") and a["locked_until"] > now_iso() else None


async def seed_exempt():
    await db.users.update_many({"email": {"$in": SEED_EMAILS}}, {"$set": {"otp_exempt": True}})


# ---------- Maintenance: drop signups that never verified their email ----------
UNVERIFIED_TTL = timedelta(hours=48)


async def cleanup_unverified() -> int:
    cutoff = (datetime.now(timezone.utc) - UNVERIFIED_TTL).isoformat()
    n = 0
    async for d in db.users.find({"email_verified": False, "role": "user", "created_at": {"$lt": cutoff}}, {"email": 1, "dues": 1}):
        if (await db.users.delete_one({"_id": d["_id"], "email_verified": False})).deleted_count:
            n += 1
            await db.otps.delete_many({"email": d["email"]})
            if (d.get("dues") or 0) > 0:  # dues carried over from a deleted account stay with the email
                await db.deleted_dues.update_one({"email": d["email"]}, {"$inc": {"dues": d["dues"]}, "$set": {"at": now_iso()}}, upsert=True)
    if n:
        log.info("removed %d unverified signups", n)
    return n


async def maintenance_loop():
    while True:
        try:
            await cleanup_unverified()
        except Exception as exc:  # keep the loop alive
            log.error("maintenance loop: %s", exc)
        try:
            import store  # late import: store imports server, which imports this module
            await store.sweep_moyasar()
        except Exception as exc:
            log.error("moyasar sweep: %s", exc)
        await asyncio.sleep(3600)
