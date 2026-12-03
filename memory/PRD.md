# لعبتنا (Leabatna) — PRD
Slogan: "نلقى بعض ونلعب" — Saudi platform to find people to play sports & games with, plus a partner-based sports store.

## Original problem statement (summary)
Expo (React Native) app + FastAPI + MongoDB. Users pick a game and city, find an activity, send a join request; organizer accepts/rejects; player gets notified; participant count updates. Arabic only, full RTL, Cairo font. Phase 2: premium football-club redesign (charcoal + burgundy عنابي + champagne gold, real photos, luxury backgrounds), new games (هايكنق، جري), and "متجر لعبتنا" filled only via partner contracts + owner brand products, Stripe + COD checkout.

## Personas
- Player / Organizer — activities loop.
- Shopper — browses store, orders with card or COD, tracks طلباتي.
- Partner (store/club/stadium/factory/investor) — applies, gets contract, manages own products & orders.
- Owner (owner@leabatna.com) — reviews partnerships, manages «براند لعبتنا» products, sees all orders + commission.

## Phases
| Phase | Scope | Status |
|---|---|---|
| 1 | MVP core loop (auth, explore + map, details, create, join requests, notifications, minimal profile) | ✅ Done (2026-12-03) |
| 2 | Premium redesign + هايكنق/جري + partner-based store (apply → contract → partner dashboard, brand products, cart, Stripe/COD checkout, orders) | ✅ Done (2026-12-03) — tested iteration_2 |
| 3 | Store sections (owner categories, sport tags, الشركات storefronts, براند لعبتنا) + owner-verified order flow + venue booking (حجز الملاعب) + negotiable venue subscriptions | ✅ Done (2026-12-03) — tested iteration_4/5 |
| 4 | Academies + owner revenue & stats dashboard (monthly revenue per source, charts, users, participants/activities, partners) + featured women's events | Next |
| 5 | Owner control panel (games/banners/users/activities) + improved free map (GPS, satellite layer, address search, paste coords/Google link, open in Google/Apple Maps, distances & sort by nearest, radius) + edit/cancel activity + unlimited participants + share image (story & square) + security (strong password, lockout, email OTP via Emergent-managed Resend; SMS later with Twilio) + player level per game & age range on activities + in-app ads (later) | Planned |
| 6 | Group chat per activity | Planned |
| 7 | Post-match ratings + talent discovery + English | Planned |
| 8 | Web version | Planned |

**Talent discovery (P7) definition:** clubs/academies/"game owners" submit a talent request (sport, position, age range, city, level). Only the app owner sees requests and supplies/secures matching players himself — no direct contact between requester and players.

## Architecture
- Backend `/app/backend/server.py` (auth, games, regions, activities, join requests, notifications, seed) + `/app/backend/store.py` (partners, products, uploads via Emergent Object Storage, orders, Stripe via emergentintegrations + COD, webhook `/api/webhook/stripe`). `stripe.ca_bundle_path = certifi.where()` needed for the integrations proxy.
- Users have `role`: user | partner | owner. Partner approval sets role=partner. Order items snapshot partner + commission % (from contract). Card orders reserve stock only when paid; COD at creation.
- Mobile: expo-router. Tabs: استكشف، إنشاء، المتجر، الإشعارات، حسابي. Screens: activity/[id], product/[id], cart, checkout, payment-result, orders, partner/apply, partner/dashboard, admin (owner), manage/product (owner/partner product form w/ image upload). Theme tokens in `src/theme.ts` (burgundy/gold, translucent cards over `assets/images/bg-main.jpg` / `bg-silk.jpg`). Logo: segmented ball emblem + gold wordmark.

## Implemented
- 2026-12-03 P1: full activity loop, 13 regions / 151 governorates, Leaflet OSM map (dark-filtered), notifications.
- 2026-12-03 P2: premium redesign (hero, photo game cards, photo activity cards, luxury backgrounds, new logo/icon/splash), time chips 44pt, games هايكنق & جري, partner application/approval with contract + notifications, partner dashboard, owner admin (applications, partners, brand products, all orders w/ commission), product CRUD with object-storage images, store with source/category filters + empty state, cart (persisted), checkout (Stripe hosted checkout + COD), payment status polling, طلباتي, order status updates notify buyer.

## Tweak 2026-12-03: DOB/gender + no-mixing rule
- Users: dob (ISO) + gender (male/female), validated age 6–100; /auth/me returns age; PATCH /api/auth/me; signup requires both; تعديل الملف screen; one-time prompt for incomplete accounts; organizers see age + gender on join requests.
- Games: gender_policy separate|open (default separate; هايكنق/جري open), owner-editable in إدارة المتجر › الألعاب (new activities only; seed never overwrites).
- Activities: audience men|women|open. Separate games require رجال فقط/نساء فقط; open games = مفتوح للجميع. Badges on cards/details. Explore filters by user gender (+open). Backend blocks mismatched join requests and accepts.
- Gender is locked once set (PATCH /auth/me refuses changes); accounts without gender get "أكمل ملفك للانضمام" on restricted activities. Tested iteration_3 (12/12 backend + UI).
- Seeds: 15 balanced demo activities (men + women per separate game across cities, open hiking/running); female test account player2@leabatna.com.

## Phase 3 (2026-12-03)
- Store: owner-managed `categories` (8 seeded; add/edit/hide/reorder, icon or image); products have `sports[]`; store home `/api/store/home` = categories grid, sport chips, الشركات row (`/store/partners`, storefront `/store/partner/[id]` with logo/cover/description editable by partner in لوحة الشريك › الواجهة), براند لعبتنا row, latest grid. Venue partners without products are hidden from الشركات.
- Orders (owner verification): item statuses new → sent (partner «أرسلت المنتجات إلى لعبتنا») → owner «استلام والتحقق» (received qty) → verified | shortage (partner notified with difference; partner re-sends or owner «متابعة بالكمية المتوفرة»: line/commission recalculated, paid → refund flag, COD → total reduced) → owner شُحن للمشتري (all lines verified) → تم التسليم (COD marked paid). Buyer timeline in طلباتي. Partners can no longer ship/deliver.
- Venues (`/app/backend/venues.py`): partners of type ملعب/نادي get إدارة الملعب (profile, photos, sports, location pin, amenities, weekly hours, blocked dates; courts with sport, gender (open only for open-policy games), hourly price, size label + capacity; plans; bookings; subscriptions; negotiations). Explore has الأنشطة/الملاعب switch. Hourly slots in Saudi time; booking via Stripe or الدفع في الملعب; partial unique index on slot_key prevents double booking; unpaid card holds expire after 20 min; gender enforced; venue cancel with reason notifies user; «أنشئ نشاطاً لهذا الحجز» prefills create (location, date/time, sport, audience, capacity as editable max).
- Subscriptions: direct Stripe subscribe or negotiation thread (offer/counter/accept/reject/withdraw, notifications each step) → agreed → pay → active with start/end dates (اشتراكاتي). Owner sees bookings/subscriptions/negotiations read-only (إدارة المتجر › الملاعب).
- Contracts: owner can edit commission %, discount %, informational monthly fee anytime (تعديل العقد). Venue partners default 0% commission; bookings/subscriptions record the contract's current %.
- Payments generalized: `payment_transactions.kind` order|booking|subscription with handlers.
- Seed: demo venue partner venue@leabatna.com «ملعب النخبة - تجريبي» (Riyadh/الملقا, 4 courts men/women football+padel, 2 plans, commission 0).

## Testing
- iteration_2: all store UI E2E pass (Stripe 4242 paid → مدفوع + stock drop, COD, partner apply→approve→product w/ image upload, status updates, paid-but-out-of-stock refund flag) + Phase 1 loop under new design. Fixed after: owner can progress mixed orders with a cancelled line; cancelling a paid line flags refund + notifies owner; buyer can cancel unpaid card orders (expired sessions auto-cancel); derived status = least-advanced live line; non-blocking storage I/O.
- Hardening done: auth+ownership on /payments/status, atomic stock reserve (COD at creation, card at payment confirmation with refund flag if short), stock returned on cancel, per-partner line status, inactive products hidden, sizes/email validation.
- Known minor (not fixed): partner product discount not enforced vs contract; some 36–40pt chips/segments; product images served full size.

## Backlog
- Next phase: owner "الإيرادات والإحصائيات" dashboard — monthly revenue per source (commissions, brand sales, COD/card) with charts, number of users, participants/activities, partners
- Step counter
- Sponsored featured activities
- Moyasar / Tap payments (needs user's own account)

## Next tasks
Phase 4: academies, owner revenue & stats dashboard, featured women's events.
