# لعبتنا (Leabatna) — PRD

## Original problem statement (summary)
Arabic (RTL) Expo mobile app + FastAPI + MongoDB for finding and organizing sport/game activities in Saudi Arabia (football, volleyball, padel, chess, baloot, gaming, hiking, running), with a premium burgundy/gold/charcoal club style, a partner-contract store, venue booking and community trust tools.

## Users / personas
- **Player** — finds activities, joins, books venues, chats, rates.
- **Organizer** — creates activities (optionally from a venue booking), accepts players, confirms the match.
- **Partner (store)** — approved via contract; sells products; ships to Leabatna for verification.
- **Partner (venue / ملعب / نادي)** — manages venue profile, courts, hours, bookings.
- **Owner** — approves partners, contracts, verifies orders, categories, game gender policies, complaints/bans, fees, pledge.

## Architecture
- Mobile: Expo Router (tabs: استكشف / أنشئ / المتجر / الإشعارات / حسابي), Cairo font, RTL, theme tokens in `src/theme.ts`, react-query, Leaflet/OSM map in WebView.
- Backend: FastAPI (`server.py` core/auth/activities, `store.py` store/orders/payments, `venues.py` venues/bookings (+ subscriptions behind flag), `social.py` chat/confirm/ratings/complaints/settings, `fees.py` confirmation fees & dues). MongoDB. Stripe test via emergentintegrations (hosted checkout; `payment_transactions.kind` = order | booking | subscription | share | dues). Emergent Object Storage for images.
- Auth: JWT email/password; account status checks (banned/suspended) on login and every request; pledge version acceptance.

## Phases
| Phase | Scope | Status |
|---|---|---|
| 1 | MVP: auth, activities, filters (13 regions / ~151 governorates), map, join requests, notifications, profile | ✅ Done |
| 2 | Premium redesign + partner-contract store (Stripe/COD, partner apply/approve/dashboard, brand products) + DOB/gender & no-mixing rules | ✅ Done |
| 3 | Store sections (owner categories, sport tags, partner storefronts) + owner-verified orders + venue booking | ✅ Done |
| 4 | Activity chat + play confirmation + cost-split info + profile photo privacy + ratings/comments + complaints & owner bans + pledge + booking confirmation fee (رسوم الجدية) | ✅ Done (2026-12-03) |
| 5 | Academies + featured (paid) venue placement (featured venue pays the owner 0.5 SAR per player per booking, regardless of duration) + revenue & stats dashboard (monthly revenue per source, charts, users, participants/activities, partners) + featured women's events | Next |
| 6 | Improved free map (GPS, satellite, address search, paste coords/Google link, open in Google/Apple Maps, distances & sort by nearest, radius) + edit/cancel activity + unlimited participants + share image (story & square) + security (lockout, strong password, email OTP via Emergent-managed Resend) + player level per game & age range + fee credit bundles | Planned |
| 7 | English + web version | Planned |

## Phase 4 implementation (2026-12-03)
- **Chat** per activity (organizer + accepted participants only; others see «انضم لتشارك في الدردشة»), 3 s polling, unread count, one batched unread notification per activity, organizer highlighted.
- **Play confirmation**: when full → organizer notified «اكتمل العدد — أكّد المباراة» + banner; «تأكيد اللعب» (same or edited time) → status confirmed, participants notified, «مؤكدة ✓» badge.
- **Venue rental is CASH** to the venue owner (card venue bookings removed). Activity created from a booking shows an info-only cost card: total, per-player share (organizer-editable, ≤ total), «يُدفع نقداً لصاحب الملعب».
- **Confirmation fee (رسوم الجدية)** — paid in-app to the owner: default 0.5 SAR per player (booking maker + each accepted participant of a booking-linked activity; charged once per booking/activity). Prompt «أكّد حجزك — رسوم جدية» with ادفع الآن / ادفع لاحقاً (تعهد). Fees accrue to dues (credit used first); paying charges max(dues, 2 SAR) and excess becomes credit. Debt limit default 5 SAR blocks new bookings and joins to booking-linked activities (402). Venue cancellation returns the fee; user cancellation keeps it. One open dues checkout per user. Screen «مستحقاتي»; owner «الرسوم» tab + fee/limit settings.
- **Profile photo** (camera/gallery, Object Storage) with visibility الجميع / المشاركون معي / لا أحد enforced server-side; avatars in profile, players list, join requests, chat.
- **Ratings** 1–5 + comment, once per rater/ratee/activity, after start + 1 h; profile shows average, count, played, recent comments; join requests show rating; «قيّم لاعبي المباراة» prompts.
- **Complaints** (لم يحضر / سلوك سيء / تأخر / أخرى) only between users who shared an activity or join request, max one per complainant/target/activity; owner «الشكاوى» tab grouped by distinct complainants; editable threshold (default 3) → owner alert; actions dismiss / warn / suspend N days / ban (blocks login + re-registration) / reactivate.
- **Pledge** required at signup and re-accepted on new versions; owner edits text (default now includes the fee commitment).
- **Venue subscriptions/plans/negotiation disabled** behind `SUBSCRIPTIONS_ENABLED=false` (backend 404, UI hidden); code & data kept.

## Phase 5 part 1 implementation (2026-12-03)
- **A Match reminder**: backend loop (60 s) sends the in-app notification «مباراتك بعد ساعة — لا تتأخر ⏰» with venue and time to the organizer and accepted players of a confirmed activity, 1 h before it starts. It is sent once per start time (`reminded_for`) and re-sent if the time changes. Mobile also schedules a local expo-notification (native only, asks permission in context; no remote push in Expo Go).
- **D Featured venue**: owner sets featured days and the women flag (`featured.py`). Featured venues are listed first with a gold «مميز» badge. While featured, the venue owes 0.5 SAR (`settings.featured_fee`) per player per booking, whatever the duration: the booker plus each accepted participant of the linked activity (`venue_fees`). Venue dashboard tab «المستحق لـ لعبتنا» shows the monthly amount; owner tab «المميز» → «تسجيل السداد» (paid outside the app). Fees are removed when the booking is cancelled. **Multi-hour booking**: 1–4 consecutive hours as one atomic booking, price × hours.
- **E Featured women's events**: owner flags women-only activities and venues; female users see the «فعاليات نسائية مميزة» carousel on Explore; male users never get it (server-enforced).

## Testing
Iteration 11 covered Phase 5 part 1: `tests/test_phase5_featured.py`, `test_phase5_reminder.py`, `test_phase5_smoke.py`; cleanup `tests/p5_cleanup.py`. Iterations 1–9 in `/app/test_reports/`. Phase 4 suites: `tests/test_phase4_social_api.py`, `tests/test_fees_setup.py`, `tests/test_fees_verify.py` (run with `-n 0`). Reset data: `python3 /app/backend/tests/cleanup_keep_seed.py`. Credentials: `/app/memory/test_credentials.md`.

## Backlog
- Venue subscriptions & negotiation (built, disabled) — later.
- Option: booking confirmed only when participants pay in-app — future.
- SMS OTP when user adds Twilio.
- Login lockout / strong password (P6).
- Minor items: a month marked paid hides fees added later that month; reminder wording when under 1 h; admin tab row should auto-scroll to the selected tab.
- Refactor large modules (`store.py`, `venues.py`).

## Next tasks — Phase 5 part 2 (immediate)
**B) Owner control panel**
- Games: add / edit / hide / reorder; name, icon, cover upload (Object Storage), gender_policy toggle.
- Home hero banners: image, title, subtitle, optional link, order, active toggle → carousel on Explore.
- Users: search by name/email/phone; profile view (age, gender, rating, activities, complaints, dues); warn / suspend N days / ban / reactivate.
- Activities: search & filter; edit any field; cancel with a reason (participants notified); delete.

**C) Academies**
- Partner type «أكاديمية» with «لوحة الأكاديمية»: logo, cover, sports, age range, بنين/بنات, location and pin, phone.
- Programs and announcements (اختبارات قبول / معسكر / برنامج جديد / عرض تسجيل).
- Explore switch الأنشطة / الملاعب / الأكاديميات; filters: sport, city/governorate, age, gender.
- «طلب تسجيل» → academy accepts/rejects (notifications); no in-app payment; gender rule enforced.
- Owner can feature announcements on Explore. Contract: commission 0 + monthly fee (info only).
- Demo: academy@leabatna.com «أكاديمية النجوم - تجريبي», Jeddah, football + padel, 2 announcements.

**F) Revenue & stats dashboard (real data only)**
- Month selector. Revenue by source: store commission, confirmation fees, featured fees, contract monthly fees, ads. Outstanding dues.
- Charts: users by month / gender / top cities; activities created / confirmed / completed; participants; acceptance rate; partner, venue and academy counts; top games. Premium styling.
- Manual revenue entries and corrections with a reason, labelled «يدوي».

**G) Ads (إعلانات)**
- Owner creates ads: image, title, link; placement (home banner / between activity cards / store); targeting by city, gender, game; start/end dates; price info.
- Track impressions and clicks per ad; advertiser report; ad revenue feeds dashboard F.

**After part 2**: P6 (see table) → P7 English + web → backlog.
