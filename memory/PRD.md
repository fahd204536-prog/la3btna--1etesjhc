# لعبتنا (Leabatna) — PRD
Slogan: "نلقى بعض ونلعب" — Saudi platform to find people to play sports & games with.

## Original problem statement (summary)
Expo (React Native) app + FastAPI + MongoDB. Users pick a game and city, find an activity, send a join request; organizer accepts/rejects; player gets notified; participant count updates. Arabic only, full RTL, dark premium club-style sports brand (near-black + neon green), Cairo font. Bottom tabs: استكشف، إنشاء، الإشعارات، حسابي. Free OSM/Leaflet map (no API key) working in Expo Go + web.

## Personas
- Organizer: creates activities (in-person w/ map pin, or remote online), manages join requests.
- Player: browses/filters activities, requests to join, tracks request status.

## Phases
| Phase | Scope | Status |
|---|---|---|
| 1 | MVP core loop (auth, explore + map, details, create, join requests, in-app notifications, minimal profile) | ✅ Done (2026-12-03) |
| 2 | Group chat per activity | Planned |
| 3 | Post-match player ratings + full profile/settings + English language toggle | Planned |
| 4 | Web version mirroring the mobile app (separate specialist) | Planned |

## Architecture
- Backend `/app/backend/server.py` (+ `seed_data.py`): JWT Bearer auth (bcrypt, 30-day token), collections users/games/activities/join_requests/notifications. Atomic accept (`$expr size < max`) blocks overfill. Idempotent seed at startup: 6 games, 2 test users, 10 demo activities (2 remote).
- `/api/regions`: all 13 regions with 151 governorates (approx lat/lng) + district lists for major cities.
- Mobile `/app/mobile`: expo-router; `(tabs)` (NativeTabs on iOS 26+, classic Tabs elsewhere, unread badge), `activity/[id]`, `auth`. Leaflet in react-native-webview (iframe on web), OSM tiles with dark CSS filter. RTL enforced via `ROW`/textAlign helpers in `src/ui.tsx`. Token in secure storage.

## Implemented (2026-12-03)
- Signup/login, persisted session, logout
- Explore: list + map, filters by game chips, region → governorate; location permission flow (default Riyadh, Open Settings when blocked)
- Activity details: game, mode, time, location/platform, map pin, X/Y progress, players, organizer inline requests, join CTA w/ states
- Create: game grid, حضوري/عن بُعد, المنطقة → المحافظة → الحي (dropdown or free text), map pin picker, day/time chips, max players stepper
- Join requests accept/reject (full-block), notifications (new request / accepted / rejected), unread badge
- Profile: organized / joined / my requests with status
- Branding: provided logo as app icon, splash, and login hero

## Testing
- iteration_1: backend 12/12 passed; full mobile loop passed. Fixed afterwards: activity screen deep link/reload, badge double count (now unread notifications only), duplicate-key 500 on concurrent join, join on past activities blocked, create-form errors clear on edit.
- Not done: login lockout after failed attempts (deferred).

## Backlog
- P1 (right after Phase 1): add games هايكنق (hiking) and جري (running)
- P2: Clubs & stadiums directory with discounts and player counts
- P2: Step counter
- P2: Mixed brand store — own premium club-style merch + partner stores with discounts
- P3: Owner-only talent discovery section across all sports
- Phases 2–4 above

## Next tasks
Phase 2 group chat per activity; add hiking/running games.
