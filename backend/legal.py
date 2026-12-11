"""Privacy policy and terms of use (Arabic / English), served as public pages for the app and the store listings.

DRAFT — must be reviewed by the owner (and ideally a lawyer familiar with the Saudi PDPL) before launch.
"""
from html import escape

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse

router = APIRouter(prefix="/api")

CONTACT = "support@le3batna.com"
UPDATED = {"ar": "آخر تحديث: ديسمبر 2026", "en": "Last updated: December 2026"}

DOCS = {
    "privacy": {
        "ar": ("سياسة الخصوصية", [
            ("من نحن", "«لعبتنا» تطبيق سعودي يجمع الناس للعب: اكتشاف الأنشطة، والانضمام لها، والدردشة، والتقييم، وحجز الملاعب والأكاديميات، والمتجر."),
            ("البيانات التي نجمعها", "• بيانات الحساب: الاسم، البريد الإلكتروني، كلمة المرور (مشفّرة)، تاريخ الميلاد، الجنس، والصورة الشخصية إن أضفتها.\n"
                                     "• بيانات الاستخدام: الأنشطة التي تنظمها أو تنضم لها، رسائل الدردشة، التقييمات والشكاوى، الحجوزات والطلبات، ومستويات اللعب.\n"
                                     "• الموقع: موقعك التقريبي أو الدقيق فقط أثناء استخدام التطبيق وبإذنك، لعرض الأنشطة والملاعب القريبة.\n"
                                     "• الكاميرا والصور: فقط عند اختيارك التقاط صورة أو رفعها."),
            ("كيف نستخدم بياناتك", "لتشغيل الحساب والتحقق من البريد، وعرض الأنشطة المناسبة لك (العمر والجنس والمستوى)، وتنظيم الأنشطة والحجوزات، وإرسال الإشعارات ورموز التحقق، وحماية المستخدمين ومعالجة الشكاوى ومنع المخالفات."),
            ("ما يراه الآخرون", "يرى المستخدمون اسمك وصورتك (حسب إعداد ظهور الصورة) وتقييمك ورسائلك داخل دردشة الأنشطة التي تشارك فيها. لا نعرض بريدك أو تاريخ ميلادك لغيرك."),
            ("مشاركة البيانات", "لا نبيع بياناتك. نستخدم مزوّدي خدمة لتشغيل التطبيق: استضافة الخادم (Render)، وقاعدة البيانات (MongoDB Atlas)، وتخزين الصور (Cloudflare R2)، وإرسال البريد (Resend). وعند حجز ملعب أو أكاديمية تصل للشريك البيانات اللازمة للحجز فقط."),
            ("الاحتفاظ والحذف", "نحتفظ ببياناتك ما دام حسابك قائماً. تستطيع حذف حسابك في أي وقت من: ملفي ← الأمان والحساب ← حذف الحساب، فتُحذف بياناتك الشخصية نهائياً، وتبقى السجلات المالية والتقييمات مجهولة الهوية لما يلزم نظاماً."),
            ("حقوقك", "لك حق الاطلاع على بياناتك وتصحيحها وحذفها وفق نظام حماية البيانات الشخصية في المملكة العربية السعودية. للطلبات تواصل معنا على البريد أدناه."),
            ("الأطفال", "التطبيق غير موجّه لمن هم دون 13 سنة."),
            ("الأمان", "كلمات المرور مشفّرة، والاتصال مشفّر (HTTPS)، والدخول من جهاز جديد يتطلب رمزاً على بريدك."),
            ("التواصل", f"لأي سؤال عن الخصوصية: {CONTACT}"),
        ]),
        "en": ("Privacy Policy", [
            ("Who we are", "Leabatna is a Saudi app that brings people together to play: discover and join activities, chat, rate, book venues and academies, and shop."),
            ("Data we collect", "• Account data: name, email, password (hashed), date of birth, gender, and a profile photo if you add one.\n"
                                "• Usage data: activities you organize or join, chat messages, ratings and complaints, bookings and orders, and skill levels.\n"
                                "• Location: approximate or precise location only while using the app and with your permission, to show nearby activities and venues.\n"
                                "• Camera and photos: only when you choose to take or upload a photo."),
            ("How we use it", "To run your account and verify your email, show suitable activities (age, gender, level), organize activities and bookings, send notifications and verification codes, and keep users safe by handling complaints and violations."),
            ("What others see", "Other users see your name, photo (per your photo visibility setting), rating, and your messages in the chats of activities you take part in. Your email and date of birth are never shown to others."),
            ("Sharing", "We do not sell your data. We use service providers to run the app: server hosting (Render), database (MongoDB Atlas), image storage (Cloudflare R2) and email delivery (Resend). When you book a venue or academy, the partner receives only what the booking needs."),
            ("Retention and deletion", "We keep your data while your account exists. You can delete your account at any time from Profile → Security & account → Delete account; your personal data is permanently removed, and financial records and ratings are kept anonymised where the law requires."),
            ("Your rights", "You may access, correct and delete your data under the Saudi Personal Data Protection Law. Contact us at the address below."),
            ("Children", "The app is not intended for children under 13."),
            ("Security", "Passwords are hashed, connections are encrypted (HTTPS), and signing in on a new device requires a code sent to your email."),
            ("Contact", f"Privacy questions: {CONTACT}"),
        ]),
    },
    "terms": {
        "ar": ("شروط الاستخدام", [
            ("القبول", "باستخدامك «لعبتنا» توافق على هذه الشروط وعلى سياسة الخصوصية."),
            ("الحساب", "يجب أن تكون بياناتك صحيحة، وأنت مسؤول عن سرية كلمة المرور وعن كل ما يتم من حسابك."),
            ("السلوك", "يُمنع: الإساءة أو التحرش أو التهديد، والمحتوى المسيء أو غير اللائق، وانتحال الشخصية، والاحتيال، والإزعاج والرسائل المتكررة. يمكنك حظر أي مستخدم أو الإبلاغ عنه من صفحة ملفه، وتراجع الإدارة البلاغات وتتخذ الإجراء المناسب."),
            ("التعهد والحضور", "عند تأكيد مشاركتك في نشاط تتعهد بالحضور. تكرار الغياب أو المخالفات قد يؤدي لإيقاف الحساب مؤقتاً أو شطبه."),
            ("رسوم الجدية", "بعض الأنشطة المرتبطة بحجز ملعب تتطلب رسوم جدية تُضاف لمستحقاتك، ويتوقف الانضمام لهذه الأنشطة عند بلوغ حد المستحقات حتى تسددها. تُعاد الرسوم إذا ألغى الملعب الحجز."),
            ("الحجوزات والدفع", "قيمة حجز الملعب تُدفع للملعب مباشرة ما لم يُذكر غير ذلك. الملاعب والأكاديميات والمتاجر شركاء مستقلون مسؤولون عن خدماتهم."),
            ("المحتوى", "تبقى ملكية ما تنشره لك، وتمنحنا إذناً لعرضه داخل التطبيق لتشغيل الخدمة. نحتفظ بحق حذف أي محتوى مخالف."),
            ("إيقاف الحساب", "يحق لنا إيقاف أو شطب أي حساب يخالف هذه الشروط. ويحق لك حذف حسابك في أي وقت."),
            ("إخلاء المسؤولية", "النشاطات الرياضية تتم على مسؤولية المشاركين. «لعبتنا» منصة لتنظيم اللقاءات ولا تتحمل مسؤولية الإصابات أو الخلافات بين المستخدمين."),
            ("النظام المطبق", "تخضع هذه الشروط لأنظمة المملكة العربية السعودية."),
            ("التواصل", f"للاستفسارات: {CONTACT}"),
        ]),
        "en": ("Terms of Use", [
            ("Acceptance", "By using Leabatna you agree to these terms and to the privacy policy."),
            ("Your account", "Your details must be accurate. You are responsible for keeping your password secret and for all activity on your account."),
            ("Conduct", "Not allowed: abuse, harassment or threats, offensive or inappropriate content, impersonation, fraud, and spam. You can block or report any user from their profile; reports are reviewed by the team and acted on."),
            ("Pledge and attendance", "When you confirm a spot in an activity you commit to attend. Repeated no-shows or violations may lead to suspension or a permanent ban."),
            ("Confirmation fees", "Some activities linked to a venue booking carry a confirmation fee added to your dues; joining such activities pauses once your dues reach the limit until you pay. Fees are refunded if the venue cancels."),
            ("Bookings and payment", "Venue booking prices are paid to the venue directly unless stated otherwise. Venues, academies and stores are independent partners responsible for their own services."),
            ("Content", "You keep ownership of what you post and grant us permission to display it in the app to run the service. We may remove content that breaks these terms."),
            ("Suspension", "We may suspend or ban accounts that break these terms. You may delete your account at any time."),
            ("Disclaimer", "Sports activities are at the participants' own risk. Leabatna organizes meetups and is not liable for injuries or disputes between users."),
            ("Governing law", "These terms are governed by the laws of the Kingdom of Saudi Arabia."),
            ("Contact", f"Questions: {CONTACT}"),
        ]),
    },
    # Public account-deletion page (Google Play requires a web link for deletion requests).
    "delete-account": {
        "ar": ("حذف حساب لعبتنا", [
            ("الحذف من داخل التطبيق", "افتح «لعبتنا» ← ملفي ← الأمان والحساب ← حذف الحساب، ثم أدخل كلمة المرور وأكّد. يتم الحذف فوراً.\n"
                                     "قبل الحذف: ألغِ حجوزات الملاعب القادمة من «حجوزاتي». حسابات الشركاء (الملاعب والمتاجر) تُغلق عبر التواصل معنا."),
            ("الطلب عبر البريد", f"إذا لم تستطع الدخول للتطبيق، أرسل من بريدك المسجّل رسالة إلى {CONTACT} بعنوان «طلب حذف حساب». "
                                 "نتحقق أن الطلب من صاحب الحساب ثم نحذفه خلال 30 يوماً، ونرد عليك بالتأكيد."),
            ("ما يُحذف", "الاسم، والبريد، وكلمة المرور، وتاريخ الميلاد، والجنس، والصورة، ومستويات اللعب، ورمز الإحالة، والإشعارات، وأجهزتك الموثوقة، ورموز الإشعارات، وقوائم الحظر، "
                         "وتُلغى الأنشطة القادمة التي تنظمها وتنسحب من الأنشطة التي انضممت لها."),
            ("ما يبقى دون اسمك", "رسائلك في دردشات الأنشطة، والتقييمات التي كتبتها، وسجلات الحجوزات تبقى باسم «مستخدم محذوف» حتى لا تتلف سجلات المستخدمين الآخرين، والسجلات المالية بالقدر الذي يلزمه النظام."),
            ("رسوم الجدية غير المسددة", "إن كان عليك مستحقات غير مسددة نحتفظ بالمبلغ مربوطاً ببريدك فقط، وتعود للحساب إذا سجّلت من جديد بنفس البريد."),
        ]),
        "en": ("Delete your Leabatna account", [
            ("In the app", "Open Leabatna → Profile → Security & account → Delete account, enter your password and confirm. Deletion is immediate.\n"
                           "Before deleting, cancel upcoming venue bookings from My bookings. Partner accounts (venues and stores) are closed by contacting us."),
            ("By email", f"If you cannot sign in, email {CONTACT} from your registered address with the subject “Account deletion request”. "
                         "We verify the request comes from the account owner, delete the account within 30 days and confirm by email."),
            ("What is deleted", "Your name, email, password, date of birth, gender, photo, skill levels, referral code, notifications, trusted devices, push tokens and block lists. "
                                "Upcoming activities you organize are cancelled and you leave activities you joined."),
            ("What stays, without your name", "Your messages in activity chats, ratings you wrote and booking records remain under “Deleted user” so other users' records stay intact, and financial records are kept as the law requires."),
            ("Unpaid confirmation fees", "If you have unpaid dues, only the amount is kept, linked to your email, and it returns if you sign up again with the same email."),
        ]),
    },
}


def render(kind: str, lang: str) -> str:
    title, sections = DOCS[kind][lang]
    rtl = lang == "ar"
    body = "".join(f"<h2>{escape(h)}</h2><p>{escape(t).replace(chr(10), '<br>')}</p>" for h, t in sections)
    other = "en" if rtl else "ar"
    return f"""<!doctype html><html lang="{lang}" dir="{'rtl' if rtl else 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>{escape(title)} — {'لعبتنا' if rtl else 'Leabatna'}</title>
<style>body{{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;max-width:720px;margin:0 auto;padding:24px 16px;line-height:1.8;
background:#22292F;color:#F2EDE6}}h1{{color:#E8B04B;font-size:26px}}h2{{color:#E8B04B;font-size:18px;margin-top:28px}}a{{color:#E8B04B}}
.muted{{color:#A0958A;font-size:13px}}</style></head><body><h1>{escape(title)}</h1><p class="muted">{UPDATED[lang]} ·
<a href="?lang={other}">{'English' if rtl else 'العربية'}</a></p>{body}</body></html>"""


@router.get("/legal/{kind}", response_class=HTMLResponse)
async def legal_page(kind: str, lang: str = "ar"):
    if kind not in DOCS:
        raise HTTPException(404, "غير موجود")
    return HTMLResponse(render(kind, "en" if lang == "en" else "ar"), headers={"Cache-Control": "public, max-age=3600"})
