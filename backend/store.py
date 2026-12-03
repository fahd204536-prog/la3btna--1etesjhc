"""Store: partner applications/contracts, products, cart orders, Stripe + COD payments, object-storage uploads."""
import asyncio
import logging
import os
import uuid
from datetime import datetime, timezone
from typing import Any, List, Literal, Optional
from urllib.parse import quote

import certifi
import requests
import stripe
from bson import ObjectId
from emergentintegrations.payments.stripe.checkout import CheckoutSessionRequest, StripeCheckout
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, EmailStr, Field, field_validator

from server import BaseDocument, CurrentUser, User, db, get_current_user, notify, now_iso, oid

router = APIRouter(prefix="/api")
stripe.ca_bundle_path = certifi.where()  # stripe's bundled CA list fails on the integrations proxy cert

CATEGORIES = {"kits": "أطقم", "shoes": "جزم", "trophies": "كؤوس", "medals": "ميداليات", "designs": "تصاميم", "accessories": "إكسسوارات"}
BUSINESS_TYPES = ["متجر رياضي", "نادي", "ملعب", "مصنع", "مستثمر"]
ORDER_STATUSES = ["pending_payment", "pending", "processing", "shipped", "delivered", "cancelled"]
STATUS_AR = {"pending_payment": "بانتظار الدفع", "pending": "قيد المراجعة", "processing": "قيد التجهيز",
             "shipped": "تم الشحن", "delivered": "تم التسليم", "cancelled": "ملغي"}
BRAND_NAME = "براند لعبتنا"

# ---------- Object storage ----------
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
APP_NAME = "leabatna"
_storage_key: Optional[str] = None


def init_storage(force: bool = False) -> str:
    global _storage_key
    if _storage_key and not force:
        return _storage_key
    r = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": os.environ["EMERGENT_LLM_KEY"]}, timeout=30)
    r.raise_for_status()
    _storage_key = r.json()["storage_key"]
    return _storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    r = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage(), "Content-Type": content_type},
                     data=data, timeout=120)
    if r.status_code == 404:
        r = requests.put(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage(True), "Content-Type": content_type},
                         data=data, timeout=120)
    r.raise_for_status()
    return r.json()


def get_object(path: str) -> tuple[bytes, str]:
    r = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": init_storage()}, timeout=60)
    r.raise_for_status()
    return r.content, r.headers.get("Content-Type", "application/octet-stream")


# ---------- Models ----------
class Contract(BaseModel):
    commission_percent: float = Field(10, ge=0, le=100)
    discount_percent: float = Field(0, ge=0, le=90)
    start_date: str
    notes: str = ""


class Partner(BaseDocument):
    user_id: str
    user_name: str
    company_name: str
    contact_name: str
    phone: str
    email: str
    city: str
    business_type: str
    offering: str
    proposed_discount: float = 0
    notes: str = ""
    status: Literal["pending", "approved", "rejected"] = "pending"
    contract: Optional[Contract] = None
    decision_notes: str = ""
    decided_at: Optional[str] = None
    created_at: str = Field(default_factory=now_iso)


class PartnerApplyIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=80)
    contact_name: str = Field(min_length=2, max_length=60)
    phone: str = Field(min_length=8, max_length=20)
    email: EmailStr
    city: str = Field(min_length=2)
    business_type: str
    offering: str = Field(min_length=3, max_length=500)
    proposed_discount: float = Field(0, ge=0, le=90)
    notes: str = Field("", max_length=500)


class Product(BaseDocument):
    source: Literal["brand", "partner"]
    partner_id: Optional[str] = None
    partner_name: str = BRAND_NAME
    name: str
    description: str = ""
    price: float
    discount_percent: float = 0
    category: str
    sizes: List[str] = []
    stock: int = 0
    images: List[str] = []
    active: bool = True
    created_by: str
    created_at: str = Field(default_factory=now_iso)


class ProductIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field("", max_length=1000)
    price: float = Field(gt=0, le=100000)
    discount_percent: float = Field(0, ge=0, le=90)
    category: str
    sizes: List[str] = []
    stock: int = Field(0, ge=0, le=100000)
    images: List[str] = Field(min_length=1, max_length=6)
    active: bool = True

    @field_validator("sizes")
    @classmethod
    def check_sizes(cls, v: List[str]) -> List[str]:
        out = []
        for sz in v:
            sz = sz.strip()
            if not sz or len(sz) > 10:
                raise ValueError("مقاس غير صالح")
            if sz not in out:
                out.append(sz)
        if len(out) > 20:
            raise ValueError("عدد المقاسات كبير")
        return out


class OrderItem(BaseModel):
    product_id: str
    name: str
    image: str = ""
    size: str = ""
    qty: int
    unit_price: float
    line_total: float
    partner_id: Optional[str] = None
    partner_name: str
    commission_percent: float = 0
    commission: float = 0
    status: str = "pending"


class Shipping(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    phone: str = Field(min_length=8, max_length=20)
    region: str = Field(min_length=2)
    city: str = Field(min_length=2)
    address: str = Field(min_length=5, max_length=300)


class Order(BaseDocument):
    user_id: str
    user_name: str
    items: List[OrderItem]
    partner_ids: List[str] = []
    total: float
    commission_total: float = 0
    shipping: Shipping
    payment_method: Literal["stripe", "cod"]
    payment_status: Literal["unpaid", "paid", "failed"] = "unpaid"
    status: str
    session_id: Optional[str] = None
    stock_reserved: bool = False
    refund_required: bool = False
    created_at: str = Field(default_factory=now_iso)


class CartLine(BaseModel):
    product_id: str
    size: str = ""
    qty: int = Field(ge=1, le=20)


class OrderIn(BaseModel):
    items: List[CartLine] = Field(min_length=1, max_length=30)
    shipping: Shipping
    payment_method: Literal["stripe", "cod"]
    return_url: Optional[str] = None


def final_price(p: Product) -> float:
    return round(p.price * (1 - p.discount_percent / 100), 2)


def product_out(p: Product) -> dict:
    d = p.model_dump()
    d["final_price"] = final_price(p)
    d["category_name"] = CATEGORIES.get(p.category, p.category)
    return d


async def my_partner(user: User) -> Optional[Partner]:
    doc = await db.partners.find_one({"user_id": user.id, "status": "approved"})
    return Partner.from_mongo(doc) if doc else None


def require_owner(user: User):
    if user.role != "owner":
        raise HTTPException(403, "هذه الصفحة للمالك فقط")


# ---------- Meta ----------
@router.get("/store/meta")
async def store_meta():
    return {"categories": [{"key": k, "name": v} for k, v in CATEGORIES.items()], "business_types": BUSINESS_TYPES,
            "order_statuses": [{"key": k, "name": STATUS_AR[k]} for k in ORDER_STATUSES], "brand_name": BRAND_NAME}


# ---------- Partner applications ----------
@router.post("/partners/apply")
async def partner_apply(body: PartnerApplyIn, user: CurrentUser):
    if body.business_type not in BUSINESS_TYPES:
        raise HTTPException(400, "نوع النشاط غير صحيح")
    if await db.partners.find_one({"user_id": user.id, "status": {"$in": ["pending", "approved"]}}):
        raise HTTPException(400, "لديك طلب شراكة قائم أو شراكة مفعلة")
    app_ = Partner(user_id=user.id, user_name=user.name, **body.model_dump())
    res = await db.partners.insert_one(app_.to_mongo())
    async for o in db.users.find({"role": "owner"}):
        await notify(str(o["_id"]), "partner_application", "طلب شراكة جديد", f"{body.company_name} ({body.business_type}) يطلب الشراكة", None)
    app_.id = str(res.inserted_id)
    return app_.model_dump()


@router.get("/partners/me")
async def partner_me(user: CurrentUser):
    doc = await db.partners.find_one({"user_id": user.id}, sort=[("created_at", -1)])
    return Partner.from_mongo(doc).model_dump() if doc else None


@router.get("/admin/partners")
async def admin_partners(user: CurrentUser, status: Optional[str] = None):
    require_owner(user)
    q = {"status": status} if status else {}
    docs = await db.partners.find(q).sort("created_at", -1).to_list(500)
    return [Partner.from_mongo(d).model_dump() for d in docs]


class DecisionIn(BaseModel):
    approve: bool
    contract: Optional[Contract] = None
    notes: str = ""


@router.post("/admin/partners/{pid}/decide")
async def admin_decide(pid: str, body: DecisionIn, user: CurrentUser):
    require_owner(user)
    doc = await db.partners.find_one({"_id": oid(pid)})
    if not doc:
        raise HTTPException(404, "الطلب غير موجود")
    p = Partner.from_mongo(doc)
    if p.status != "pending":
        raise HTTPException(400, "تمت معالجة الطلب مسبقاً")
    if body.approve:
        if not body.contract:
            raise HTTPException(400, "أدخل شروط العقد")
        await db.partners.update_one({"_id": doc["_id"]}, {"$set": {"status": "approved", "contract": body.contract.model_dump(),
                                                                      "decision_notes": body.notes, "decided_at": now_iso()}})
        await db.users.update_one({"_id": ObjectId(p.user_id), "role": "user"}, {"$set": {"role": "partner"}})
        await notify(p.user_id, "partner_approved", "تم قبول شراكتك",
                     f"مرحباً بـ«{p.company_name}» شريكاً في لعبتنا. العمولة {body.contract.commission_percent:g}% والخصم {body.contract.discount_percent:g}%. افتح لوحة الشريك لإضافة منتجاتك.", None)
    else:
        await db.partners.update_one({"_id": doc["_id"]}, {"$set": {"status": "rejected", "decision_notes": body.notes, "decided_at": now_iso()}})
        await notify(p.user_id, "partner_rejected", "تم رفض طلب الشراكة",
                     f"نعتذر، لم يتم قبول طلب «{p.company_name}» حالياً." + (f" {body.notes}" if body.notes else ""), None)
    return {"ok": True}


# ---------- Uploads ----------
MIME = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "heic": "image/heic"}


@router.post("/upload")
async def upload(user: CurrentUser, file: UploadFile = File(...)):
    if user.role not in ("owner", "partner"):
        raise HTTPException(403, "غير مسموح")
    ext = (file.filename or "img.jpg").rsplit(".", 1)[-1].lower()
    ctype = file.content_type if (file.content_type or "").startswith("image/") else MIME.get(ext)
    if not ctype:
        raise HTTPException(400, "الملف يجب أن يكون صورة")
    data = await file.read()
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "حجم الصورة أكبر من 8MB")
    path = f"{APP_NAME}/products/{user.id}/{uuid.uuid4()}.{ext if ext in MIME else 'jpg'}"
    result = await asyncio.to_thread(put_object, path, data, ctype)
    await db.files.insert_one({"storage_path": result["path"], "content_type": ctype, "size": result.get("size", len(data)),
                               "owner_id": user.id, "is_deleted": False, "created_at": now_iso()})
    return {"path": result["path"]}


@router.get("/files/{path:path}")
async def get_file(path: str):
    rec = await db.files.find_one({"storage_path": path, "is_deleted": False})
    if not rec:
        raise HTTPException(404, "غير موجود")
    data, ctype = await asyncio.to_thread(get_object, path)
    return Response(content=data, media_type=rec.get("content_type", ctype), headers={"Cache-Control": "public, max-age=86400"})


# ---------- Products ----------
@router.get("/products")
async def list_products(source: Optional[str] = None, category: Optional[str] = None):
    q: dict[str, Any] = {"active": True}
    if source in ("brand", "partner"):
        q["source"] = source
    if category:
        q["category"] = category
    docs = await db.products.find(q).sort("created_at", -1).to_list(500)
    return [product_out(Product.from_mongo(d)) for d in docs]


@router.get("/products/{pid}")
async def get_product(pid: str, request: Request):
    doc = await db.products.find_one({"_id": oid(pid)})
    if not doc:
        raise HTTPException(404, "المنتج غير موجود")
    p = Product.from_mongo(doc)
    if not p.active:  # hidden products only visible to the owner or the managing partner
        viewer = None
        if request.headers.get("Authorization"):
            try:
                viewer = await get_current_user(request)
            except HTTPException:
                viewer = None
        allowed = viewer and (viewer.role == "owner"
                              or (p.partner_id and await db.partners.find_one({"_id": ObjectId(p.partner_id), "user_id": viewer.id})))
        if not allowed:
            raise HTTPException(404, "المنتج غير موجود")
    return product_out(p)


async def manage_scope(user: User) -> tuple[dict, Optional[Partner]]:
    if user.role == "owner":
        return {"source": "brand"}, None
    partner = await my_partner(user)
    if not partner:
        raise HTTPException(403, "هذه الصفحة للشركاء المعتمدين")
    return {"partner_id": partner.id}, partner


@router.get("/manage/products")
async def manage_products(user: CurrentUser):
    scope, _ = await manage_scope(user)
    docs = await db.products.find(scope).sort("created_at", -1).to_list(500)
    return [product_out(Product.from_mongo(d)) for d in docs]


@router.post("/manage/products")
async def create_product(body: ProductIn, user: CurrentUser):
    _, partner = await manage_scope(user)
    if body.category not in CATEGORIES:
        raise HTTPException(400, "التصنيف غير صحيح")
    p = Product(source="partner" if partner else "brand", partner_id=partner.id if partner else None,
                partner_name=partner.company_name if partner else BRAND_NAME, created_by=user.id, **body.model_dump())
    res = await db.products.insert_one(p.to_mongo())
    p.id = str(res.inserted_id)
    return product_out(p)


@router.put("/manage/products/{pid}")
async def update_product(pid: str, body: ProductIn, user: CurrentUser):
    scope, _ = await manage_scope(user)
    if body.category not in CATEGORIES:
        raise HTTPException(400, "التصنيف غير صحيح")
    res = await db.products.find_one_and_update({"_id": oid(pid), **scope}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "المنتج غير موجود")
    return product_out(Product.from_mongo(res))


@router.delete("/manage/products/{pid}")
async def delete_product(pid: str, user: CurrentUser):
    scope, _ = await manage_scope(user)
    res = await db.products.delete_one({"_id": oid(pid), **scope})
    if not res.deleted_count:
        raise HTTPException(404, "المنتج غير موجود")
    return {"ok": True}


# ---------- Orders & payments ----------
def public_base(request: Request) -> str:
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    proto = request.headers.get("x-forwarded-proto", "https").split(",")[0]
    return f"{proto}://{host}"


def stripe_client(request: Request) -> StripeCheckout:
    return StripeCheckout(api_key=os.environ["STRIPE_API_KEY"], webhook_url=f"{public_base(request)}/api/webhook/stripe")


@router.post("/orders")
async def create_order(body: OrderIn, request: Request, user: CurrentUser):
    commissions: dict[str, float] = {}
    items: List[OrderItem] = []
    for line in body.items:
        doc = await db.products.find_one({"_id": oid(line.product_id), "active": True})
        if not doc:
            raise HTTPException(400, "أحد المنتجات لم يعد متاحاً")
        p = Product.from_mongo(doc)
        if p.sizes and line.size not in p.sizes:
            raise HTTPException(400, f"اختر المقاس لـ «{p.name}»")
        if p.stock < line.qty:
            raise HTTPException(400, f"الكمية المتوفرة من «{p.name}» هي {p.stock} فقط")
        pct = 0.0
        if p.partner_id:
            if p.partner_id not in commissions:
                pdoc = await db.partners.find_one({"_id": ObjectId(p.partner_id)})
                commissions[p.partner_id] = float(((pdoc or {}).get("contract") or {}).get("commission_percent", 0))
            pct = commissions[p.partner_id]
        unit = final_price(p)
        total = round(unit * line.qty, 2)
        items.append(OrderItem(product_id=p.id, name=p.name, image=(p.images or [""])[0], size=line.size, qty=line.qty,
                               unit_price=unit, line_total=total, partner_id=p.partner_id, partner_name=p.partner_name,
                               commission_percent=pct, commission=round(total * pct / 100, 2)))
    total = round(sum(i.line_total for i in items), 2)
    order = Order(user_id=user.id, user_name=user.name, items=items, partner_ids=sorted({i.partner_id for i in items if i.partner_id}),
                  total=total, commission_total=round(sum(i.commission for i in items), 2), shipping=body.shipping,
                  payment_method=body.payment_method, status="pending_payment" if body.payment_method == "stripe" else "pending")
    for i in items:
        i.status = order.status
    oid_ = ObjectId()
    order.id = str(oid_)
    session = None
    if body.payment_method == "stripe":  # create the session first so a Stripe failure leaves no order/stock change
        ret = body.return_url or ""
        if ret.startswith("http"):
            sep = "&" if "?" in ret else "?"
            success = f"{ret}{sep}session_id={{CHECKOUT_SESSION_ID}}&order_id={order.id}"
            cancel = f"{ret}{sep}cancelled=1&order_id={order.id}"
        else:
            base = public_base(request)
            success = f"{base}/api/payments/return?session_id={{CHECKOUT_SESSION_ID}}&order_id={order.id}&to={quote(ret, safe='')}"
            cancel = f"{base}/api/payments/return?cancelled=1&order_id={order.id}&to={quote(ret, safe='')}"
        try:
            session = await stripe_client(request).create_checkout_session(CheckoutSessionRequest(
                amount=float(total), currency="sar", success_url=success, cancel_url=cancel,
                metadata={"order_id": order.id, "user_id": user.id}))
        except Exception as exc:
            logging.getLogger(__name__).error("stripe checkout failed: %s", exc)
            raise HTTPException(400, "تعذر بدء الدفع الإلكتروني، حاول مرة أخرى أو اختر الدفع عند الاستلام")
        order.session_id = session.session_id
    if not session:
        if not await reserve_stock(items):
            raise HTTPException(400, "نفدت كمية أحد المنتجات، حدّث السلة")
        order.stock_reserved = True
    await db.orders.insert_one({"_id": oid_, **order.to_mongo()})

    if not session:
        await notify(user.id, "order_status", "تم استلام طلبك", f"طلبك #{order.id[-6:]} بقيمة {total:g} ر.س قيد المراجعة (الدفع عند الاستلام)", None)
        return {"order": order.model_dump(), "checkout_url": None}

    await db.payment_transactions.insert_one({"session_id": session.session_id, "order_id": order.id, "user_id": user.id,
                                              "amount": float(total), "currency": "sar", "status": "initiated",
                                              "payment_status": "pending", "created_at": now_iso(), "updated_at": now_iso()})
    order.session_id = session.session_id
    return {"order": order.model_dump(), "checkout_url": session.url, "session_id": session.session_id}


async def reserve_stock(items: List[OrderItem]) -> bool:
    """Atomically take stock for all lines; rolls back and returns False if any line is short."""
    done: List[OrderItem] = []
    for i in items:
        r = await db.products.update_one({"_id": ObjectId(i.product_id), "stock": {"$gte": i.qty}}, {"$inc": {"stock": -i.qty}})
        if not r.modified_count:
            await release_stock(done)
            return False
        done.append(i)
    return True


async def release_stock(items: List[OrderItem]):
    for i in items:
        await db.products.update_one({"_id": ObjectId(i.product_id)}, {"$inc": {"stock": i.qty}})


async def mark_paid(session_id: str):
    tx = await db.payment_transactions.find_one_and_update(
        {"session_id": session_id, "payment_status": {"$ne": "paid"}},
        {"$set": {"payment_status": "paid", "status": "completed", "updated_at": now_iso()}})
    if not tx:  # already processed
        return
    odoc = await db.orders.find_one({"_id": ObjectId(tx["order_id"])})
    items = [OrderItem(**i) for i in odoc["items"]]
    short = f"#{tx['order_id'][-6:]}"
    if await reserve_stock(items):  # card orders take stock only once paid (re-checked atomically here)
        for i in items:
            i.status = "pending"
        await db.orders.update_one({"_id": odoc["_id"]}, {"$set": {"payment_status": "paid", "status": "pending", "stock_reserved": True,
                                                                     "items": [i.model_dump() for i in items]}})
        await notify(tx["user_id"], "order_status", "تم الدفع بنجاح", f"تم استلام دفعة طلبك {short} وهو الآن قيد المراجعة", None)
    else:
        for i in items:
            i.status = "cancelled"
        await db.orders.update_one({"_id": odoc["_id"]}, {"$set": {"payment_status": "paid", "status": "cancelled", "refund_required": True,
                                                                     "items": [i.model_dump() for i in items]}})
        await notify(tx["user_id"], "order_status", "نعتذر، نفدت الكمية",
                     f"تم إلغاء طلبك {short} لنفاد الكمية وسيتم استرداد المبلغ كاملاً", None)
        async for o in db.users.find({"role": "owner"}):
            await notify(str(o["_id"]), "order_status", "طلب يحتاج استرداد", f"الطلب {short} مدفوع لكن الكمية نفدت — يلزم استرداد المبلغ", None)


@router.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user: CurrentUser):
    tx = await db.payment_transactions.find_one({"session_id": session_id})
    if not tx or (tx["user_id"] != user.id and user.role != "owner"):
        raise HTTPException(404, "العملية غير موجودة")
    if tx["payment_status"] != "paid":
        st = await stripe_client(request).get_checkout_status(session_id)
        if st.payment_status == "paid":
            await mark_paid(session_id)
        elif st.status == "expired":
            await db.payment_transactions.update_one({"session_id": session_id}, {"$set": {"status": "expired", "payment_status": "expired"}})
            await db.orders.update_one({"_id": ObjectId(tx["order_id"]), "status": "pending_payment"},
                                       {"$set": {"status": "cancelled", "items.$[].status": "cancelled"}})
        tx = await db.payment_transactions.find_one({"session_id": session_id})
    order = await db.orders.find_one({"_id": ObjectId(tx["order_id"])})
    return {"session_id": session_id, "status": tx["status"], "payment_status": tx["payment_status"], "order_id": tx["order_id"],
            "order_status": order["status"] if order else None}


@router.get("/payments/return", response_class=HTMLResponse)
async def payment_return(to: str = "", session_id: str = "", order_id: str = "", cancelled: str = ""):
    if not to.startswith(("exp://", "exps://", "mobile://", "leabatna://")):
        to = ""
    params = f"session_id={quote(session_id)}&order_id={quote(order_id)}" + ("&cancelled=1" if cancelled else "")
    target = f"{to}{'&' if '?' in to else '?'}{params}" if to else ""
    msg = "تم إلغاء الدفع" if cancelled else "تم إرسال الدفع، ارجع إلى تطبيق لعبتنا"
    return f"""<!doctype html><html dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>لعبتنا</title></head><body style="background:#111;color:#E8D3A6;font-family:sans-serif;text-align:center;padding-top:30vh">
<h2>{msg}</h2>{f'<a style="color:#fff" href="{target}">العودة للتطبيق</a><script>location.href={target!r}</script>' if target else ''}</body></html>"""


@router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    body = await request.body()
    try:
        ev = await stripe_client(request).handle_webhook(body, request.headers.get("Stripe-Signature"))
    except Exception:
        raise HTTPException(400, "Invalid webhook")
    if ev.payment_status == "paid" and ev.session_id:
        await mark_paid(ev.session_id)
    return {"status": "ok"}


@router.get("/orders/mine")
async def my_orders(user: CurrentUser):
    docs = await db.orders.find({"user_id": user.id}).sort("created_at", -1).to_list(200)
    return [Order.from_mongo(d).model_dump() for d in docs]


@router.post("/orders/{order_id}/cancel")
async def cancel_unpaid_order(order_id: str, user: CurrentUser):
    res = await db.orders.find_one_and_update(
        {"_id": oid(order_id), "user_id": user.id, "status": "pending_payment", "payment_status": {"$ne": "paid"}},
        {"$set": {"status": "cancelled", "items.$[].status": "cancelled"}})
    if not res:
        raise HTTPException(400, "لا يمكن إلغاء هذا الطلب")
    return {"ok": True}


@router.get("/manage/orders")
async def manage_orders(user: CurrentUser):
    if user.role == "owner":
        q: dict[str, Any] = {}
    else:
        partner = await my_partner(user)
        if not partner:
            raise HTTPException(403, "هذه الصفحة للشركاء المعتمدين")
        q = {"partner_ids": partner.id}
    docs = await db.orders.find(q).sort("created_at", -1).to_list(500)
    out = []
    for d in docs:
        o = Order.from_mongo(d).model_dump()
        if user.role != "owner":  # partner sees only their own lines
            o["items"] = [i for i in o["items"] if i["partner_id"] == q["partner_ids"]]
            o["total"] = round(sum(i["line_total"] for i in o["items"]), 2)
            o["commission_total"] = round(sum(i["commission"] for i in o["items"]), 2)
            o["status"] = derive_status([i["status"] for i in o["items"]]) if o["status"] != "pending_payment" else o["status"]
        out.append(o)
    return out


class StatusIn(BaseModel):
    status: str


RANK = {"pending": 0, "processing": 1, "shipped": 2, "delivered": 3}


def derive_status(statuses: List[str]) -> str:
    """Overall = least-advanced live line; a mix of pending + advanced lines counts as processing."""
    live = [x for x in statuses if x != "cancelled"]
    if not live:
        return "cancelled"
    low = min(live, key=lambda x: RANK.get(x, 0))
    if low == "pending" and any(RANK.get(x, 0) > 0 for x in live):
        return "processing"
    return low


@router.patch("/manage/orders/{order_id}")
async def update_order_status(order_id: str, body: StatusIn, user: CurrentUser):
    """Owner sets the whole order; a partner only updates their own lines. Overall status is derived from lines."""
    if body.status not in ORDER_STATUSES or body.status == "pending_payment":
        raise HTTPException(400, "حالة غير صحيحة")
    doc = await db.orders.find_one({"_id": oid(order_id)})
    partner = None
    if user.role != "owner":
        partner = await my_partner(user)
        if not partner or not doc or partner.id not in doc.get("partner_ids", []):
            raise HTTPException(404, "الطلب غير موجود")
    if not doc:
        raise HTTPException(404, "الطلب غير موجود")
    order = Order.from_mongo(doc)
    if order.payment_method == "stripe" and order.payment_status != "paid" and body.status != "cancelled":
        raise HTTPException(400, "لم يتم الدفع لهذا الطلب بعد")
    targets = [i for i in order.items if partner is None or i.partner_id == partner.id]
    if body.status != "cancelled":  # cancelled lines stay cancelled; update only the live ones
        targets = [i for i in targets if i.status != "cancelled"]
        if not targets:
            raise HTTPException(400, "لا يمكن تعديل عناصر ملغاة")
    newly_cancelled = [i for i in targets if body.status == "cancelled" and i.status != "cancelled"]
    for i in targets:
        i.status = body.status
    if order.stock_reserved and newly_cancelled:
        await release_stock(newly_cancelled)  # return stock for cancelled lines
    overall = derive_status([i.status for i in order.items])
    refund = order.refund_required or bool(newly_cancelled and order.payment_status == "paid")
    await db.orders.update_one({"_id": doc["_id"]}, {"$set": {"status": overall, "refund_required": refund, "items": [i.model_dump() for i in order.items]}})
    if newly_cancelled and order.payment_status == "paid":
        amount = round(sum(i.line_total for i in newly_cancelled), 2)
        async for o in db.users.find({"role": "owner"}):
            await notify(str(o["_id"]), "order_status", "طلب يحتاج استرداد", f"أُلغي جزء من الطلب المدفوع #{order_id[-6:]} — استرداد {amount:g} ر.س", None)
    who = f" ({partner.company_name})" if partner and len(order.partner_ids) > 1 else ""
    await notify(order.user_id, "order_status", "تحديث حالة طلبك", f"طلبك #{order_id[-6:]}{who} أصبح: {STATUS_AR[body.status]}", None)
    return {"ok": True, "status": overall}
