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
| 6a | Accurate free map (satellite, GPS, address search, paste coords/links, directions, distance/nearest/radius) + share image (story/square) + paid weekly academy announcement featuring | ✅ Done (2026-12-03) |
| 6b | Security (strong password, lockout, email OTP via Emergent-managed email, trusted devices, forgot/change password, change email) + unlimited participants + organizer edit/cancel | ✅ Done (2026-12-03) |
| 6c | Player level per game & age range + ads (إعلانات) + «شارك واربح» referrals | ✅ Done (2026-12-03) |
| 6d | Fee credit bundles + «لعبتنا برو» organizer subscription | Next |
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
Iteration 18 covered Phase 6c. Iteration 16 covered Phase 6b (`tests/test_phase6b.py`, run with `INPROC=1` to stub email under rate limits). Iteration 12 covered Phase 5 part 2 (`tests/test_phase5_part2.py`). Iteration 11 covered Phase 5 part 1: `tests/test_phase5_featured.py`, `test_phase5_reminder.py`, `test_phase5_smoke.py`; cleanup `tests/p5_cleanup.py`. Iterations 1–9 in `/app/test_reports/`. Phase 4 suites: `tests/test_phase4_social_api.py`, `tests/test_fees_setup.py`, `tests/test_fees_verify.py` (run with `-n 0`). Reset data: `python3 /app/backend/tests/cleanup_keep_seed.py`. Credentials: `/app/memory/test_credentials.md`.

## Backlog
- Venue subscriptions & negotiation (built, disabled) — later.
- Option: booking confirmed only when participants pay in-app — future.
- SMS OTP when user adds Twilio.
- Login lockout / strong password (P6).
- Refactor large modules (`store.py`, `venues.py`).

## Phase 5 part 2 implementation (2026-12-03)
- **B Owner control panel** (`admin_control.py`, `AdminControl.tsx`). Admin tabs: الإحصائيات / المستخدمون / الفعاليات / البنرات / الألعاب and the existing tabs; the tab row auto-scrolls to the selected tab.
  - Games: add, edit, hide, reorder, cover upload, gender_policy. Seeding no longer overwrites owner edits.
  - Home banners carousel on Explore (falls back to the default welcome hero).
  - Users: search by name, email or partner phone; detail view (age, gender, rating, organized/joined, complaints, dues); warn / suspend N days / ban / reactivate.
  - Activities: search and filter, edit (checks the gender policy and that capacity ≥ participants), cancel with a reason (status `cancelled`, participants notified, hidden from Explore, joining blocked), delete.
- **F Revenue & stats** (`stats.py`, `StatsPanel.tsx`), real data only, with a month selector.
  - Revenue by source: store commission, confirmation fees net of refunds, featured per-player fees, featured packages, contract monthly fees (informational) and other.
  - Collected and outstanding dues.
  - Charts: users per month, gender donut, top cities, activities created/confirmed/completed/cancelled, participants, acceptance rate, partners/venues/academies counts, top games.
  - Manual entries and corrections (negative amounts) with a reason, shown as «يدوي».
- **Featured packages (باقات التمييز)**: the venue buys 7 / 30 / 90 days (default 50 / 150 / 350 SAR, owner-editable) via Stripe from the «المستحق لـ لعبتنا» tab. On payment the featured period starts now or extends the current end date, and the purchase counts as owner revenue. The 0.5 SAR per-player fee still applies.
- **C Academies** (`academies.py`, `app/academy/*`):
  - Partner type «أكاديمية» with «لوحة الأكاديمية»: profile, programs, announcements, registrations accept/reject with notifications.
  - Explore has a third tab «الأكاديميات» with sport, region/city, بنين/بنات and age filters.
  - «طلب تسجيل» has no payment; the gender rule and the age range are enforced.
  - Owner-featured announcements show on Explore for the matching gender.
  - Demo academy: academy@leabatna.com.
- **Fixes**:
  - Marking a month paid stores the paid amount, so fees added later stay owed.
  - The reminder reads «مباراتك قريباً» when the match is less than 55 minutes away.

## Phase 6a implementation (2026-12-03)
- **Map** (`MapTools.tsx`, `geo.ts`, backend `geo.py`), free services only:
  - Toggle between خريطة (dark OSM) and قمر صناعي (Esri World Imagery, attribution shown).
  - «موقعي»: high-accuracy GPS with a blue dot; «الإعدادات» shortcut when the permission is blocked.
  - Address search through the backend Nominatim proxy (sa / ar, User-Agent, 24 h cache, ≤1 req/s).
  - Pickers (create activity, venue, academy) also accept pasted coordinates or a Google Maps link, including short links resolved on the server.
  - «الاتجاهات» (Google / Apple Maps) on activity, venue and academy pages.
  - «X كم منك» on cards, «الأقرب» sort, and radius chips 5/10/25/50/all. The origin is GPS, or the selected city/region center when location is denied.
- **Share** (`ShareCard.tsx`): «مشاركة» on activity and venue pages.
  - Premium image in ستوري 1080×1920 or مربع 1080×1080: logo, game photo, title, time, place, gender badge, «باقي N لاعبين», «نلقى بعض ونلعب».
  - Uses react-native-view-shot with the native share sheet; «مشاركة الرابط» shares the title and an app link; web downloads the image.
- **Academy announcement featuring**:
  - The academy buys 1–4 weeks from لوحة الأكاديمية (Stripe); the period starts now or extends the current one.
  - Price per week is owner-editable (default 30 SAR) in admin «المميز».
  - Featured announcements show on Explore with a gold «مميز» tag, for the matching gender and the user's selected city/region, or within 100 km of their GPS location.
  - Purchases count as revenue source «تمييز إعلانات الأكاديميات».

## Phase 6b implementation (2026-12-03)
- **Security** (`security.py`):
  - Strong password (≥8, letters + digits) with a live Arabic checklist on signup, reset and change; existing accounts keep working.
  - Lockout: 5 wrong passwords per email → 15-minute lock with an Arabic message showing the minutes left; the owner can unlock.
  - Email OTP through Emergent-managed email (sender name «لعبتنا», premium RTL template with a text logo). Codes are 6 digits, valid 10 minutes, 5 tries, resend after 60 s.
  - The code is required to verify the email at signup and at every login, unless the device is remembered (30-day device token) or the account is `otp_exempt`. Seed accounts are exempt; the owner toggles this per user.
  - «نسيت كلمة المرور» by email code; «تغيير كلمة المرور» (signs out remembered devices).
  - «تغيير البريد»: code sent to the new address and a notice to the old one; the owner automatically loses otp_exempt.
  - Email failures and rate limits return a clear Arabic error, never a silent bypass.
- **Unlimited participants**:
  - `games.allow_unlimited` (hiking/running by default, owner toggle); the «عدد مفتوح بلا حد» switch when creating or editing.
  - Cards show «مفتوح العدد»; the activity is never full and the organizer can confirm at any time.
- **Organizer edit/cancel** (`organizer.py`, create screen in edit mode). Allowed before the start time only:
  - Edit: count can't go below the accepted participants, audience only while nobody is accepted.
  - Change notifications go to accepted and pending users, and a system message is added to the chat. Reminders re-arm automatically.
  - Cancel needs a reason: everyone is notified, and venue-linked participants get their confirmation fees back; the venue booking stays and the organizer sees a note.

## Phase 6c implementation (2026-12-03)
- **Levels & age range** (soft rules):
  - «مستوياتي» per game (مبتدئ / هاوٍ / متوسط / متقدم / محترف), shown on the profile and on join requests.
  - Activities can set a minimum level and an age range. Cards and details show badges such as «متقدم+ • 20–35».
  - Explore chips «مناسب لمستواي» and «مناسب لعمري».
  - On a mismatch the player gets a soft warning and the organizer sees warning badges on the request. Nothing is auto-blocked; the gender rule is still a hard block.
- **Ads** (`p6c.py`, `AdsManager.tsx`, `Ads.tsx`), in admin «الإعلانات»:
  - Each ad has advertiser and phone, image, title, text, and an action (link / call / WhatsApp).
  - Placement: home banner, every 5th activity card, store, or academies.
  - Targeting by region, gender and games; start/end dates; price with a paid toggle (paid outside the app). Paid amounts count as revenue source «الإعلانات».
  - Ads show a «إعلان» label and rotate when several match.
  - Tracking: impressions once per user per ad per day, plus clicks.
  - Per-ad report (impressions, unique users, clicks, CTR, chart by day) with «مشاركة التقرير».
- **«شارك واربح»**:
  - Each user has a personal code and link in «ادعُ أصدقاءك»; activity share links carry `?ref=CODE`.
  - The signup field «كود الدعوة» is auto-filled from a ref link (web URL or deep link).
  - The referrer gets confirmation-fee credit (default 0.5 SAR, owner-editable in admin settings) once the new account is verified (or exempt). One reward per account, and you can't refer yourself.
  - The referrer gets a notification; stats count referral credit as a cost, not revenue.

## Phase 7a implementation (2026-12-03): English + ad packages
- **Language:** a picker appears on first launch and in profile («اللغة / Language»). The choice is saved on the device (`leabatna_lang`) and on the user (`PUT /api/me/lang`). Switching remounts the app right away. `src/i18n.ts` provides `tr(ar,en)` and `isEn()`. `ROW`/`ALIGN` in ui.tsx are live bindings that follow the language (ar = RTL, en = LTR), and tab order and back arrows follow too. Dates use the dayjs locale for the language.
- **Translated so far:** tabs, auth, explore, profile, activity detail, share cards, the OTP/password widgets, home banner fallback, academy announcements, the advertise screen and the language picker.
- **Backend:** the `Accept-Language` header localizes game names (`name_en`). Notification titles use the recipient's `lang` (`p7.localized_title`). OTP emails have an English template. `pledge_text_en` can be edited by the owner and is shown to English users.
- **Ad packages:** `/api/ad-packages` (public) and `/api/admin/ad-packages` CRUD. Fields: placements, days, scope (KSA/region/governorate), price, and expected views. Expected views are estimated automatically from the last 30 days of impressions (avg/day × days); a manual override is flagged «يدوي». 3 packages are seeded with placeholder prices.
- **Ad requests:** the public «أعلن معنا» screen (`/advertise`, linked from profile, explore footer and auth) calls `POST /api/ad-requests` and notifies the owner. The owner sees «طلبات الإعلان» and can use «إنشاء إعلان من الطلب» to prefill an ad. Payment happens outside the app. The ad report shows the package plus expected vs actual views.
- **Still to do in English (P7a follow-up):** remaining screens (create activity, venues, store, academies, admin panels, chat, notifications list, security, invite, levels labels), English names for the 13 regions and 151 governorates, store categories, English for backend error messages and notification bodies, forward chevrons on secondary screens.

- **7a fixes (iteration 20):**
  - English is now LTR everywhere. The cause was that `I18nManager.isRTL` is undefined on web and ui.tsx loads lazily. Screens now read direction through `L.ROW`/`L.ALIGN`/`L.WDIR`, and the language through `getLang()`.
  - Eye icon, picker logo, "No data yet", and SAR are fixed.
  - Games are cached per language, and the cache is cleared when the language changes.
  - A request is marked converted only after its ad is saved.
  - Ad requests are rate-limited (5 per IP per hour, counting only valid submissions), take a storage-path image of at most 300 characters, can be deleted, and unknown IDs return 404.

## Phase 7b (2026-12-03): complete English translation (reduced scope; iteration 21)
- **Generated dictionary:** `/app/scripts/i18n_build.py` runs extract → translate → emit and writes `mobile/src/i18n_en.json` and `backend/i18n_en.json`. They hold about 1.6k exact strings plus templates with {0} placeholders, including 13 regions, 151 governorates, districts and games.
- **Mobile:** `trAuto()` runs inside `Txt` and on `Input` placeholders/raw TextInput placeholders. Interpolated values (names) are swapped only on an exact dictionary hit. `useLang()` re-renders the tree, and `makeStyles` depends on the language. Switching keeps the current screen.
- **Left-to-right:** fixed forward chevrons, absolute back buttons and the month arrows in Stats.
- **Backend:** `i18n.en()` translates notifications (title and body, per the recipient's lang) and HTTPException details (`Accept-Language: en`). The email-change notice has an English template.
- **Ad-request rate limit:** now stored in Mongo (`ad_request_hits`, TTL 1h), so it survives restarts.
- **Known gaps:** a few composed strings may still show Arabic; rerun the build script after adding strings. Demo seed content and user text stay as written.

## NOT built (specs kept for the next developer)
- **Talent discovery «اكتشاف المواهب» (NOT built; a partial attempt was reverted).** Clubs request talent; ONLY the owner sees players and secures them; requesters and players never contact each other directly.
  - *Requester:*
    - «اطلب موهبة» entry from profile, the partner/academy/venue dashboards and a «أعلن معنا»-style link. Logged-in users only.
    - Form fields:
      - organization name and type (نادي/أكاديمية/ملعب/فريق/وكيل/أخرى, prefilled for partners)
      - contact person and phone
      - sport (game) and position/role (text)
      - gender per the game's gender_policy (بنين/بنات, or open for open games)
      - age range from–to and region/governorate
      - minimum level and number of players needed
      - details and an optional deadline
    - «طلباتي للمواهب» shows only the status and the owner's update notes, never player identities or contacts.
  - *Owner (admin tab «اكتشاف المواهب»):*
    - Request list filtered by status: جديد / قيد البحث / تم الترشيح / مكتمل / مغلق. The owner is notified of each new request.
    - Request detail has «المرشحون», auto-matched players:
      - level for that game ≥ the minimum
      - gender match and age in range
      - region/governorate from the profile city, or else the cities of activities they joined/organized
      - talent visibility on
    - Candidates are ranked by level, average rating, activities played for that game, then recency. Show age, gender, city, level, rating, played count and recent comments.
    - Owner actions:
      - shortlist/remove, and private notes per candidate
      - in-app invitation «لديك فرصة في … — هل أنت مهتم؟», which the candidate answers «مهتم» / «غير مهتم»; the owner sees the response and the candidate's email
      - update the status with a note visible to the requester (requester notified)
    - Deal record per request: free-text terms plus an optional SAR amount, counted in revenue as source «اكتشاف المواهب» (manual entry style).
  - *Player:*
    - Profile gets an optional «مدينتي» (region → governorate) and a toggle «أظهرني في اكتشاف المواهب» (default ON, with explanation). Hidden players never match.
    - Invitations appear in notifications with the two response buttons.
  - *Seed:* none.
- **Ad slots «احجز إعلانك»:**
  - Owner capacity per placement (defaults home 3, feed 5, store 3, academies 3), per region or KSA-wide.
  - «أقرب موعد متاح» shown per package, with a calendar of available days.
  - A request holds its slot for 48h; approval keeps it, and rejection or expiry releases it. «إنشاء إعلان من الطلب» uses the held dates.
  - Untested backend draft only, in `p7.py`: `/api/admin/ad-capacity`, `/api/ad-packages/{id}/availability`, `start_date` on ad requests, status `approved`. No UI.
- **Credit bundles «باقات الرصيد»:**
  - Owner CRUD for bundles (10 = 4 SAR, 25 = 9 SAR, 50 = 16 SAR) and «اشترِ رصيداً» in «مستحقاتي» via Stripe.
  - Credit = confirmations × current fee; it settles dues first, and the revenue source is «باقات الرصيد».
  - Untested backend draft only, in `fees.py` (`/api/credit-bundles`, `/api/admin/credit-bundles`, `/api/me/credit/buy`, handler `credit_bundle`), plus the source in `stats.py`. No UI.

## Next tasks
- P7c web version (specialist). Backlog: ad slots + credit bundles (finish from the drafts), لعبتنا برو, venue subscriptions (flag off), SMS OTP, talent discovery, remote push.
