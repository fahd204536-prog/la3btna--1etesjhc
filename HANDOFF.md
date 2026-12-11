# لعبتنا (Leabatna) — Developer Handoff

A Saudi sports & games community app. Players discover, create and join activities (football, padel, volleyball, chess, baloot, gaming, hiking, running…), book venues (cash at the venue), shop a partner store, follow academies, chat, and rate each other. The owner runs everything from an in-app admin panel.
- **Languages:** Arabic (default, RTL) and English (LTR).
- **Docs:** product history and specs are in `/app/memory/PRD.md`; demo accounts are in `/app/memory/test_credentials.md`.

## Stack / versions
- **Mobile:**
  - Expo SDK 58 (`expo` 58.0.17), `expo-router` 58.0.25 (file-based routes), React 19.3, React Native 0.88, TypeScript.
  - Main libraries: @tanstack/react-query, dayjs, react-native-keyboard-controller, expo-image, expo-location, expo-notifications (local reminders only), react-native-view-shot + expo-sharing (share cards), and a Leaflet map in a webview (OSM + Esri satellite).
  - Package manager: yarn. Install packages with `yarn expo install <pkg>`.
- **Backend:** Python 3.11, FastAPI 0.110, Motor 3.7 (MongoDB), Pydantic v2, JWT auth. All routes are under `/api`, and the server listens on `0.0.0.0:8001`.
- **Database:** MongoDB. Indexes are declared per module in `INDEXES` and created at startup.

## Folder map
### Backend (`/app/backend`)
| File | Purpose |
|---|---|
| `server.py` | App, models (`BaseDocument`/`PyObjectId`), auth, games/activities/join requests, notifications (`notify()`), settings, regions, seeding, localized error handler, router wiring |
| `security.py` | Password rules, lockout, email OTP (signup/login/reset/email change), trusted devices, email sending + templates (ar/en) |
| `organizer.py` | Organizer edit/cancel activity (notifications, refunds, reminders) |
| `store.py` | Store, partners, products, cart/orders, Stripe checkout + webhook (`PAID_HANDLERS`/`EXPIRE_HANDLERS`), file upload (Object Storage) |
| `venues.py` | Venues, courts, cash bookings, venue dashboard, subscriptions/negotiation (behind the flag) |
| `fees.py` | Confirmation fee (رسوم الجدية), dues/credit/debt limit, dues payment; plus an untested draft of credit bundles |
| `featured.py` | Featured venues, per-player featured fee, match reminders loop |
| `academies.py` | Academies, programs, announcements, registrations, featured announcements |
| `social.py` | Chat, ratings, complaints/bans, pledge, admin settings |
| `admin_control.py` | Owner control of games, banners, users and activities |
| `stats.py` | Owner revenue/statistics dashboard (revenue `SOURCES`) |
| `geo.py` | Nominatim proxy (KSA-restricted, cached, rate-limited) |
| `p6c.py` | Player levels and age ranges, owner-managed ads (targeting, impressions/clicks, reports), referrals |
| `p7.py` | User language, ad packages, «أعلن معنا» ad requests (rate limit in Mongo); plus an untested draft of ad slots |
| `i18n.py` + `i18n_en.json` | Server-side Arabic→English (`en()`), used for errors and notifications |
| `seed_data.py` | Games, 13 regions / 151 governorates / districts, demo users and activities |
| `tests/` | Pytest suites per phase (`test_phase*.py`), seed/cleanup scripts |

### Mobile (`/app/mobile`)
- `app/`: routes.
  - `(tabs)/`: explore `index`, `create`, `store`, `notifications`, `profile`.
  - Feature screens: `activity/[id]`, `chat/[id]`, `venue/…`, `store/…`, `product/[id]`, `cart`, `checkout`, `orders`, `partner/…`, `academy/…`, `admin/`, `security`, `invite`, `levels`, `advertise`, `rate/[id]`, `report`, `auth`.
  - `_layout.tsx`: fonts, icon prewarm (keep it), language gate, providers, pledge gate.
- `src/ui.tsx`: design-system components (`Txt`, `Input`, `Button`, `Chip`, `ScreenHeader`…) and direction helpers `L.ROW`/`L.ALIGN`/`L.WDIR`.
- `src/theme.ts`: color tokens and `makeStyles`. All colors come from here.
- `src/i18n.ts` + `src/i18n_en.json`: language state, `tr(ar, en)`, `trAuto()`, `useLang()`.
- `src/api.ts`: typed API client; it sends `Authorization` and `Accept-Language`.
- `src/components/`: feature components (AdminPanels, AdsManager, StatsPanel, ShareCard, MapTools, LeafletMap…).
- `src/utils/storage`: the only local key-value storage to use.

## Environment variables (names only)
- **Backend (`backend/.env` locally, platform dashboard in production):**
  - Core: `MONGO_URL`, `DB_NAME`, `CORS_ORIGINS`, `JWT_SECRET`, `PUBLIC_BASE_URL`, `SEED_DEMO` (default false), `SUBSCRIPTIONS_ENABLED`, `OWNER_EMAIL`, `OWNER_PASSWORD` (optional `OWNER_NAME`), `EMAIL_VERIFICATION_DISABLED` (default false; **testing only**: `true` skips the email code on signup/login while there is no verified sending domain — must be removed before launch).
  - Payments (Stripe SDK): `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET` (`whsec_...`; webhooks are rejected without it).
  - Email (Resend): `RESEND_API_KEY`, `EMAIL_FROM` (address on a verified domain), `EMAIL_FROM_NAME`.
  - Uploads (S3-compatible, e.g. Cloudflare R2): `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT_URL` (empty for AWS S3), `S3_REGION` (`auto` for R2).
  - Removed: `EMERGENT_EMAIL_KEY`, `EMERGENT_LLM_KEY` (runtime), `INTEGRATION_PROXY_URL`, `TIGRIS_*`.
- **Mobile (`mobile/.env`):** `EXPO_PUBLIC_BACKEND_URL`, `EXPO_PUBLIC_SUBSCRIPTIONS_ENABLED`, `EXPO_PUBLIC_DIGITAL_PURCHASES_ENABLED` (default false: hides card purchases of digital items, i.e. venue featured packages and academy announcement featuring, because Apple and Google require their own billing for those). The `EXPO_PACKAGER_*`, `EXPO_TUNNEL_SUBDOMAIN`, `EXPO_USE_FAST_RESOLVER` and `METRO_CACHE_ROOT` variables are specific to the Emergent preview and can be dropped elsewhere.

## Self-hosted integrations (Emergent removed from the backend)
Deployment steps (Render/Railway + MongoDB Atlas + R2 + Resend + Stripe) are in `DEPLOY.md`; the image is `backend/Dockerfile`.
| Where | What | Now |
|---|---|---|
| `backend/store.py` (`start_checkout`, `payment_status`, `/api/webhook/stripe`) | Checkout for orders, dues, featured packages, academy features, credit bundles | Official `stripe` SDK: Checkout Sessions in SAR (amount × 100), `Webhook.construct_event` with `STRIPE_WEBHOOK_SECRET`. Handles `checkout.session.completed` / `async_payment_succeeded` → `mark_paid`, and `checkout.session.expired` → `mark_expired`. `PAID_HANDLERS`/`EXPIRE_HANDLERS` contract unchanged; each runs once per session (atomic on `payment_transactions.payment_status`) |
| `backend/security.py` (`send_email`) | OTP and email-change emails | Resend API directly (`RESEND_API_KEY`, `EMAIL_FROM`) |
| `backend/store.py` (`init_storage`/`put_object`/`get_object`) | Image uploads, served via `/api/files/{path}` | `boto3` against any S3-compatible bucket (`S3_*`); the bucket stays private. Missing objects → 404 |
| `scripts/i18n_build.py` (`EMERGENT_LLM_KEY`) | Dev-time translation only | Still Emergent-based; use your own key or edit the JSON by hand |
| `seed_data.py` (`IMG`) | Demo game/seed images hosted on Emergent's CDN | Still pointing there; re-host before Emergent removes them |
| Builds | Emergent's Publish flow | EAS Build/Submit with your own Expo account |
- Offline tests for these three: `pytest tests/test_off_emergent.py -n 0` (no server or keys needed). Dependencies: `requirements.txt` (runtime) and `requirements-dev.txt` (tests).

## Features done
- **Accounts:** auth with strong passwords, lockout, email OTP, trusted devices, password reset and email change; DOB/gender profile; pledge.
- **Activities:** discovery with filters (region/governorate/district, game, distance, my age/level); create, edit and cancel; unlimited participants for hiking/running; join requests with level/age info; match reminders.
- **Gender policy:** the no-mixing rule is enforced per game policy.
- **Venues:** listing and pages, cash bookings (multi-hour), venue dashboard, featured venues and packages.
- **Fees:** confirmation fee, dues, credit and debt limit, paid via Stripe.
- **Store:** sections, partner applications and dashboard, owner-verified orders, Stripe or cash on delivery.
- **Academies:** programs, announcements, registrations, featured announcements.
- **Community:** chat with system messages, ratings, complaints and bans.
- **Owner admin:** stats/revenue, users, activities, banners, games and policies, categories, featured items, fees, settings, ads and ad packages, ad requests, referrals.
- **Ads and referrals:** ads with targeting and reports; «أعلن معنا» requests; referrals «شارك واربح» with credit rewards.
- **Maps and sharing:** free map stack (GPS, satellite, search, directions); share cards.
- **Languages:** full Arabic/English with RTL/LTR.

## Not built
- **Ad slots «احجز إعلانك» and credit bundles «باقات الرصيد»:** backend drafts only, untested and with no UI. Specs are in PRD.md.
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
- **Other:** web version, «لعبتنا برو» organizer subscription, SMS OTP.

## Store requirements (Phase 0)
- **Account deletion**: `POST /api/me/delete {password}` (`backend/account.py`), app: Profile → Security & account → Delete account. Anonymises the user (name «مستخدم محذوف», email `deleted-<id>@deleted.invalid`, status `deleted` → old tokens get 401), cancels their upcoming organised activities (fees refunded), leaves joined ones, deletes devices/notifications/blocks/OTPs. Refused for the owner, partners (contact support), and users with upcoming venue bookings. Unpaid dues go to `deleted_dues` and are added back if the same email signs up again (owner decision: deleting must not erase debt).
- **Blocking**: `POST/DELETE /api/users/{id}/block`, `GET /api/me/blocks`. A block hides the blocked user's chat messages from the blocker and stops joining activities in either direction. Reporting already existed (`/complaints`, `report.tsx`).
- **Legal pages**: `GET /api/legal/privacy|terms?lang=ar|en` (`backend/legal.py`, DRAFT text, contact `support@le3batna.com`). Public URLs for the store listings: `https://leabatna-api.onrender.com/api/legal/privacy` and `/terms`. The app opens them in an in-app browser (profile tab, signup screen).
- **App identity**: scheme `leabatna`, Android package / iOS bundle id `com.le3batna.app` (final, never change after release), Arabic permission strings (`app.json` + `locales/ar.json`, `locales/en.json`), RECORD_AUDIO blocked. The backend still accepts `mobile://` return URLs for old test builds.
- Tests: `pytest tests/test_phase0_account.py -n 0` (offline, mongomock-motor).

## Security hardening
- **Rate limits** (`security.RATE_LIMITS`, Mongo collection `rate_hits` with a 24 h TTL): register 5/IP/hour, forgot-password 10/IP/hour and 3/email/hour (same answer whether or not the account exists), OTP resend 15/IP/hour. Client IP = last `X-Forwarded-For` hop (uvicorn runs with `--proxy-headers --forwarded-allow-ips='*'`).
- **Session invalidation**: `users.token_version` is embedded in the JWT (`tv`). Changing the password bumps it and returns a fresh token for the current device (the app stores it), so other devices are signed out. Password reset bumps it too (signs out everywhere). Tokens without `tv` count as version 0.
- **Unverified signups**: `security.maintenance_loop` (hourly) deletes `role=user` accounts still unverified after 48 h; carried-over dues go back to `deleted_dues`.
- **Chat pagination**: `GET /activities/{id}/messages` returns the newest 200 (`CHAT_PAGE`), `?before=<created_at>` for older pages ("Show older messages" in the app). Previously it returned the oldest 500, which hid new messages in busy chats.
- **CI**: `.github/workflows/ci.yml` runs the offline suites, `py_compile`, `tsc` and `expo-doctor` on every PR.

## Push notifications (Expo push service)
- Backend `push.py`: `POST /api/me/push-token {token, platform}` / `POST /api/me/push-token/remove`; collection `push_tokens` (unique token → last signed-in user). `server.notify()` saves the in-app notification **and** pushes it (fire-and-forget; `DeviceNotRegistered` tokens are deleted). Type `reminder` is not pushed: the device schedules its own local reminder (`mobile/src/reminders.ts`), which also works while the free server sleeps. Optional env `EXPO_ACCESS_TOKEN` (only if "enhanced push security" is turned on at expo.dev).
- App `src/push.ts`: registers after sign-in, unregisters on sign-out, routes taps with `src/notifRoute.ts` (same routing as the notifications list).
- **Android needs Firebase (FCM, free) before push works**: create a Firebase project → add Android app `com.le3batna.app` → download `google-services.json` → upload it to EAS as a **file** environment variable `GOOGLE_SERVICES_JSON` (preview + production; `mobile/app.config.js` sets `android.googleServicesFile` from it, and the file is git-ignored) → upload the FCM V1 service-account key with `eas credentials` (Android → Push Notifications). Then build again. Builds without it skip push registration on Android (`extra.fcm`); registration errors go to the crash list as "Push: ...". Devices without Google Play services (some Huawei/Honor) never get remote push; they keep in-app notifications and local reminders. **iOS** needs the Apple Developer account (EAS creates the APNs key).

## Customer support (`backend/support.py`)
- Users: Profile → "Help & support" (`/support`): FAQ (Arabic/English, `GET /api/support/faq`) and tickets (`POST /api/support/tickets`, thread at `/support/[id]`). Max 3 open tickets per user, 5 new tickets and 30 replies per hour.
- Owner: admin panel tab "خدمة العملاء" lists tickets (unread first); replying from the same thread screen marks the ticket answered and notifies the user (`support` notification); new tickets and replies notify every owner (`support_admin`).
- Account deletion removes the user's tickets.
## Place search (`backend/places.py`)
- The map search box (`SmartMap` in `mobile/src/components/MapTools.tsx`) suggests while typing (`GET /api/places/suggest`): our active venues (by name or district) and academies, matched regardless of أ/إ/آ/ا, ة/ه, ى/ي and diacritics, names starting with the query first, then nearest to the user.
- `GOOGLE_MAPS_API_KEY` (optional, backend): adds Google Places (New) autocomplete for any place in Saudi Arabia; coordinates come from `GET /api/places/details` on pick, with a session token so Google bills one session per search. Without the key, the free OSM search (`/api/geo/search`) runs only when the user presses search (Nominatim forbids as-you-type use).
- Picking a venue/academy on the explore map opens its page; in picker mode (create activity, venue/academy profile) it drops the pin.
## Maps (Google Maps with a free fallback)
- One component, `mobile/src/components/AppMap.tsx` (Android/iOS, react-native-maps with `PROVIDER_GOOGLE`) and `AppMap.web.tsx` (Google Maps JavaScript API, loaded on demand). Used by `SmartMap` (explore, create activity, venue/academy forms) and `PlaceMap` (activity and venue pages). Features: markers with info windows, picker pin (tap or drag), user location dot, satellite toggle, zoom controls, route polyline.
- Engines on Android/iOS, each falling back to the next with the reason sent to the crash list ("Map: ..."): Google Maps when a key was built in (12 s start timeout) → free native map `FreeNativeMap.tsx` (MapLibre, OpenFreeMap tiles `tiles.openfreemap.org/styles/dark`, Esri imagery for satellite; no WebView, no Google Play services, no key) → Leaflet in a WebView. Web: Google (with a web key) or Leaflet.
- Native map libraries mean a new build: the app version went to 1.0.1, so its runtimeVersion differs and OTA updates for 1.0.0 builds never receive this code. Leaflet is embedded in the app (`leafletAssets.ts`, regenerate with `node scripts/gen-leaflet-assets.js`), not loaded from a CDN.
- Keys (never committed; see `mobile/.env.example`):
  - `GOOGLE_MAPS_ANDROID_KEY`, `GOOGLE_MAPS_IOS_KEY`: EAS environment variables ("Sensitive") for the `preview`/`production` environments. `mobile/app.config.js` writes them to AndroidManifest (`com.google.android.geo.API_KEY`) and Info.plist (`GMSApiKey`) at build time; only on/off flags reach the JavaScript (`extra.googleMaps`). Changing them needs a new build.
  - `EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY`: web only, restricted by HTTP referrer.
  - `GOOGLE_MAPS_API_KEY` (backend, Render): Places autocomplete (`/api/places/suggest`, `/api/places/details`) and routes (`/api/places/route`, Routes API). Without it the route is a straight line with the distance as the crow flies.
- Google Cloud APIs to enable: Maps SDK for Android, Maps SDK for iOS, Maps JavaScript API (web), Places API (New) and Routes API (backend key).

## Launch safety
- **Over-the-air updates (`expo-updates`):** `runtimeVersion` follows the app version and each EAS profile has a channel (`preview`, `production`). JavaScript-only fixes ship with `eas update --channel production --message "..."` and reach users on their next launch, without store review. Changing native code, permissions or the app version needs a new store build.
- **Forced update and maintenance (`backend/appconfig.py`):** the app reads `GET /api/app/config` on start and when it returns to the foreground. Owner admin → "التشغيل والأعطال": minimum version (older apps must update from the store), latest version, store links, and a maintenance switch with Arabic/English message (everyone except the owner sees the maintenance screen). If the call fails the app runs normally.
- **Crash reports:** release builds send uncaught JS errors and render crashes to `POST /api/client-errors` (rate limited per IP, max 20 per app session, kept 14 days); the owner sees them grouped with counts, versions and platforms in the same admin tab. No third-party service needed.
- **Server errors:** unhandled exceptions return a JSON message (never the traceback) and are logged. Optional `SENTRY_DSN` sends them to Sentry.
- **API client:** 30 s timeout with a clear message (covers the server waking up), errors carry the HTTP status, and queries retry only on no-response or 5xx (not on 4xx).

## Feature flags
- `SUBSCRIPTIONS_ENABLED=false` (backend) and `EXPO_PUBLIC_SUBSCRIPTIONS_ENABLED=false` (mobile) hide venue subscriptions, plans and negotiation. The code is kept.
- `EXPO_PUBLIC_DIGITAL_PURCHASES_ENABLED=false` (both EAS profiles) hides the in-app purchase of featuring. Partners already featured still see their status; featuring is arranged outside the app until store billing (IAP / Play Billing) is added.
- Store builds: `eas build -p android --profile production` (AAB) and `eas build -p ios --profile production`. Listing texts, privacy-form answers and the pre-submission checklist are in `docs/store-listing.md`. The public account-deletion page Google Play asks for is `/api/legal/delete-account`.

## Known issues
- **Translation:** English is generated by machine.
  - Composed strings without a matching template, demo seed content and user-written text stay Arabic.
  - Some wording may need human review in `scripts/i18n_en_cache.json`.
- **Rate limit:** the ad-request limit trusts the last `X-Forwarded-For` hop, so it depends on your proxy setup.
- **Web preview:** the app is mobile-first. The web preview uses fallbacks (download instead of share, no native tabs).
- **Untested drafts:** the ad-slot and credit-bundle drafts are not wired to the UI and not covered by tests.

## Production safety
- `SEED_DEMO=false` (default) skips every demo account (owner/organizer/player/partner/venue/academy, all with public passwords), demo venue/academy and demo activities. Games, categories and ad packages are always seeded. Use `SEED_DEMO=true` in development only, and the demo tests (`test_phase*.py`, `test_security_fixes.py`) need it.
- In production set `OWNER_EMAIL` + `OWNER_PASSWORD` once: the owner is created with email OTP (not `otp_exempt`).
- Set `PUBLIC_BASE_URL` (the backend's public https URL): Stripe webhook/return URLs are built from it instead of the request `Host` header.
- Uploads accept JPG/PNG/WebP only (checked by file content), served with `nosniff`.

## Test accounts
See `/app/memory/test_credentials.md`: owner, organizer, player, player2 (female), partner, venue and academy demo accounts. All demo accounts are `otp_exempt`. Stripe test card: 4242 4242 4242 4242.

## How to run
- **Backend:** `cd backend && pip install -r requirements-dev.txt && uvicorn server:app --host 0.0.0.0 --port 8001` (or `docker build -t leabatna-api . && docker run --env-file .env -p 8001:8001 leabatna-api`). Seeds are idempotent and run on startup. Run a single worker (the reminder loop lives in the process).
- **Mobile:** `cd mobile && yarn && npx expo start`. Set `EXPO_PUBLIC_BACKEND_URL` to the backend's public URL; the app calls `${EXPO_PUBLIC_BACKEND_URL}/api/...`.
- **Tests:** `cd backend && pytest tests/test_phase7a.py` (or any `test_phase*.py`). Tests use the live backend URL and the demo accounts.
- **Cleanup:** `python3 backend/tests/cleanup_keep_seed.py` keeps the seed accounts, activities and demo venue and removes test data.

## i18n workflow
1. In code, write Arabic UI strings as usual inside `Txt` / `Input` / `Button` etc. `trAuto()` translates them at render time when the language is English. Use `tr("عربي", "English")` for strings that never pass through `Txt` (tab titles, share text, computed values).
2. After adding or changing strings, run `python3 scripts/i18n_build.py extract && python3 scripts/i18n_build.py translate && python3 scripts/i18n_build.py emit`. Translation is incremental and cached.
3. Templates use `{0}`, `{1}` for interpolations. Interpolated values (names, places) are swapped only on an exact dictionary hit, so people's names are never machine-translated.
4. **Backend:** `i18n.en(text)` is applied automatically in `notify()` (recipient's `lang`) and to HTTPException details (`Accept-Language: en`). Emails have explicit Arabic/English templates in `security.py`.
5. **Direction:**
   - Read direction via `L.ROW` / `L.ALIGN` and the language via `getLang()` / `isEn()`, not via imported `let` bindings.
   - `I18nManager.isRTL` is undefined on web, so use `!!I18nManager.isRTL`.
   - The language is saved on the device (`leabatna_lang`) and on the user (`PUT /api/me/lang`).

## Owner business decisions (keep unless the owner changes them)
- **Venue rental:** paid in cash directly at the venue. The app never collects the rental money; card venue bookings are rejected.
- **Confirmation fee (رسوم الجدية):** 0.5 SAR per confirmed booking or acceptance into a booking-linked activity.
  - It goes to the player's dues, or is taken from credit first.
  - Debt limit is 5 SAR: at or above it, new bookings and joins are blocked until the dues are paid.
  - The minimum Stripe charge is 2 SAR, and any excess becomes credit.
  - Venue cancellation refunds the fee; user cancellation keeps it.
- **Featured venues:** a per-player featured fee (default 0.5 SAR) accrues to the owner monthly, and the owner marks months paid. Venues can also buy featured packages (7/30/90 days).
- **Commissions:** venue partners default to 0% commission. The owner sets the commission %, discount % and monthly fee per partner contract. Store partners have their own commission (e.g. demo 10%).
- **No-mixing rule:** activities are men-only, women-only, or open where the game policy allows. Gender restrictions are hard blocks; level and age mismatches only warn, and the organizer decides.
- **Ads:** payment happens outside the app, and the owner marks ads paid. Paid amounts count as revenue under «الإعلانات».
- **Store:** no seeded products; only approved partners or the owner brand can sell.
