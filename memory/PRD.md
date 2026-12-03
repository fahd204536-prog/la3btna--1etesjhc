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
| 6 | Owner control panel (games/banners/users/activities) + improved free map (GPS, satellite, address search, paste coords/Google link, open in Google/Apple Maps, distances & sort by nearest, radius) + edit/cancel activity + unlimited participants + share image (story & square) + security (lockout, strong password, email OTP via Emergent-managed Resend) + player level per game & age range + in-app ads | Planned |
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

## Testing
Iterations 1–9 in `/app/test_reports/`. Phase 4 suites: `tests/test_phase4_social_api.py`, `tests/test_fees_setup.py`, `tests/test_fees_verify.py` (run with `-n 0`). Reset data: `python3 /app/backend/tests/cleanup_keep_seed.py`. Credentials: `/app/memory/test_credentials.md`.

## Backlog
- Venue subscriptions & negotiation (built, disabled) — later.
- Option: booking confirmed only when participants pay in-app — future.
- SMS OTP when user adds Twilio.
- Login lockout / strong password (P6).
- Refactor large modules (`store.py`, `venues.py`).

## Next tasks
Phase 5: academies, featured venue placement fee, revenue & stats dashboard, featured women's events.
