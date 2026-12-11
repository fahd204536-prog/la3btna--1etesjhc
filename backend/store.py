"""Store: partner applications/contracts, products, cart orders, Stripe + COD payments, object-storage uploads."""
import asyncio
import json
import logging
import os
import uuid
from dataclasses import dataclass
from html import escape
from datetime import datetime, timedelta, timezone
from typing import Any, List, Literal, Optional
from urllib.parse import quote

import boto3
import certifi
import httpx
import stripe
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError
from bson import ObjectId
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, EmailStr, Field, field_validator

from server import BaseDocument, CurrentUser, User, db, get_current_user, notify, now_iso, oid

router = APIRouter(prefix="/api")
log = logging.getLogger(__name__)
stripe.ca_bundle_path = certifi.where()  # use an up-to-date CA bundle (certifi is pinned in requirements.txt)

DEFAULT_CATEGORIES = [("apparel", "أطقم وملابس", "tshirt-crew"), ("shoes", "جزم وأحذية", "shoe-cleat"),
                      ("equipment", "معدات وأدوات", "dumbbell"), ("trophies", "كؤوس وميداليات ودروع", "trophy"),
                      ("designs", "تصاميم وطباعة", "palette-outline"), ("bags", "حقائب وإكسسوارات", "bag-personal-outline"),
                      ("nutrition", "مكملات وتغذية رياضية", "food-apple-outline"), ("esports", "إكسسوارات ألعاب إلكترونية", "controller-classic-outline")]
LEGACY_CATEGORY = {"kits": "apparel", "medals": "trophies", "accessories": "bags"}
BUSINESS_TYPES = ["متجر رياضي", "نادي", "ملعب", "أكاديمية", "مصنع", "مستثمر"]
VENUE_TYPES = ("ملعب", "نادي")
ORDER_STATUSES = ["pending_payment", "new", "sent", "shortage", "verified", "shipped", "delivered", "cancelled"]
STATUS_AR = {"pending_payment": "بانتظار الدفع", "new": "جديد", "sent": "أرسله الشريك إلى لعبتنا", "shortage": "نقص في الكمية",
             "verified": "تم التحقق", "shipped": "شُحن للمشتري", "delivered": "تم التسليم", "cancelled": "ملغي"}
BRAND_NAME = "براند لعبتنا"

# ---------- Object storage (any S3-compatible bucket: Cloudflare R2, AWS S3, Tigris...) ----------
# Env: S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_ENDPOINT_URL (empty for AWS S3), S3_REGION (R2: "auto").
# The bucket stays private: files are served only through GET /api/files/{path}.
APP_NAME = "leabatna"
_s3 = None


class ObjectNotFound(Exception):
    pass


def storage_bucket() -> str:
    return os.environ["S3_BUCKET"]


def init_storage(force: bool = False):
    global _s3
    if _s3 is not None and not force:
        return _s3
    storage_bucket()  # fail fast when unconfigured
    _s3 = boto3.client(
        "s3",
        endpoint_url=(os.environ.get("S3_ENDPOINT_URL") or "").strip() or None,
        aws_access_key_id=os.environ["S3_ACCESS_KEY_ID"],
        aws_secret_access_key=os.environ["S3_SECRET_ACCESS_KEY"],
        region_name=(os.environ.get("S3_REGION") or "").strip() or "auto",
        config=BotoConfig(signature_version="s3v4", retries={"max_attempts": 3, "mode": "standard"},
                          connect_timeout=10, read_timeout=60),
    )
    return _s3


def put_object(path: str, data: bytes, content_type: str) -> dict:
    init_storage().put_object(Bucket=storage_bucket(), Key=path, Body=data, ContentType=content_type)
    return {"path": path, "size": len(data)}


def get_object(path: str) -> tuple[bytes, str]:
    try:
        r = init_storage().get_object(Bucket=storage_bucket(), Key=path)
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("NoSuchKey", "404", "NotFound"):
            raise ObjectNotFound(path) from e
        raise
    with r["Body"] as body:
        return body.read(), r.get("ContentType") or "application/octet-stream"


# ---------- Models ----------
class Contract(BaseModel):
    commission_percent: float = Field(10, ge=0, le=100)
    discount_percent: float = Field(0, ge=0, le=90)
    start_date: str
    notes: str = ""
    monthly_fee: float = Field(0, ge=0, le=1000000)  # informational only, no billing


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
    logo: str = ""
    cover: str = ""
    description: str = ""
    created_at: str = Field(default_factory=now_iso)


class StorefrontIn(BaseModel):
    logo: str = Field("", max_length=300)
    cover: str = Field("", max_length=300)
    description: str = Field("", max_length=1000)


class Category(BaseDocument):
    key: str
    name: str
    icon: str = "tag-outline"
    image: str = ""
    order: int = 0
    hidden: bool = False


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    icon: str = Field("tag-outline", max_length=60)
    image: str = Field("", max_length=300)
    hidden: bool = False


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
    sports: List[str] = []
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
    sports: List[str] = Field([], max_length=10)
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
    status: str = "new"
    received_qty: Optional[int] = None
    shortage_qty: int = 0
    refund_amount: float = 0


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
    timeline: List[dict] = []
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


async def cat_names() -> dict:
    return {d["key"]: d["name"] async for d in db.categories.find({}, {"key": 1, "name": 1})}


def product_out(p: Product, names: dict) -> dict:
    d = p.model_dump()
    d["final_price"] = final_price(p)
    d["category_name"] = names.get(p.category, p.category)
    return d


def event(status: str, note: str = "") -> dict:
    return {"status": status, "label": STATUS_AR.get(status, status), "note": note, "at": now_iso()}


async def notify_owners(type_: str, title: str, body: str, ref: Optional[str] = None):
    async for o in db.users.find({"role": "owner"}):
        await notify(str(o["_id"]), type_, title, body, ref)


async def partner_user(partner_id: str) -> Optional[str]:
    doc = await db.partners.find_one({"_id": ObjectId(partner_id)}, {"user_id": 1})
    return doc["user_id"] if doc else None


async def seed_categories():
    for i, (k, name, icon) in enumerate(DEFAULT_CATEGORIES):
        await db.categories.update_one({"key": k}, {"$setOnInsert": {"key": k, "name": name, "icon": icon, "image": "", "order": i, "hidden": False}}, upsert=True)
    for old, new in LEGACY_CATEGORY.items():
        await db.products.update_many({"category": old}, {"$set": {"category": new}})


async def my_partner(user: User) -> Optional[Partner]:
    doc = await db.partners.find_one({"user_id": user.id, "status": "approved"})
    return Partner.from_mongo(doc) if doc else None


def require_owner(user: User):
    if user.role != "owner":
        raise HTTPException(403, "هذه الصفحة للمالك فقط")


# ---------- Meta ----------
@router.get("/store/meta")
async def store_meta():
    cats = await db.categories.find({"hidden": False}).sort("order", 1).to_list(100)
    return {"categories": [Category.from_mongo(c).model_dump() for c in cats], "business_types": BUSINESS_TYPES,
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


@router.put("/admin/partners/{pid}/contract")
async def admin_update_contract(pid: str, body: Contract, user: CurrentUser):
    require_owner(user)
    doc = await db.partners.find_one_and_update({"_id": oid(pid), "status": "approved"}, {"$set": {"contract": body.model_dump()}})
    if not doc:
        raise HTTPException(404, "الشريك غير موجود")
    await notify(doc["user_id"], "partner_contract", "تم تحديث شروط العقد",
                 f"العمولة {body.commission_percent:g}% • الخصم {body.discount_percent:g}%" + (f" • رسوم شهرية {body.monthly_fee:g} ر.س" if body.monthly_fee else ""), None)
    return {"ok": True}


async def commission_of(partner_id: Optional[str]) -> float:
    if not partner_id:
        return 0.0
    pdoc = await db.partners.find_one({"_id": ObjectId(partner_id)})
    return float(((pdoc or {}).get("contract") or {}).get("commission_percent", 0))


# ---------- Uploads ----------
def sniff_image(data: bytes) -> Optional[tuple[str, str]]:
    """Content type + extension from the file's real bytes (never trust the client's Content-Type/filename: blocks SVG/HTML uploads)."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    return None


@router.post("/upload")
async def upload(user: CurrentUser, file: UploadFile = File(...)):
    data = await file.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(400, "حجم الصورة أكبر من 8MB")
    kind = sniff_image(data)
    if not kind:
        raise HTTPException(400, "الملف يجب أن يكون صورة (JPG أو PNG أو WebP)")
    ctype, ext = kind
    path = f"{APP_NAME}/products/{user.id}/{uuid.uuid4()}.{ext}"
    result = await asyncio.to_thread(put_object, path, data, ctype)
    await db.files.insert_one({"storage_path": result["path"], "content_type": ctype, "size": result.get("size", len(data)),
                               "owner_id": user.id, "is_deleted": False, "created_at": now_iso()})
    return {"path": result["path"]}


@router.get("/files/{path:path}")
async def get_file(path: str):
    rec = await db.files.find_one({"storage_path": path, "is_deleted": False})
    if not rec:
        raise HTTPException(404, "غير موجود")
    try:
        data, ctype = await asyncio.to_thread(get_object, path)
    except ObjectNotFound:
        raise HTTPException(404, "غير موجود")
    safe = rec.get("content_type") if rec.get("content_type") in ("image/jpeg", "image/png", "image/webp") else "application/octet-stream"
    return Response(content=data, media_type=safe,
                    headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff",
                             "Content-Security-Policy": "default-src 'none'; sandbox"})


# ---------- Products ----------
@router.get("/products")
async def list_products(source: Optional[str] = None, category: Optional[str] = None, sport: Optional[str] = None,
                        partner: Optional[str] = None, limit: int = 500):
    q: dict[str, Any] = {"active": True}
    if source in ("brand", "partner"):
        q["source"] = source
    if category:
        q["category"] = category
    if sport:
        q["sports"] = sport
    if partner:
        q["partner_id"] = partner
    docs = await db.products.find(q).sort("created_at", -1).to_list(min(limit, 500))
    names = await cat_names()
    return [product_out(Product.from_mongo(d), names) for d in docs]


# ---------- Categories (owner-managed) ----------
@router.get("/store/categories")
async def list_categories():
    docs = await db.categories.find({"hidden": False}).sort("order", 1).to_list(100)
    return [Category.from_mongo(d).model_dump() for d in docs]


@router.get("/admin/categories")
async def admin_categories(user: CurrentUser):
    require_owner(user)
    docs = await db.categories.find().sort("order", 1).to_list(100)
    counts = {d["_id"]: d["n"] async for d in db.products.aggregate([{"$group": {"_id": "$category", "n": {"$sum": 1}}}])}
    return [{**Category.from_mongo(d).model_dump(), "products_count": counts.get(d["key"], 0)} for d in docs]


@router.post("/admin/categories")
async def create_category(body: CategoryIn, user: CurrentUser):
    require_owner(user)
    last = await db.categories.find_one(sort=[("order", -1)])
    c = Category(key=f"c{uuid.uuid4().hex[:8]}", order=(last or {}).get("order", 0) + 1, **body.model_dump())
    res = await db.categories.insert_one(c.to_mongo())
    c.id = str(res.inserted_id)
    return c.model_dump()


@router.put("/admin/categories/{cid}")
async def update_category(cid: str, body: CategoryIn, user: CurrentUser):
    require_owner(user)
    res = await db.categories.find_one_and_update({"_id": oid(cid)}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "التصنيف غير موجود")
    return Category.from_mongo(res).model_dump()


class ReorderIn(BaseModel):
    ids: List[str] = Field(min_length=1, max_length=100)


@router.post("/admin/categories/reorder")
async def reorder_categories(body: ReorderIn, user: CurrentUser):
    require_owner(user)
    for i, cid in enumerate(body.ids):
        await db.categories.update_one({"_id": oid(cid)}, {"$set": {"order": i}})
    return {"ok": True}


# ---------- Partner storefronts ----------
def storefront_out(p: Partner, count: int = 0) -> dict:
    return {"id": p.id, "company_name": p.company_name, "business_type": p.business_type, "city": p.city, "logo": p.logo,
            "cover": p.cover, "description": p.description or p.offering,
            "discount_percent": (p.contract.discount_percent if p.contract else 0), "products_count": count}


@router.get("/store/partners")
async def store_partners():
    docs = await db.partners.find({"status": "approved"}).sort("decided_at", 1).to_list(200)
    counts = {d["_id"]: d["n"] async for d in db.products.aggregate([{"$match": {"active": True}}, {"$group": {"_id": "$partner_id", "n": {"$sum": 1}}}])}
    out = [storefront_out(Partner.from_mongo(d), counts.get(str(d["_id"]), 0)) for d in docs]
    return [p for p in out if p["products_count"] or p["business_type"] not in VENUE_TYPES + ("أكاديمية",)]  # venues/academies without products live in Explore


@router.get("/store/partners/{pid}")
async def store_partner(pid: str):
    doc = await db.partners.find_one({"_id": oid(pid), "status": "approved"})
    if not doc:
        raise HTTPException(404, "الشريك غير موجود")
    n = await db.products.count_documents({"partner_id": pid, "active": True})
    return storefront_out(Partner.from_mongo(doc), n)


@router.put("/partners/me/storefront")
async def update_storefront(body: StorefrontIn, user: CurrentUser):
    partner = await my_partner(user)
    if not partner:
        raise HTTPException(403, "هذه الصفحة للشركاء المعتمدين")
    await db.partners.update_one({"_id": ObjectId(partner.id)}, {"$set": body.model_dump()})
    return {"ok": True}


@router.get("/store/home")
async def store_home():
    cats = await list_categories()
    partners = [p for p in await store_partners()]
    brand = await list_products(source="brand", limit=12)
    latest = await list_products(limit=20)
    return {"categories": cats, "partners": partners, "brand": brand, "latest": latest}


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
    return product_out(p, await cat_names())


async def manage_scope(user: User) -> tuple[dict, Optional[Partner]]:
    if user.role == "owner":
        return {"source": "brand"}, None
    partner = await my_partner(user)
    if not partner:
        raise HTTPException(403, "هذه الصفحة للشركاء المعتمدين")
    return {"partner_id": partner.id}, partner


async def check_product_refs(body: ProductIn):
    if not await db.categories.find_one({"key": body.category}):
        raise HTTPException(400, "التصنيف غير صحيح")
    body.sports = list(dict.fromkeys(body.sports))
    if body.sports and await db.games.count_documents({"key": {"$in": body.sports}}) != len(body.sports):
        raise HTTPException(400, "الرياضة غير صحيحة")


@router.get("/manage/products")
async def manage_products(user: CurrentUser):
    scope, _ = await manage_scope(user)
    docs = await db.products.find(scope).sort("created_at", -1).to_list(500)
    names = await cat_names()
    return [product_out(Product.from_mongo(d), names) for d in docs]


@router.post("/manage/products")
async def create_product(body: ProductIn, user: CurrentUser):
    _, partner = await manage_scope(user)
    await check_product_refs(body)
    p = Product(source="partner" if partner else "brand", partner_id=partner.id if partner else None,
                partner_name=partner.company_name if partner else BRAND_NAME, created_by=user.id, **body.model_dump())
    res = await db.products.insert_one(p.to_mongo())
    p.id = str(res.inserted_id)
    return product_out(p, await cat_names())


@router.put("/manage/products/{pid}")
async def update_product(pid: str, body: ProductIn, user: CurrentUser):
    scope, _ = await manage_scope(user)
    await check_product_refs(body)
    res = await db.products.find_one_and_update({"_id": oid(pid), **scope}, {"$set": body.model_dump()}, return_document=True)
    if not res:
        raise HTTPException(404, "المنتج غير موجود")
    return product_out(Product.from_mongo(res), await cat_names())


@router.delete("/manage/products/{pid}")
async def delete_product(pid: str, user: CurrentUser):
    scope, _ = await manage_scope(user)
    res = await db.products.delete_one({"_id": oid(pid), **scope})
    if not res.deleted_count:
        raise HTTPException(404, "المنتج غير موجود")
    return {"ok": True}


# ---------- Orders & payments ----------
def public_base(request: Request) -> str:
    fixed = (os.environ.get("PUBLIC_BASE_URL") or "").strip().rstrip("/")  # set in production: never trust the Host header
    if fixed:
        return fixed
    host = request.headers.get("x-forwarded-host") or request.headers.get("host")
    proto = request.headers.get("x-forwarded-proto", "https").split(",")[0]
    return f"{proto}://{host}"


@dataclass
class CheckoutSession:
    """What callers use from a created checkout: `session.session_id` and `session.url`."""
    session_id: str
    url: str


def stripe_key() -> str:
    return os.environ["STRIPE_API_KEY"]


def sar_to_halalas(amount: float) -> int:
    return int(round(float(amount) * 100))


def _create_stripe_session(amount: float, success: str, cancel: str, metadata: dict) -> CheckoutSession:
    s = stripe.checkout.Session.create(
        api_key=stripe_key(),
        mode="payment",
        line_items=[{"quantity": 1, "price_data": {"currency": "sar", "unit_amount": sar_to_halalas(amount),
                                                   "product_data": {"name": "لعبتنا — Leabatna"}}}],
        success_url=success,
        cancel_url=cancel,
        client_reference_id=metadata["ref_id"],
        metadata=metadata,
        payment_intent_data={"metadata": metadata},
    )
    return CheckoutSession(session_id=s.id, url=s.url)


def _retrieve_stripe_session(session_id: str):
    return stripe.checkout.Session.retrieve(session_id, api_key=stripe_key())


# ---------- Payment provider ----------
# PAYMENT_PROVIDER = "moyasar" (Saudi: mada, Visa, Mastercard; hosted invoice page) or "stripe".
# Default: moyasar when MOYASAR_SECRET_KEY is set, otherwise stripe. Both feed the same
# mark_paid / mark_expired → PAID_HANDLERS / EXPIRE_HANDLERS, so features don't know which one ran.
MOYASAR_API = "https://api.moyasar.com/v1"
MOYASAR_TTL_MIN = 60  # an unpaid invoice expires after this; its expiry handler then frees the booking/stock


def payment_provider() -> str:
    p = (os.environ.get("PAYMENT_PROVIDER") or "").strip().lower()
    if p in ("moyasar", "stripe"):
        return p
    return "moyasar" if os.environ.get("MOYASAR_SECRET_KEY") else "stripe"


def _moyasar_auth():
    return (os.environ["MOYASAR_SECRET_KEY"], "")  # HTTP basic auth: secret key as user, empty password


async def _moyasar_invoice(invoice_id: str) -> dict:
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.get(f"{MOYASAR_API}/invoices/{quote(invoice_id, safe='')}", auth=_moyasar_auth())
    r.raise_for_status()
    return r.json()


async def _create_moyasar_invoice(request: Request, amount: float, success: str, back: str, metadata: dict) -> CheckoutSession:
    # Our own session id goes into the return URLs (Moyasar has no id placeholder); the invoice id is kept beside it.
    session_id = "mys_" + uuid.uuid4().hex
    success, back = (u.replace("{CHECKOUT_SESSION_ID}", session_id) for u in (success, back))
    expires = datetime.now(timezone.utc) + timedelta(minutes=MOYASAR_TTL_MIN)
    body = {"amount": sar_to_halalas(amount), "currency": "SAR", "description": "لعبتنا — Leabatna",
            "success_url": success, "back_url": back,
            "callback_url": f"{public_base(request)}/api/webhook/moyasar",
            "expired_at": expires.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
            "metadata": {k: str(v) for k, v in {**metadata, "session_id": session_id}.items()}}
    async with httpx.AsyncClient(timeout=15) as c:
        r = await c.post(f"{MOYASAR_API}/invoices", json=body, auth=_moyasar_auth())
    r.raise_for_status()
    inv = r.json()
    await db.payment_refs.insert_one({"session_id": session_id, "provider": "moyasar", "provider_id": inv["id"],
                                      "expires_at": expires.isoformat(), "created_at": now_iso()})
    return CheckoutSession(session_id=session_id, url=inv["url"])


async def sync_moyasar(session_id: str) -> None:
    """Ask Moyasar for the invoice's real state (never trust a callback body) and apply it once."""
    ref = await db.payment_refs.find_one({"session_id": session_id, "provider": "moyasar"})
    if not ref:
        return
    inv = await _moyasar_invoice(ref["provider_id"])
    if (inv.get("metadata") or {}).get("session_id") not in (None, session_id):
        log.error("moyasar invoice %s does not belong to %s", ref["provider_id"], session_id)
        return
    status = inv.get("status")
    tx = await db.payment_transactions.find_one({"session_id": session_id}) or {}
    if status == "paid" and tx.get("payment_status") == "expired":
        # Paid after we already released the booking/stock: never re-apply it, flag a refund for the owner once.
        r = await db.payment_transactions.update_one({"session_id": session_id, "refund_required": {"$ne": True}},
                                                     {"$set": {"refund_required": True, "updated_at": now_iso()}})
        if r.modified_count:
            await notify_owners("admin_order", "دفعة بعد انتهاء المهلة",
                                f"دفعة {tx.get('amount', 0):g} ر.س وصلت بعد إلغاء الحجز/الطلب ({tx.get('kind')}) — يلزم استردادها من لوحة ميسّر", None)
    elif status == "paid":
        await mark_paid(session_id)
    elif status in ("expired", "canceled", "voided") or (
            status in ("initiated", "failed") and ref.get("expires_at", "9") < (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()):
        await mark_expired(session_id)


async def sweep_moyasar() -> int:
    """Settle Moyasar checkouts whose callback never came: paid ones are applied, overdue ones expire."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    n = 0
    async for tx in db.payment_transactions.find({"session_id": {"$regex": "^mys_"}, "payment_status": "pending", "created_at": {"$lt": cutoff}}).limit(200):
        try:
            await sync_moyasar(tx["session_id"])
            n += 1
        except Exception as exc:
            log.error("moyasar sweep %s: %s", tx["session_id"], exc)
    return n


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
                  payment_method=body.payment_method, status="pending_payment" if body.payment_method == "stripe" else "new")
    for i in items:
        i.status = order.status
    order.timeline = [event(order.status)]
    oid_ = ObjectId()
    order.id = str(oid_)
    session = None
    if body.payment_method == "stripe":  # create the session first so a Stripe failure leaves no order/stock change
        session = await start_checkout(request, total, body.return_url, "order", order.id, user.id)
        order.session_id = session.session_id
    if not session:
        if not await reserve_stock(items):
            raise HTTPException(400, "نفدت كمية أحد المنتجات، حدّث السلة")
        order.stock_reserved = True
    await db.orders.insert_one({"_id": oid_, **order.to_mongo()})

    if not session:
        await notify(user.id, "order_status", "تم استلام طلبك", f"طلبك #{order.id[-6:]} بقيمة {total:g} ر.س (الدفع عند الاستلام)", None)
        await announce_new_order(order)
        return {"order": order.model_dump(), "checkout_url": None}
    await record_tx(session.session_id, "order", order.id, user.id, total)
    return {"order": order.model_dump(), "checkout_url": session.url, "session_id": session.session_id}


async def start_checkout(request: Request, amount: float, return_url: Optional[str], kind: str, ref: str, user_id: str):
    ret = return_url or ""
    tail = f"kind={kind}&ref={ref}" + (f"&order_id={ref}" if kind == "order" else "")
    if ret.startswith("http"):
        sep = "&" if "?" in ret else "?"
        success = f"{ret}{sep}session_id={{CHECKOUT_SESSION_ID}}&{tail}"
        cancel = f"{ret}{sep}cancelled=1&{tail}"
    else:
        base = public_base(request)
        success = f"{base}/api/payments/return?session_id={{CHECKOUT_SESSION_ID}}&kind={kind}&ref={ref}&to={quote(ret, safe='')}"
        cancel = f"{base}/api/payments/return?cancelled=1&kind={kind}&ref={ref}&to={quote(ret, safe='')}"
    meta = {"kind": kind, "ref_id": ref, "user_id": user_id}
    try:
        if payment_provider() == "moyasar":
            return await _create_moyasar_invoice(request, amount, success, cancel, meta)
        return await asyncio.to_thread(_create_stripe_session, amount, success, cancel, meta)
    except Exception as exc:
        log.error("%s checkout failed: %s", payment_provider(), exc)
        raise HTTPException(400, "تعذر بدء الدفع الإلكتروني، حاول مرة أخرى أو اختر طريقة دفع أخرى")


async def record_tx(session_id: str, kind: str, ref: str, user_id: str, amount: float):
    await db.payment_transactions.insert_one({"session_id": session_id, "kind": kind, "ref_id": ref, "user_id": user_id,
                                              **({"order_id": ref} if kind == "order" else {}),
                                              "amount": float(amount), "currency": "sar", "status": "initiated",
                                              "payment_status": "pending", "created_at": now_iso(), "updated_at": now_iso()})


# kind -> handler(tx); venues registers booking/subscription handlers
PAID_HANDLERS: dict = {}
EXPIRE_HANDLERS: dict = {}


async def announce_new_order(order: Order):
    short = f"#{order.id[-6:]}"
    for pid in order.partner_ids:
        uid = await partner_user(pid)
        if uid:
            await notify(uid, "partner_order", "طلب جديد", f"طلب {short}: جهّز منتجاتك وأرسلها إلى لعبتنا للتحقق", None)
    await notify_owners("admin_order", "طلب جديد في المتجر", f"طلب {short} بقيمة {order.total:g} ر.س", None)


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
    kind = tx.get("kind", "order")
    if kind != "order":
        await PAID_HANDLERS[kind](tx)
        return
    odoc = await db.orders.find_one({"_id": ObjectId(tx["order_id"])})
    items = [OrderItem(**i) for i in odoc["items"]]
    short = f"#{tx['order_id'][-6:]}"
    if await reserve_stock(items):  # card orders take stock only once paid (re-checked atomically here)
        for i in items:
            i.status = "new"
        await db.orders.update_one({"_id": odoc["_id"]}, {"$set": {"payment_status": "paid", "status": "new", "stock_reserved": True,
                                                                     "items": [i.model_dump() for i in items]},
                                                          "$push": {"timeline": event("new", "تم الدفع")}})
        await notify(tx["user_id"], "order_status", "تم الدفع بنجاح", f"تم استلام دفعة طلبك {short}", None)
        await announce_new_order(Order.from_mongo(await db.orders.find_one({"_id": odoc["_id"]})))
    else:
        for i in items:
            i.status = "cancelled"
        await db.orders.update_one({"_id": odoc["_id"]}, {"$set": {"payment_status": "paid", "status": "cancelled", "refund_required": True,
                                                                     "items": [i.model_dump() for i in items]}})
        await notify(tx["user_id"], "order_status", "نعتذر، نفدت الكمية",
                     f"تم إلغاء طلبك {short} لنفاد الكمية وسيتم استرداد المبلغ كاملاً", None)
        await notify_owners("admin_order", "طلب يحتاج استرداد", f"الطلب {short} مدفوع لكن الكمية نفدت — يلزم استرداد المبلغ", None)


async def mark_expired(session_id: str):
    """Runs the expiry handler once per session (never after it was paid)."""
    tx = await db.payment_transactions.find_one_and_update(
        {"session_id": session_id, "payment_status": {"$nin": ["paid", "expired"]}},
        {"$set": {"status": "expired", "payment_status": "expired", "updated_at": now_iso()}})
    if not tx:  # already paid or already expired
        return
    kind = tx.get("kind", "order")
    if kind == "order":
        await db.orders.update_one({"_id": ObjectId(tx["order_id"]), "status": "pending_payment"},
                                   {"$set": {"status": "cancelled", "items.$[].status": "cancelled"}})
    else:
        await EXPIRE_HANDLERS[kind](tx)


@router.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user: CurrentUser):
    tx = await db.payment_transactions.find_one({"session_id": session_id})
    if not tx or (tx["user_id"] != user.id and user.role != "owner"):
        raise HTTPException(404, "العملية غير موجودة")
    if tx["payment_status"] not in ("paid", "expired") and session_id.startswith("mys_"):
        try:
            await sync_moyasar(session_id)
        except Exception as exc:
            log.error("moyasar invoice lookup failed: %s", exc)
            raise HTTPException(503, "تعذر التحقق من حالة الدفع حالياً، حاول بعد قليل")
        tx = await db.payment_transactions.find_one({"session_id": session_id})
    elif tx["payment_status"] not in ("paid", "expired"):
        try:
            st = await asyncio.to_thread(_retrieve_stripe_session, session_id)
        except Exception as exc:
            log.error("stripe session lookup failed: %s", exc)
            raise HTTPException(503, "تعذر التحقق من حالة الدفع حالياً، حاول بعد قليل")
        if st.payment_status == "paid":
            await mark_paid(session_id)
        elif st.status == "expired":
            await mark_expired(session_id)
        tx = await db.payment_transactions.find_one({"session_id": session_id})
    kind = tx.get("kind", "order")
    ref = tx.get("ref_id") or tx.get("order_id")
    coll = {"order": db.orders, "booking": db.bookings, "subscription": db.subscriptions, "share": db.share_payments, "dues": db.dues_payments, "featured": db.featured_purchases, "ann_feature": db.ann_feature_purchases}[kind]
    ref_doc = await coll.find_one({"_id": ObjectId(ref)})
    return {"activity_id": (ref_doc or {}).get("activity_id"), "session_id": session_id, "status": tx["status"], "payment_status": tx["payment_status"], "kind": kind, "ref_id": ref,
            "order_id": tx.get("order_id"), "order_status": ref_doc["status"] if ref_doc else None}


@router.get("/payments/return", response_class=HTMLResponse)
async def payment_return(to: str = "", session_id: str = "", order_id: str = "", cancelled: str = "", kind: str = "order", ref: str = ""):
    if not to.startswith(("exp://", "exps://", "mobile://", "leabatna://")):
        to = ""
    ref = ref or order_id
    params = f"session_id={quote(session_id)}&kind={quote(kind)}&ref={quote(ref)}&order_id={quote(order_id)}" + ("&cancelled=1" if cancelled else "")
    target = f"{to}{'&' if '?' in to else '?'}{params}" if to else ""
    msg = "تم إلغاء الدفع" if cancelled else "تم إرسال الدفع، ارجع إلى تطبيق لعبتنا"
    link = ""
    if target:
        js_target = json.dumps(target).replace("</", "<\\/")
        link = f'<a style="color:#fff" href="{escape(target, quote=True)}">العودة للتطبيق</a><script>location.href={js_target}</script>'
    return f"""<!doctype html><html dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>لعبتنا</title></head><body style="background:#111;color:#E8D3A6;font-family:sans-serif;text-align:center;padding-top:30vh">
<h2>{msg}</h2>{link}</body></html>"""


@router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    """Stripe → us. Subscribe the endpoint to checkout.session.completed / async_payment_succeeded / expired.
    The signature is checked with STRIPE_WEBHOOK_SECRET (whsec_...) from the Stripe dashboard."""
    body = await request.body()
    secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    if not secret:
        log.error("STRIPE_WEBHOOK_SECRET is not set: rejecting webhook")
        raise HTTPException(400, "Invalid webhook")
    try:
        ev = stripe.Webhook.construct_event(body, request.headers.get("Stripe-Signature", ""), secret)
    except Exception:
        raise HTTPException(400, "Invalid webhook")
    obj = ev.data.object
    if ev.type in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        if obj.payment_status == "paid":
            await mark_paid(obj.id)
    elif ev.type == "checkout.session.expired":
        await mark_expired(obj.id)
    return {"status": "ok"}


@router.post("/webhook/moyasar")
async def moyasar_callback(request: Request):
    """Moyasar → us (invoice callback_url) when an invoice is paid. The body is only a hint: we look the
    invoice up with our secret key and apply what Moyasar's API says, so a forged call changes nothing."""
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "Invalid callback")
    data = body.get("data") if isinstance(body.get("data"), dict) else body
    invoice_id = str(data.get("invoice_id") or data.get("id") or "")
    if not invoice_id or not os.environ.get("MOYASAR_SECRET_KEY"):
        raise HTTPException(400, "Invalid callback")
    ref = await db.payment_refs.find_one({"provider": "moyasar", "provider_id": invoice_id})
    if not ref:
        return {"status": "ignored"}
    try:
        await sync_moyasar(ref["session_id"])
    except Exception as exc:
        log.error("moyasar callback lookup failed: %s", exc)
        raise HTTPException(503, "Try again")  # Moyasar retries; the hourly sweep is the backstop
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
        o["items"] = [{**i, "index": n} for n, i in enumerate(o["items"])]
        if user.role != "owner":  # partner sees only their own lines
            o["items"] = [i for i in o["items"] if i["partner_id"] == q["partner_ids"]]
            o["total"] = round(sum(i["line_total"] for i in o["items"]), 2)
            o["commission_total"] = round(sum(i["commission"] for i in o["items"]), 2)
            o["status"] = derive_status([i["status"] for i in o["items"]]) if o["status"] != "pending_payment" else o["status"]
        out.append(o)
    return out


RANK = {"new": 0, "sent": 1, "shortage": 1, "verified": 2, "shipped": 3, "delivered": 4}


def derive_status(statuses: List[str]) -> str:
    """Overall = least-advanced live line; any open shortage flags the whole order."""
    live = [x for x in statuses if x != "cancelled"]
    if not live:
        return "cancelled"
    if "shortage" in live:
        return "shortage"
    return min(live, key=lambda x: RANK.get(x, 0))


async def load_order(order_id: str) -> Order:
    doc = await db.orders.find_one({"_id": oid(order_id)})
    if not doc:
        raise HTTPException(404, "الطلب غير موجود")
    o = Order.from_mongo(doc)
    if o.status == "pending_payment" or (o.payment_method == "stripe" and o.payment_status != "paid"):
        raise HTTPException(400, "لم يتم الدفع لهذا الطلب بعد")
    return o


async def save_order(o: Order, note_status: Optional[str] = None, note: str = "", extra: Optional[dict] = None) -> str:
    overall = derive_status([i.status for i in o.items])
    update: dict[str, Any] = {"$set": {"status": overall, "items": [i.model_dump() for i in o.items], "total": o.total,
                                       "commission_total": round(sum(i.commission for i in o.items if i.status != "cancelled"), 2),
                                       "refund_required": o.refund_required, **(extra or {})}}
    if note_status:
        update["$push"] = {"timeline": event(note_status, note)}
    await db.orders.update_one({"_id": ObjectId(o.id)}, update)
    return overall


@router.post("/manage/orders/{order_id}/sent")
async def partner_mark_sent(order_id: str, user: CurrentUser):
    partner = await my_partner(user)
    if not partner:
        raise HTTPException(403, "هذه الصفحة للشركاء المعتمدين")
    o = await load_order(order_id)
    targets = [i for i in o.items if i.partner_id == partner.id and i.status in ("new", "shortage")]
    if not targets:
        raise HTTPException(400, "لا توجد منتجات بانتظار الإرسال")
    for i in targets:
        i.status = "sent"
    await save_order(o, "sent", partner.company_name)
    await notify_owners("admin_order", "شحنة شريك بانتظار التحقق", f"«{partner.company_name}» أرسل منتجات الطلب #{order_id[-6:]} — استلم وتحقق من الكمية", None)
    await notify(o.user_id, "order_status", "تحديث طلبك", f"طلبك #{order_id[-6:]}: أرسل الشريك المنتجات إلى لعبتنا للتحقق", None)
    return {"ok": True}


class VerifyLine(BaseModel):
    index: int = Field(ge=0)
    received_qty: int = Field(ge=0, le=100000)


class VerifyIn(BaseModel):
    lines: List[VerifyLine] = Field(min_length=1)


@router.post("/admin/orders/{order_id}/verify")
async def admin_verify(order_id: str, body: VerifyIn, user: CurrentUser):
    """Owner enters the received quantity per line: equal → verified, less → shortage (partner notified)."""
    require_owner(user)
    o = await load_order(order_id)
    shortages = []
    for ln in body.lines:
        if ln.index >= len(o.items):
            raise HTTPException(400, "عنصر غير موجود")
        i = o.items[ln.index]
        if not (i.status in ("sent", "shortage") or (i.status == "new" and not i.partner_id)):
            raise HTTPException(400, f"«{i.name}» ليس بانتظار التحقق")
        i.received_qty = min(ln.received_qty, i.qty)
        i.shortage_qty = i.qty - i.received_qty
        i.status = "verified" if i.shortage_qty == 0 else "shortage"
        if i.shortage_qty:
            shortages.append(i)
    overall = await save_order(o, "shortage" if shortages else "verified",
                               "، ".join(f"{i.name}: استلمنا {i.received_qty} من {i.qty}" for i in shortages))
    for i in shortages:
        uid = await partner_user(i.partner_id) if i.partner_id else None
        if uid:
            await notify(uid, "partner_order", "نقص في الكمية",
                         f"طلب #{order_id[-6:]}: استلمنا {i.received_qty} من {i.qty} من «{i.name}» — ينقص {i.shortage_qty}. أرسل الباقي ثم اضغط «أرسلت إلى لعبتنا».", None)
    if not shortages:
        for pid in {i.partner_id for i in o.items if i.partner_id}:
            uid = await partner_user(pid)
            if uid:
                await notify(uid, "partner_order", "الكمية مطابقة", f"طلب #{order_id[-6:]}: تم التحقق من منتجاتك والكمية مطابقة", None)
    if overall == "verified":
        await notify(o.user_id, "order_status", "تم التحقق من طلبك", f"طلبك #{order_id[-6:]} تم فحصه والتحقق منه في لعبتنا", None)
    return {"ok": True, "status": overall}


class ProceedIn(BaseModel):
    index: int = Field(ge=0)


@router.post("/admin/orders/{order_id}/proceed")
async def admin_proceed_available(order_id: str, body: ProceedIn, user: CurrentUser):
    """Owner proceeds with the available quantity of a short line; the missing part is marked for refund."""
    require_owner(user)
    o = await load_order(order_id)
    if body.index >= len(o.items) or o.items[body.index].status != "shortage":
        raise HTTPException(400, "هذا العنصر ليس فيه نقص")
    i = o.items[body.index]
    i.refund_amount = round(i.unit_price * i.shortage_qty, 2)
    i.status = "verified" if i.received_qty else "cancelled"
    i.line_total = round(i.unit_price * (i.received_qty or 0), 2)  # line now reflects what is actually sold
    i.commission = round(i.line_total * i.commission_percent / 100, 2)
    if o.payment_status == "paid":
        o.refund_required = True
    else:  # cash on delivery: the buyer simply pays less
        o.total = round(o.total - i.refund_amount, 2)
    note = f"{i.name}: متابعة بالكمية المتوفرة {i.received_qty} — {'استرداد' if o.payment_status == 'paid' else 'خصم'} {i.refund_amount:g} ر.س"
    overall = await save_order(o, "verified" if i.received_qty else "cancelled", note)
    await notify(o.user_id, "order_status", "تحديث طلبك",
                 f"طلبك #{order_id[-6:]}: توفر {i.received_qty} من {i.qty} من «{i.name}»، " +
                 (f"وسيتم استرداد {i.refund_amount:g} ر.س" if o.payment_status == "paid" else f"وتم خصم {i.refund_amount:g} ر.س من المبلغ"), None)
    if i.partner_id and (uid := await partner_user(i.partner_id)):
        await notify(uid, "partner_order", "تمت المتابعة بالكمية المتوفرة", f"طلب #{order_id[-6:]}: تم اعتماد {i.received_qty} من «{i.name}»", None)
    return {"ok": True, "status": overall}


class StatusIn(BaseModel):
    status: Literal["shipped", "delivered", "cancelled"]


@router.post("/admin/orders/{order_id}/status")
async def admin_order_status(order_id: str, body: StatusIn, user: CurrentUser):
    """Only the owner ships / delivers / cancels. Shipping requires every live line to be verified."""
    require_owner(user)
    doc = await db.orders.find_one({"_id": oid(order_id)})
    if not doc:
        raise HTTPException(404, "الطلب غير موجود")
    o = Order.from_mongo(doc)
    live = [i for i in o.items if i.status != "cancelled"]
    if body.status == "shipped":
        if o.status != "verified" or any(i.status != "verified" for i in live):
            raise HTTPException(400, "يجب التحقق من جميع المنتجات قبل الشحن")
    elif body.status == "delivered":
        if o.status != "shipped":
            raise HTTPException(400, "يجب شحن الطلب أولاً")
    else:
        if o.status in ("delivered", "cancelled"):
            raise HTTPException(400, "لا يمكن إلغاء هذا الطلب")
        if o.stock_reserved:
            await release_stock(live)
        if o.payment_status == "paid":
            o.refund_required = True
            await notify_owners("admin_order", "طلب يحتاج استرداد", f"أُلغي الطلب المدفوع #{order_id[-6:]} — يلزم استرداد المبلغ", None)
    for i in live:
        i.status = body.status
    extra = {"payment_status": "paid"} if body.status == "delivered" and o.payment_method == "cod" else None  # cash collected on delivery
    await save_order(o, body.status, extra=extra)
    await notify(o.user_id, "order_status", "تحديث حالة طلبك", f"طلبك #{order_id[-6:]} أصبح: {STATUS_AR[body.status]}", None)
    return {"ok": True, "status": body.status}
