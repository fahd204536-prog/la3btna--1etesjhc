# نشر الباك إند (خارج Emergent)

الباك إند صورة Docker واحدة (`backend/Dockerfile`) تعمل على أي منصة. الخطوات أدناه لـ Render مع MongoDB Atlas؛ Railway في آخر الملف.
لا تضع أي مفتاح أو ملف `.env` في المستودع: كل الأسرار تُكتب في لوحة المنصة فقط.

## 1) الحسابات المطلوبة (كلها بحسابك أنت)
| الخدمة | لماذا | الخطة المقترحة للبداية |
|---|---|---|
| MongoDB Atlas | قاعدة البيانات | M0 مجاني للتجربة (منطقة Frankfurt `eu-central-1`)، ثم M10 للإنتاج |
| Render (أو Railway) | تشغيل السيرفر | Free للتجربة (`render.yaml` الحالي)، ثم Starter قبل الإطلاق (المجاني ينام بعد 15 دقيقة خمول ويوقف تذكيرات المباريات) |
| Stripe | الدفع الإلكتروني | وضع Test أولًا |
| Resend | بريد رموز التحقق | الدومين `le3batna.com` موثّق (Cloudflare DNS)، والمرسل `no-reply@le3batna.com` |
| Cloudflare R2 (أو أي S3) | صور المستخدمين | المجاني يكفي للبداية |

## 2) MongoDB Atlas
1. أنشئ Cluster، ثم Database Access → مستخدم بكلمة سر قوية (صلاحية readWrite).
2. Network Access → أضف `0.0.0.0/0` (Render لا يعطي IP ثابتًا في الخطط الصغيرة).
3. Connect → Drivers → انسخ رابط `mongodb+srv://...` ← هذا `MONGO_URL`.

## 3) Cloudflare R2
1. R2 → Create bucket (مثلًا `leabatna-uploads`) واتركه **خاصًا** (الصور تُقدَّم عبر `/api/files/...`).
2. Manage R2 API Tokens → Create token بصلاحية Object Read & Write على هذا الـ bucket فقط.
3. القيم: `S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`، `S3_REGION=auto`، `S3_BUCKET`، `S3_ACCESS_KEY_ID`، `S3_SECRET_ACCESS_KEY`.
   - لـ AWS S3: اترك `S3_ENDPOINT_URL` فارغًا وضع `S3_REGION` الفعلية (مثل `me-south-1`).

## 4) Resend
1. Domains → أضف دومينك ووثّقه بسجلات DNS.
2. API Keys → مفتاح بصلاحية Sending ← `RESEND_API_KEY`.
3. `EMAIL_FROM` عنوان على الدومين الموثّق (مثل `no-reply@yourdomain.com`)، و`EMAIL_FROM_NAME` الاسم الظاهر.

## 5) Render
1. ادفع الفرع إلى GitHub، ثم Render → New → **Blueprint** واختر المستودع (يقرأ `render.yaml`).
2. اكتب القيم السرية المطلوبة في اللوحة. `JWT_SECRET` يتولّد تلقائيًا.
3. بعد أول نشر انسخ رابط الخدمة (مثل `https://leabatna-api.onrender.com`) وضعه في `PUBLIC_BASE_URL` ثم أعد النشر.
4. تحقق: `https://<الرابط>/api/` يجب أن يرجع `{"message":"Leabatna API"}`.

## 6) Stripe
1. Developers → API keys → `sk_test_...` ← `STRIPE_API_KEY`.
2. Developers → Webhooks → Add endpoint: `https://<الرابط>/api/webhook/stripe` بالأحداث:
   `checkout.session.completed`، `checkout.session.async_payment_succeeded`، `checkout.session.expired`.
3. انسخ Signing secret (`whsec_...`) ← `STRIPE_WEBHOOK_SECRET`.

## 7) المالك
ضع `OWNER_EMAIL` و`OWNER_PASSWORD` مرة واحدة؛ يُنشأ حساب المالك عند التشغيل (ويحتاج رمز تحقق بالبريد، لذلك جهّز Resend قبلها). اترك `SEED_DEMO=false` في الإنتاج.

(لم يعد لازمًا بعد توثيق `le3batna.com`.) للتجربة فقط قبل توثيق دومين في Resend: `EMAIL_VERIFICATION_DISABLED=true` يلغي رمز البريد في التسجيل والدخول (أي أحد يقدر يسجل بإيميل غيره). احذفه قبل الإطلاق.

## 8) التطبيق
ضع رابط السيرفر في `EXPO_PUBLIC_BACKEND_URL` داخل `mobile/eas.json` (بدون `/api`)، ثم:
```
cd mobile
eas build -p android --profile preview
```

## تشغيل محلي بـ Docker (اختياري)
```
cd backend
docker build -t leabatna-api .
docker run --env-file .env -p 8001:8001 leabatna-api
```
(`.env` محلي فقط ومستثنى في `.gitignore`.)

## Railway (بديل)
New Project → Deploy from GitHub repo → Settings: Root Directory = `backend` (يكتشف الـ Dockerfile)، ثم أضف نفس المتغيرات في Variables، وGenerate Domain، وHealthcheck Path = `/api/`.

## اختبار محلي بدون سيرفر
```
cd backend
pip install -r requirements-dev.txt
pytest tests/test_off_emergent.py -n 0
```
