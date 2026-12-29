# Project Tracker

> This is the first file to read at the start of any session.
> It reflects the current state of the project. Update it whenever tasks are completed or decisions are made.

---

## Current status

**Phase:** Production feedback — items 1–10 done + polish pass done, items 11–13 queued  
**Last updated:** 2026-12-28  
**Active work:** Drink options step one is on `dev`, not yet merged or deployed. Step two (statistics, stock effects in summaries) not started.

---

## Next up

Work through these in order.

1. **Check the drink options release on the Pi** — back up the database before the Pi's next boot (it pulls `main` and runs the migrations then). Afterwards create the option groups, switch them on per category, and try drag and drop and the note keyboard on a real tablet or phone (touch is only emulated in tests). Set the milk group and espresso portions correctly from the start: they lock after the first order.

2. **Drink options, step two** — statistics per option / milk type, and use the milk group / `extraEspresso` in the order summaries.

3. **Item 11 — Per-device settings** (new `DeviceConfig` DB table + `PUT /api/v1/device-config/:deviceId`)
   Depends on item 9 (font sizes in DB). UUID in localStorage identifies device. Settings modal (top-left button on every view) for font size, language, dark mode. Device values win over AdminConfig global defaults. Pickup language excluded from per-device override.

4. **Item 12 — Table label on counter pickup badges** (`client/src/views/CounterView.tsx`)
   For non-bar orders, append table label to the badge: `42 C · Table 4`. Requires threading `tableId` / `tableLabel` through to the `DonePart` interface. Bar orders unchanged. `/pickup` screen excluded.

5. **Item 13 — Ready indicator on Open tab** (`client/src/views/order/CartPanel.tsx`)
   Coloured dot or badge on the Open tab when any open order for the current table has a DONE part. Clears when all DONE parts are delivered. The existing `order:updated` subscription already drives the state — no new socket work needed.

### Open issues (noticed during the options work, not fixed)
- No data-integrity audit has been run on the new write paths (options, ordering, drag and drop positions).
- Deleting a drink that has orders fails silently: the server returns 404 and the UI ignores it (`management.ts`, `MenuSection.tsx`).
- The Open tab does not re-join its live-update room after a reconnect (`CartPanel.tsx`).
- `npm ci` reports 26 dependency vulnerabilities, 2 of them critical.
- A red CI run does not stop the Pi from pulling `main`.

---

## Completed

### Predefined drink options, step one ✅ (2026-12-28)
- Option groups (pick one / pick any) and options with EN/DE/RO names, sold-out switch, archive/unarchive; new Management → Options tab
- Groups switched on per category, per-drink exclusion; shared resolver `getDrinkOptionGroups()`
- Ordering: option buttons in the cart line dialog, edit icon, "apply to X of Y" line splitting, live updates, rejected submit keeps the cart
- Options shown on barista, counter, Open tab and order history
- Migrations `20261228000000_add_drink_options` and `20261228100000_move_milk_flag_to_group`
- Follow-up: milk effect moved from option to group (one milk group per drink); drag and drop ordering (`@dnd-kit`) replaces the sort number fields for groups and options
- Categories and menu items use the same drag and drop; typed sort numbers are gone. Equal numbers left from before are shown by name and become unique with the next create, delete or drag in that list
- E2E suite runs on its own stack (`docker-compose.test.yaml`); unit tests for the shared option logic (`npm run test:unit`)

### Planning
- [x] Design principles and vision — `docs/SOUL.md`
- [x] Architecture document (DB schema, Socket.io events, REST API) — `docs/ARCHITECTURE.md`
- [x] 11-phase implementation roadmap — `docs/PLANNING.md`
- [x] Claude reference guide (tech stack, conventions, coding rules) — `CLAUDE.md`
- [x] Project tracker (this file) — `docs/TRACKER.md`

### Phase 1 — Docker + monorepo scaffold
- [x] Root `package.json` with npm workspaces (`client`, `server`, `packages/shared`)
- [x] `docker-compose.yaml` — db + server, hot reload via bind mounts, `docker compose up -d`
- [x] `server/Dockerfile.dev` — Node 25.9.0-alpine, OpenSSL fix, prisma generate baked in
- [x] `server/` — Node.js + TypeScript, `tsx watch` hot reload, ESM throughout
- [x] `packages/shared/` — TypeScript types package, exported as `@coffee/shared`
- [x] `.env.example` — all required env vars documented
- [x] `client/` — Vite + React + TypeScript scaffold (5 placeholder views: `/order`, `/barista`, `/counter`, `/pickup`, `/management`)
- [x] Vite runs as Express middleware in dev — single port (3001), no proxy, no separate client container
- [x] `server/prisma` bind-mounted so seed changes don't require image rebuild
- [x] `.gitignore` — excludes `node_modules/`, `dist/`, `.vite/`, `.env`, build artifacts
- [x] `docker-compose.prod.yaml` + `server/Dockerfile.prod` — production variant (multi-stage build, compiled client + server, port 80)

### Phase 2 — Database schema + Prisma
- [x] `server/prisma/schema.prisma` — full schema: Category, MenuItem, Table, Order, OrderItem, DailyCounter
- [x] Prisma client singleton — `server/src/lib/prisma.ts`
- [x] Schema applied to DB via `prisma db push` (runs on container start)
- [x] `server/prisma/seed.ts` — 2 categories, 7 coffee items, 5 other items, 5 tables; production guard; run with `npm run db:seed --workspace=server`
- [ ] Proper migration files (`prisma migrate dev`) — deferred until schema stabilises

### Phase 3 — Backend foundation
- [x] `server/src/index.ts` — HTTP server, Socket.io wired, port binding
- [x] `server/src/app.ts` — Express, `/api/v1/health`, API routes, Vite middleware (dev) / static serving (prod)
- [x] `server/src/socket/index.ts` — Socket.io init, typed with `ClientToServerEvents`/`ServerToClientEvents`, `view:join` room handler
- [x] `server/src/middleware/auth.ts` — JWT verification middleware
- [x] `POST /api/v1/auth/login` — validates `ADMIN_PASSWORD` env var, returns signed JWT
- [x] `GET /api/v1/menu` — returns `MenuSnapshot` (categories + available items)
- [x] `GET /api/v1/orders/:id` — poll order status (fallback to socket)
- [x] `GET /api/v1/tables/:token` — resolves QR token to table info
- [x] `POST /api/v1/orders` — creates order, assigns daily number, emits `order:placed` to `kitchen` + `order:{id}`
- [x] `server/src/services/order.service.ts` — state machine (startPart, donePart, pickedUpPart, cancelOrder), daily counter, DB mapping
- [x] `server/src/socket/handlers.ts` — `order:part:start`, `order:part:done`, `order:part:picked_up`, `order:cancel`
- [x] Zod schemas for all REST + socket payloads

### Phase 4 — Shared types
- [x] `packages/shared/src/types.ts` — all domain types + socket payload shapes
- [x] `packages/shared/src/events.ts` — typed Socket.io event map (`ServerToClientEvents`, `ClientToServerEvents`)

### Phase 5 — Ordering view (`/order`)
- [x] `useMenuStore` (Zustand) — fetch + cache menu on mount, `retryMenu()` helper
- [x] `useOrderStore` (Zustand) — cart management, submit, `resetCart`
- [x] `useSocket` hook — module-level singleton, typed with shared event maps
- [x] `useTable` hook — resolves `?table=` QR token via `GET /api/v1/tables/:token`
- [x] Two-panel layout in `OrderView` — orientation-aware (landscape: side-by-side, portrait: stacked)
- [x] `MenuPanel` — category tabs, item cards (full-card tap target, quantity badge, blue border when in cart)
- [x] `CartPanel` — two tabs (Order / Open), table selector above tabs
- [x] Order tab — cart lines with per-line collapsible notes and quantity controls, order number field (bar only)
- [x] Cart line grouping by notes — same item can appear as multiple lines; pressing the menu card increments the empty-notes line or creates a new one
- [x] Cart line notes — hidden by default; tap item name to expand; collapses on blur if empty
- [x] Order number field — inline with tab bar (bar only); pre-filled from `GET /api/v1/orders/next-number`; override syncs the daily counter
- [x] Submit clears cart immediately — no blocking status screen; staff place the next order right away
- [x] Open tab — live list of active orders for the selected table; real-time via `table:{tableId}` socket room
- [x] Open tab order cards — item list, part status chips, "Delivered" button when a part is DONE
- [x] Bar table — hardcoded `id = 'bar'`, seeded permanently, default selection on mount
- [x] `tableId` NOT NULL on `Order` — null is a data bug; all orders belong to a table
- [x] `GET /api/v1/orders/open?tableId=X` — returns orders with at least one active part
- [x] `table:{tableId}` socket room — all order placed/updated events also emitted here
- [x] Hot reload fixed for Windows Docker — `nodemon --legacy-watch` (server), Vite `usePolling: true` (client)
- [x] Vite HMR WebSocket attached to existing HTTP server — fixes HMR in Docker single-port setup
- [x] Global design tokens in `client/src/index.css` — three font size CSS vars (`--fs-primary/secondary/small`); dark mode will extend the same file
- [x] `Order.notes` removed — order-level notes dropped from UI, store, API schema, service, shared types, and DB column

---

## Phase 6: Barista view (`/barista`) — Complete

- [x] `GET /api/v1/orders/kitchen` — returns all orders where coffeeStatus is PENDING or IN_PROGRESS
- [x] `BaristaView.tsx` — orientation-aware two-panel layout
- [x] Left/top panel — PENDING; tap card → `order:part:start`; card moves to right panel via socket update
- [x] Right/bottom panel — IN_PROGRESS; tap card → `order:part:done`; card disappears
- [x] Real-time via `kitchen` room; initial state from REST on mount
- [x] Urgency borders: amber >5 min, red >10 min; 60 s interval keeps them live
- [x] Sound toggle (Web Audio API beep on new PENDING order; no asset needed)

## Phase 7: Counter view (`/counter`) — Complete

- [x] `GET /api/v1/orders/counter` — returns orders with otherStatus PENDING/IN_PROGRESS or any part DONE
- [x] `CounterView.tsx` — orientation-aware two-panel layout
- [x] Left/top panel — prep queue for other items; tap PENDING → start, tap IN_PROGRESS → done; status chip on each card; urgency borders
- [x] Right/bottom panel — pickup display; DONE parts as large tappable badges ("42 C" / "42 O"); tap → picked_up
- [x] Joins both kitchen and display rooms; order:updated is idempotent for duplicate deliveries; order:removed cleans up

## Phase 8: Pickup Display (`/pickup`) — Complete

- [x] `GET /api/v1/orders/display` — returns orders with at least one DONE part, sorted by number
- [x] `PickupView.tsx` — full-screen dark display, read-only, no interaction
- [x] Badges: "42 C" / "42 O" sorted by order number ascending; fade+scale animation on mount
- [x] `order:updated` → add badge when part becomes DONE, remove when no longer DONE
- [x] `order:removed` → removes all badges for that order (picked up or cancelled)
- [x] Two-column "Preparing" option deferred — would require joining kitchen room; kept out of scope for now

## Phase 9: Management view (`/management`) — Complete

- [x] `server/src/api/management.ts` — full management router, all routes JWT-protected via `router.use(requireAuth)`
- [x] Category CRUD (`GET/POST /categories`, `PUT/DELETE /categories/:id`) — delete rejects with 409 if items exist
- [x] Item CRUD (`POST /items`, `PUT/DELETE /items/:id`, `PATCH /items/:id/availability`)
- [x] Table management (`GET/POST/DELETE /tables`, `POST /tables/:id/rotate-qr`) — Bar table protected, delete rejects if orders exist
- [x] Order history (`GET /orders?from=&to=`, `GET /orders/:id`) — defaults to today, max 200
- [x] `menu:updated` broadcast to `management` socket room after every menu mutation
- [x] `menuStore.setSnapshot` + ordering view subscribes to `menu:updated` so menu refreshes mid-service
- [x] Login page (password → JWT → localStorage), sign-out clears token
- [x] Three-tab shell: Menu (accordion with availability toggles + add/edit/delete dialogs), Tables (list + add/delete/rotate), Orders (date-range filter + expandable rows)

## UI polish pass (post-Phase 9)

- [x] `@mui/icons-material` added as client dependency; Docker image rebuilt
- [x] MUI icons replacing emoji/text in all views: `DeleteForeverIcon`, `EditIcon`, `AddIcon`, `RemoveIcon`, `CoffeeIcon`, `FastfoodIcon`, `RefreshIcon`
- [x] Management > Menu: `+ Category` and `+ Item` buttons use `AddIcon`; item row edit/delete use `EditIcon`/`DeleteForeverIcon`
- [x] Management > Tables: "Rotate QR" renamed to "NEW QR CODE"; Delete text replaced with `DeleteForeverIcon` icon button; `+ Table` uses `AddIcon`
- [x] Management > Orders: refresh button added; PENDING chip color changed to blue (`primary`)
- [x] Barista / Counter: panel titles centred; sound toggle button hidden (code preserved for future use)
- [x] Order view: order number field no longer clears after submit — re-fetches next number from API instead
- [x] Sort order defaults to 1 (not 0) in add dialogs for both categories and items

## Post-Phase 9 additions

### Orders summary cards
- [x] Management orders endpoint now includes `ee` and `me` on each `menuItem` in the response
- [x] `computeSummary()` aggregates non-cancelled orders client-side: total order count, total EE (portions), total milk (L, converted from ml), per-item breakdown sorted by quantity
- [x] Three scalar stat cards above the list: Orders, Coffee equivalent (portions), Milk (L)
- [x] Per-item breakdown card: all items with quantity, ee portions, milk L; shows `—` when zero

### Admin password change
- [x] `AdminConfig` DB table (single row, `id = 'singleton'`, `passwordHash`)
- [x] Startup seed: hashes `ADMIN_PASSWORD` env var and writes to DB on first run; no-op if row exists
- [x] Login endpoint updated to verify against DB hash (bcryptjs) instead of plain env var comparison
- [x] `PUT /api/v1/auth/password` — requires valid JWT + `{ currentPassword, newPassword (min 8 chars) }`; verifies current before accepting new
- [x] `SettingsSection.tsx` — change-password form with inline validation (length, mismatch); Settings tab added to management shell
- [x] `bcryptjs` added as server dependency; Docker image rebuilt

---

## Post-Phase 9 additions (continued)

### i18n — internationalisation (EN / DE / RO)
- [x] `react-i18next` + `i18next-browser-languagedetector` added as client dependencies
- [x] `client/src/i18n/config.ts` — i18next init: browser language detection (localStorage → navigator), fallback `en`, supports `en` / `de` / `ro`
- [x] `client/src/i18n/locales/en.json` / `de.json` / `ro.json` — full translation files covering all user-visible strings in every view
- [x] All views updated: `BaristaView`, `CounterView`, `OrderView`, `PickupView`, `CartPanel`, `ManagementView`, `MenuSection`, `TablesSection`, `OrdersSection`, `SettingsSection`
- [x] Romanian plural forms (`_one` / `_few` / `_other`) wired for item counts
- No language-switcher UI (deliberate — language follows browser preference; switcher can be added later)

### Language setting stored in database
- [x] `AdminConfig.language String @default("en")` — column added to existing singleton row via `prisma db push`
- [x] `getLanguage()` / `setLanguage()` added to `server/src/lib/adminConfig.ts`
- [x] `GET /api/v1/auth/language` — public endpoint, all views fetch this on startup
- [x] `PUT /api/v1/management/settings/language` — auth-protected, validates `en | de | ro`
- [x] `LanguageSync` component in `App.tsx` — fetches DB language on mount, calls `i18n.changeLanguage()` if different from cache
- [x] Language picker added to Settings tab in Management view — saves to DB and applies immediately

---

## Phase 10: QR / Mobile polish — Complete

- [x] QR code generation — client-side via `qr-code-styling` (replaces planned server-side PNG; richer output, no server dependency)
- [x] Management Tables tab: styled QR dialog with live preview, dot shapes, gradients, logo, download PNG
- [x] QR base URL setting in Settings tab (stored in `AdminConfig`; fallback to `window.location.origin`)
- [x] Test full ordering flow on real mobile device
- [x] Viewport lock — `touch-action: manipulation` on body prevents double-tap zoom across all views
- [ ] PWA manifest — permanently dropped; app runs as a kiosk, "Add to Home Screen" is not relevant

---

## Phase 11 completed items

### P1 — Socket reconnection recovery ✅
- `client/src/hooks/useReconnect.ts` — calls `onConnect` on every socket connection (first and reconnect); `{ reconnected }` true for 3 s after any non-first connect for the toast
- `BaristaView` + `CounterView`: `fetchOrders` in `useCallback` passed to `useReconnect`; `joinRooms` registered as `connect` listener so server-side room membership is restored after server restart; Snackbar toast on reconnect
- In dev, server restart triggers a Vite full-page reload (HMR is on the same socket) — reconnect recovery is a production concern only

### P3 — Dark mode ✅
- `darkMode Boolean @default(false)` added to `AdminConfig`; `prisma db push` applied; **requires `docker compose restart server` after schema changes** — `tsx watch` hot-reload caches the old Prisma client
- `getDarkMode()` / `setDarkMode()` in `adminConfig.ts`; `GET /api/v1/auth/dark-mode` (public) + `PUT /api/v1/management/settings/dark-mode` (auth)
- `client/src/stores/themeStore.ts` — Zustand store; `applyTheme` runs at module load (before React paints); localStorage = fast path, DB = authoritative via `ThemeSync`
- `App.tsx` — `ThemeProvider` + `ThemeSync` component; theme memoised on `darkMode` flag
- `SettingsSection.tsx` — "Appearance" section with a Switch; saves to DB fire-and-forget, local state updates immediately
- Translations: `appearance`, `darkMode` in EN / DE / RO

---

## Phase 11 completed items (continued)

### Category-level pause ✅
- `paused Boolean @default(false)` added to `Category` schema; `prisma db push` applied
- `PATCH /api/v1/management/categories/:id/pause` toggles the flag; broadcasts updated public snapshot
- Public `GET /api/v1/menu` and `broadcastMenuUpdate` both filter `paused: false` — ordering view stops showing the category immediately
- Management accordion: Pause / Resume button (warning/success colour), paused chip in header, dimmed title when paused

### Composition field on menu items ✅
- `composition String?` added to `MenuItem` schema; `prisma db push` applied
- `ItemCreateSchema` and `ItemUpdateSchema` accept `composition`
- Item create/edit dialog in management has a Composition field (below Description)
- Item rows in the management accordion show composition in italic below description
- Ordering view renders composition below description in a smaller italic style

### Show/hide toggles for description and composition ✅
- `showDescription Boolean @default(true)` and `showComposition Boolean @default(true)` added to `AdminConfig`; `prisma db push` applied
- `getMenuDisplay()`, `setShowDescription()`, `setShowComposition()` in `adminConfig.ts`
- `GET /api/v1/auth/menu-display` — public endpoint (same rationale as `/language` and `/dark-mode`)
- `PUT /api/v1/management/settings/show-description` and `PUT /api/v1/management/settings/show-composition` (auth-protected)
- `client/src/stores/menuDisplayStore.ts` — Zustand store; localStorage fast path + DB sync via `MenuDisplaySync` in `App.tsx`
- Settings tab: "Menu item display" section with two Switches below Appearance
- Ordering view item cards conditionally render description and composition based on flags

### Menu item translations ✅
- `MenuItemTranslation` table with composite PK `(itemId, language)`, `description String?`, `composition String?`, cascade-delete on item delete
- EN text stays in the base `MenuItem` fields (the fallback for any language with no translation row)
- `PUT /api/v1/management/items/:id/translations/:language` — upserts or deletes the row (deletes when both fields are null); validates `de | ro` only
- Public `GET /api/v1/menu` and `broadcastMenuUpdate` include `translations` in every item
- `GET /management/categories` also includes translations (populates the edit dialog)
- Ordering view: `getLocalized(item, lang, field)` helper picks the translation for the active `i18n.resolvedLanguage` and falls back to the base field
- Management item dialog: "Translations" section below the main fields with Deutsch + Română rows, each with description + composition; populated from existing translations on edit, saved in parallel after the main item save

### Status badge translation fix ✅
- `OrdersSection.tsx`: status chip labels were using the raw enum string (`order.coffeeStatus`); changed to `t(\`status.${order.coffeeStatus}\`)` for both coffee and other chips

---

### Menu item images ✅
- `showImage Boolean @default(true)` added to `AdminConfig`; `prisma db push` applied
- `getMenuDisplay()` / `setShowImage()` in `adminConfig.ts`; included in `GET /api/v1/auth/menu-display` automatically
- `PUT /api/v1/management/settings/show-image` (auth-protected)
- `menuDisplayStore` extended with `showImage` / `setShowImage` (localStorage fast path + DB sync via `MenuDisplaySync`)
- `MenuPanel.tsx`: `CardMedia` renders the image at 120 px height, `objectFit: contain` — only when `showImage && item.imageUrl`
- Settings tab: "Show item image" toggle added below description/composition switches
- Translations: `showImage` in EN / DE / RO

### Server image uploads ✅
- `multer@2.x` added to server dependencies; Docker image rebuilt
- `./server/uploads:/app/server/uploads` bind-mount added to `docker-compose.yaml` — files persist across container restarts
- `server/uploads/menu-images/` created on host; `mkdirSync` in management.ts ensures it exists in container
- `app.ts` serves `/uploads` as static at startup (before Vite catch-all)
- `POST /api/v1/management/upload/menu-image` — accepts `multipart/form-data`, field `image`; validates MIME type; stores with UUID filename; returns root-relative URL
- Management item dialog: `imageUrl` text field replaced with a two-mode picker (External URL / Upload). Mode auto-detected on open (`/uploads/` prefix → upload mode). Upload triggers immediately on file pick, shows live preview. Both modes write to the same `imageUrl` field. Switching modes preserves the current value.
- Translations: `imageExternal`, `imageUploadMode`, `chooseImage`, `clearImage` in EN / DE / RO

---

## Production test feedback — to fix before first real use

Issues and improvements found during the first real-device test. Work through these in order in the next session.

### 1. Increase global font sizes ✅
- `--fs-primary: 1.5rem → 2.25rem`, `--fs-secondary: 1.2rem → 1.8rem`, `--fs-small: 1.0rem → 1.5rem` (all ×1.5)

### 2. Pickup screen — responsive card sizing ✅
- Cards now `width: calc((100vw - 6 * 24px) / 5)` (1/5 screen width with matching padding+gap of 24px)
- Font changed from `5rem` hardcoded to `5vw` (scales with screen)

### 3. Switch from `prisma db push` to proper migrations ✅
- Baseline migration `0001_baseline` created via `prisma migrate diff` and marked applied with `prisma migrate resolve`
- `Dockerfile.prod` CMD updated: `prisma db push` → `prisma migrate deploy`

### 4. Pickup screen language — separate from app language ✅
- `AdminConfig.pickupLanguage String @default("en")` added; migration `20260614193634_add_pickup_language` applied
- `getPickupLanguage` / `setPickupLanguage` in `adminConfig.ts`
- `GET /api/v1/auth/pickup-language` (public) and `PUT /api/v1/management/settings/pickup-language` (auth)
- `PickupView.tsx`: fetches pickup language on mount; `BADGE_LETTERS` map: EN=C/O, DE=K/A, RO=C/A
- `SettingsSection.tsx`: second language selector ("Pickup display language") below the app language selector

### 5. Notes field keyboard overlap on mobile ✅
- `CartLineItem` in `CartPanel.tsx` replaced inline `TextField` (keyboard-covered) with a MUI `Dialog`
- Dialog opens on item name tap, has Save/Cancel, uses local draft state (Cancel reverts)
- Cart line shows saved notes as a tappable summary line (tap to reopen dialog)

### 6. Collapsible order summary in Management → Orders tab ✅
- Summary section (3 scalar cards + per-item breakdown) wrapped in MUI `Collapse`
- "Summary" header row with rotating chevron added above the collapse; closed by default
- No change to the content of the summary cards themselves

### 7. Time granularity in order filter (Management → Orders tab) ✅
- `fromDate` + `fromTime` (default `00:00`) and `toDate` + `toTime` (default `23:59`) replace the single from/to date state
- Two `type="time"` TextField inputs added to the filter toolbar alongside the existing date pickers
- Filter constructs full ISO strings: `${date}T${time}:00.000Z` / `${date}T${time}:59.999Z`
- Backend `GET /orders` updated to detect and pass through datetime strings (was hardcoding `T00:00:00.000Z` suffix)

### 8. Bulk delete orders (Management → Orders tab) ✅
- `Checkbox` per order row (click does not expand the row — `stopPropagation`)
- Select-all checkbox with indeterminate state above the list; selects all visible/filtered orders
- "Delete (N)" outlined error button appears in toolbar when any rows are checked
- Confirmation `Dialog` with order count; permanent hard delete from DB on confirm
- `DELETE /api/v1/management/orders` endpoint accepts `{ ids: string[] }` (max 200), JWT-protected
- Daily counter unaffected — issued numbers are never reused regardless

### 9. Font sizes configurable from Management UI (global default) ✅
- `fsPrimary Int @default(36)`, `fsSecondary Int @default(29)`, `fsSmall Int @default(24)` added to `AdminConfig`; migration `20260615000000_add_font_sizes` applied
- `getMenuDisplay()` in `adminConfig.ts` extended to include font sizes; `setFontSizes()` added
- `PUT /api/v1/management/settings/font-sizes` endpoint (range 8–120 px, all three in one write)
- `client/src/stores/fontSizeStore.ts` — Zustand store; applies CSS vars at module load (localStorage fast path); DB authoritative via `MenuDisplaySync` in `App.tsx`
- "Font sizes" section added to Management → Settings with three number inputs and a Save button

### 10. Events — named time-range filter presets ✅

Named time windows stored in the database, selectable as a one-click filter preset in the Orders tab.

- `Event` Prisma model (`id`, `name`, `fromTime DateTime`, `toTime DateTime`); migration `20260615000001_add_events` applied
- `GET/POST /api/v1/management/events` + `PUT/DELETE /api/v1/management/events/:id` — full CRUD, JWT-protected; GET ordered by `fromTime DESC`
- Events Select dropdown sits above the date/time filter row in `OrdersSection.tsx`
  - Selecting an event populates all four filter inputs and triggers an order reload
  - Editing any filter input manually clears the event selection (timestamps no longer match)
  - Add (+) button pre-fills the dialog from the current filter values (save an active range instantly)
  - After save, the created/edited event is auto-selected and applied immediately
  - Edit / Delete icon buttons operate on the currently selected event; both disabled when nothing is selected
- Translations in EN / DE / RO

**Future extensions (not urgent):**
- **Tables per event** — record which tables were occupied during each event
- **Category breakdown per event** — aggregate beverage categories ordered per event for stock planning

---

## Polish pass — 2026-06-16

Fixes and improvements applied after first real-use sessions.

### Manual documentation ✅
- `docs/manual/01-ordering.md` — notes interaction updated to Dialog pattern (tap item name → dialog with Save/Cancel)
- `docs/manual/04-pickup.md` — badge letter table (EN: C/O, DE: K/A, RO: C/A) added; counter always C/O note
- `docs/manual/05-management.md` — Events subsection, time filter fields, collapsible summary, bulk delete, pickup language, font sizes section, 9 new tester rows
- `docs/manual/06-cross-cutting.md` — badge letter section corrected to reflect pickup language setting

### Date display in management orders list ✅
- Order rows show two-row datetime: date on top (DD.MM.YYYY), time below (HH:mm 24h), German locale format
- `hour12: false` applied to all `toLocaleTimeString` calls across `BaristaView`, `CounterView`, `CartPanel`, `OrdersSection`

### Bulk delete FK fix ✅
- `DELETE /api/v1/management/orders` was silently failing — `OrderItem.orderId` FK has no cascade delete
- Fixed with `prisma.$transaction([deleteMany(orderItems), deleteMany(orders)])` — items deleted first

### Event dropdown label overlap fix ✅
- `displayEmpty` + `renderValue` that always returns a value prevented MUI from auto-shrinking the label
- Fixed with `<InputLabel shrink>` + `notched` on the Select

### Time and date picker upgrade ✅
- `@mui/x-date-pickers@^7` and `dayjs` added to `client/`; `LocalizationProvider` + `AdapterDayjs` wrapper added in `App.tsx`
- Note: `@mui/x-date-pickers` is a separate MUI X package — not bundled in `@mui/material`. After `npm install`, **`docker compose build server` is required** so the container picks up the new packages.
- All four `type="time"` TextFields in `OrdersSection` replaced with `DesktopTimePicker` (`ampm={false}` for 24h format)
- All four `type="date"` TextFields replaced with `DesktopDatePicker` (`format="DD.MM.YYYY"` matches German locale used in order list)
- Root cause of missing icons: `MobileDatePicker` / `MobileTimePicker` in MUI X v7 never render an icon button at all — the entire field is the touch target by design. `openPickerButtonPosition` is silently ignored. Fix: use `DesktopDatePicker` / `DesktopTimePicker`, which always render the icon button in the field and open a popper (appropriate for the desktop management screen).
- Icon supplied via `slots={{ openPickerIcon: CalendarTodayIcon }}` / `slots={{ openPickerIcon: AccessTimeIcon }}`

### Timezone fix in order filter ✅
- Old filter constructed `T${time}:00.000Z` (treated input as UTC) → queries shifted by TZ offset
- Added `isoToLocalParts(iso)` and `localPartsToIso(date, time, endOfMinute?)` helpers
- `localPartsToIso` uses `new Date(\`\${date}T\${time}:00\`)` (no Z suffix) so JS interprets it as local time before converting to UTC via `.toISOString()`
- Applied at all 5 datetime construction/parse points in `OrdersSection`

### Time filter field width ✅
- `sx={{ width: 130 }}` → `sx={{ width: 140 }}` on filter time fields (text was clipped)

### Delete button always visible ✅
- "Delete (N)" button moved next to select-all checkbox, always rendered; `disabled` when selection empty instead of conditionally rendered

### Font size px/vmax mode toggle ✅
- 3 new DB columns: `fsPrimaryMode`, `fsSecondaryMode`, `fsSmallMode` (`String @default("px")`)
- Migration: `server/prisma/migrations/20260616000000_add_font_size_modes/`
- CSS value applied as `${value}${mode}` (e.g. `36px` or `5vmax`); "%" in UI maps to CSS `vmax` unit (1% of `max(viewport width, viewport height)`)
- `FontSizeField` component in `SettingsSection`: merged TextField with px/% toggle buttons inside the border via `InputAdornment`
- `FontMode` type (`'px' | 'vmax'`) exported from `fontSizeStore.ts`
- Validation changed from `v < 8 || v > 120` to `v < 1 || !Number.isInteger(v)` to accommodate vmax values (which can legitimately be < 8)

---

### 11. Per-device settings (font size, language, dark/light mode)
- Each device gets a random UUID stored in localStorage on first visit (`deviceId`). This identifies the device without any login.
- New DB table `DeviceConfig (deviceId String @id, fsPrimary Int?, fsSecondary Int?, fsSmall Int?, language String?, darkMode Boolean?)` — nullable columns mean "use global default from AdminConfig"
- A settings button in the **top-left corner of the header** on every view opens a settings modal (not a separate page — modal is the right call: no navigation needed, works cleanly on kiosk/tablet, consistent with the rest of the UI)
- The modal contains: font size inputs, language selector, dark/light mode toggle
- On save, writes to `PUT /api/v1/device-config/:deviceId` and applies immediately
- On load, device config is fetched and merged over the global defaults (device value wins if set, otherwise falls back to AdminConfig)
- **Scope rules:**
  - Font size, language, dark/light mode: per-device for all views except pickup
  - Pickup screen language: global only, configured in Management Settings (item 4), not overridable per device
  - Management view dark mode / language: per-device, configured via the same settings modal
- Default on first load or cache clear: light mode, app language from AdminConfig, font sizes from AdminConfig
- **Dependency:** item 9 (font sizes in DB) must be done first — ✅ already complete

### 12. Table label on counter pickup badges
- Currently the counter pickup panel shows `42 C` / `42 O` with no table context — a server picking it up has no visual signal of where to bring it
- For table orders (any `tableId` that is not `'bar'`), append the table label to the badge: e.g. `42 C · Table 4`
- Bar orders remain unchanged (no table label needed — customer is at the counter)
- Requires `tableLabel` (or `tableId` + a lookup) to be included in the `DonePart` interface already used by `CounterView.tsx`; `tableId` is already on `Order`, just not threaded through to the badge render
- The pickup display (`/pickup`) intentionally excluded from this change — customers only look for their own number, and the number is enough; adding table text would clutter the big screen for no benefit to the customer

### 13. "Ready" indicator for table orders on the ordering view
- When a part of a table order transitions to DONE, the Open tab in the ordering view already shows the updated status chip — but nothing draws the server's attention to it
- Add a visual indicator (e.g. a coloured dot or badge on the Open tab itself, similar to the existing order count badge) that lights up when any open order for the current table has a DONE part
- The server glances at the screen, sees the indicator, switches to the Open tab, and taps Deliver
- This indicator should clear once all DONE parts are delivered (tapped) — the existing `order:updated` socket subscription in `CartPanel.tsx` already drives this state, so no new socket work is needed
- Consider also using a distinct chip colour for DONE parts within the order card (currently uses `success` green — verify it's visible enough at a glance)

---

## Backlog — lower priority improvements

- **Sound alerts re-exposed** — beep code already written in `BaristaView`, button is just hidden. Re-expose as a toggle button with localStorage persistence per device.
- **Live shift stats** — "Today so far" stat cards (orders, ee portions, milk) visible directly in the management home without navigating to the Orders tab and filtering.
- **Reconnection indicator (drop state)** — toast currently shows on reconnect; a separate indicator while the socket is *down* (before reconnect) would reduce confusion. P1 covers the reconnect half only.
- **CSV export** — "Download CSV" button next to the date filter on the Orders tab. Orders endpoint already returns all needed data.

## Playwright e2e test suite — Complete

7 tests across 2 spec files, running sequentially against a live dev server. All pass.

- `e2e/01-ordering.spec.ts` — 5 tests covering the ordering view in isolation
  - Single item order
  - Multi-item multi-category order
  - Notes + cart line grouping (same item with and without notes becomes two lines)
  - Quantity controls (add, remove, line disappears at zero)
  - Order number override and counter increment
- `e2e/02-workflow.spec.ts` — 2 tests using multi-page browser contexts for real-time socket flows
  - Full coffee preparation: order → barista pending → in-progress → done → counter pickup badge dismissed
  - Table deliver: order → Open tab → barista done → Deliver button enables → tap → card disappears
- `e2e/helpers.ts` — shared helpers: `goToOrder`, `addItem`, `selectCategory`, `getCartLine`, `placeOrder`
- `playwright.config.ts` — `workers: 1`, `fullyParallel: false`, `baseURL: http://localhost:3001`, 20 s test timeout

**Key implementation notes:**
- Tests intercept `POST /api/v1/orders` to capture the order UUID; all card targeting in workflow tests uses `data-orderid` attributes — immune to DB state from previous runs
- `data-orderid={order.id}` added to: `BaristaView` `OrderCard`, `CounterView` `PickupBadge`, `CartPanel` open-order `Card`
- DB accumulates orders across runs by design — the suite is safe to run repeatedly without wiping the DB
- One-time setup: `npm install && npx playwright install chromium`; run with `npm run test:e2e`

**Not yet implemented (remaining from original testing suite plan):**
- Vitest + Supertest for backend route/service logic
- Vitest + React Testing Library for component-level logic

---

## Future ideas — not yet scheduled

### Testing suite (partial — see above)
The Playwright e2e suite is in place. What remains:
- **Unit/integration tests:** Vitest + Supertest for the order state machine, daily counter, and auth routes
- **Component tests:** Vitest + React Testing Library for cart line grouping logic and order number field behaviour
- Worth adding before the next major feature wave (device config + font size system) to catch regressions

### Printer integration
Goal: remove dependency on pre-numbered paper ticket blocks. The printer would allow generating tickets on demand and printing other documents.

**Order number tickets:**
- Print a small ticket with the order number when an order is placed (replaces the paper block)
- Ticket could include: order number, table, timestamp, item summary
- Triggered automatically on order placement or manually from the barista/counter view

**QR code printing:**
- Print QR codes for tables directly from the Management → Tables tab (currently only download as PNG)
- Could print a sheet with all table QR codes at once

**Stats/summary printing:**
- Print the end-of-day summary (orders, ee portions, milk totals, per-item breakdown) as a formatted page to put in a folder

**Implementation notes:**
- Browser `window.print()` with a print-specific CSS stylesheet (`@media print`) is the simplest approach — no driver, no extra hardware protocol, works with any network-connected printer
- A dedicated `/print/ticket?orderId=X` route that renders a minimal printable page would decouple print layout from the main UI
- Thermal receipt printer support (ESC/POS protocol) would be a more advanced option for a dedicated receipt printer — requires a small Node.js service or library (`escpos`, `node-thermal-printer`)

---

## Upcoming phases

| Phase | What | Status |
|-------|------|--------|
| 1 | Docker + monorepo scaffold | Complete (prod compose deferred to Phase 11) |
| 2 | Database schema + Prisma | Complete (migrations deferred until schema stabilises) |
| 3 | Backend foundation | Complete |
| 4 | Shared types | Complete |
| 5 | Ordering view (`/order`) | Complete |
| 6 | Barista view (`/barista`) | Complete |
| 7 | Counter view (`/counter`) | Complete |
| 8 | Pickup Display (`/pickup`) | Complete |
| 9 | Management view (`/management`) | Complete |
| 10 | QR / mobile polish | Complete |
| 11 | Improvements & features | In progress |

Full task breakdown per phase: see `docs/PLANNING.md`

---

## Decision log

| Decision | Choice | Reason |
|----------|--------|--------|
| Order status model | Part-based (`coffeeStatus` / `otherStatus` on `Order`, `PartStatus` enum, no `OrderItem.status`) | Baristas act on whole parts (all coffees, all others), not individual items. PICKED_UP is per-part — one part can be collected while the other is still on the display. No order-level status needed; CANCELLED sets all non-null parts. Simpler schema, no derived aggregates to sync. |
| Real-time communication | Socket.io + REST hybrid | Socket for live push (orders, status changes); REST for management CRUD (simpler, cacheable, standard auth). Polling rejected — adds latency and load for no benefit when Socket.io is already in the stack. |
| Frontend framework | React 18 + Vite + TypeScript + MUI v6 | Vite for fast DX; TypeScript for type safety across the monorepo; MUI v6 for accessible, responsive components without building a design system from scratch. |
| Client/server serving | Vite as Express middleware (dev); `express.static` from `client/dist` (prod) | Single origin — frontend and API both on port 3001. No separate client container. No CORS needed for the browser client. React Router handles all non-API paths; Express registers API routes first so `/api/v1/*` takes priority. |
| Screen naming | `/barista`, `/counter` (dropped `/prep`, `/coordinator`) | `/barista` — both prep person and finishing barista share one screen (two panels, one role per panel). `/counter` — person is stationary at the counter; "runner" was rejected because it implies moving to tables. |
| Two-panel layout | Orientation-aware (`useMediaQuery('(orientation: landscape)')`) not width breakpoints | Staff rotate Kindle tablets mid-shift; orientation is the correct signal. Portrait → vertical stack, landscape → side by side. Width breakpoints misbehave when a phone is held sideways. |
| Counter + pickup display | Counter view (`/counter`) joins both `kitchen` and `display` rooms | Counter person manages other-item preparation (kitchen room) and the pickup display (display room). Joining both rooms from one connection handles all relevant events without separate join per panel. |
| Pickup display format | "123 C" and "123 O" (Coffee / Other) | Parts shown and dismissed independently. "T" (tea) rejected — "Other" covers all non-coffee items. |
| Database | PostgreSQL via Prisma | Relational model fits orders with line items and categories. Prisma enforces type-safe queries and removes raw SQL risk. |
| State management | Zustand | Lightweight, no boilerplate, integrates cleanly with Socket.io listener patterns. |
| Auth | JWT, single admin credential (v1) | Multi-user auth out of scope for v1. Single password → JWT is minimal, stateless, secure for HTTP. |
| Order numbers | Daily counter 1–999, keyed by YYYY-MM-DD | Human-readable ("order 42"). Daily reset keeps numbers short. UUID handles uniqueness; number is display-only. |
| Order number override | Staff can edit the number before placing; override syncs the daily counter | Paper blocks at the bar are numbered in batches of ~100. When a new block starts at e.g. 200, the override resets the counter so auto-increment gives 201, 202, … Staff are responsible for avoiding duplicates when jumping numbers. |
| Bar table identity | Hardcoded `id = 'bar'` in the DB, seeded permanently | A non-CUID string is structurally impossible as a randomly generated ID, so `'bar'` is always distinguishable from real table IDs without a flag or enum. `BAR_TABLE_ID` constant in `@coffee/shared` so both client and server can reference it without a fetch. |
| tableId NOT NULL | Every order must belong to a table; null is a data integrity bug | Removes the ambiguity of "null = kiosk". Bar orders use the Bar table. A null tableId in the DB means something went wrong, not that the order came from the bar. |
| No separate kiosk concept | Staff mode and kiosk are the same view; the bar is just another table | Servers and bar staff all use `/order` with the table dropdown unlocked. Bar is the default selection. QR mode is the only variant — it locks the table and hides the dropdown. Removing "kiosk" as a concept simplifies the mental model and the code. |
| Post-submit behaviour | Cart clears immediately after placing; no blocking status screen | The status screen blocked staff from placing the next order. Replaced with an Open tab that shows live order status non-intrusively alongside the cart. Staff can switch tabs to check status or mark orders as delivered. |
| Open tab socket room | `table:{tableId}` room per table, not per-order `order:{id}` rooms | A table can have multiple concurrent orders. Subscribing per-order requires joining N rooms dynamically. A single `table:{tableId}` room receives all placed/updated events for that table, which is simpler to manage and matches the staff mental model ("I'm watching table 3"). |
| Order number visibility | Order number field shown only when the Bar table is selected | Table orders don't need a spoken order number — the server delivers them and knows the table. The number field is a bar-specific workflow concern (paper ticket sync). |
| Delivered button | Shown in the Open tab when a part is DONE; fires `order:part:picked_up` | Servers are responsible for marking table orders as delivered. Counter staff handle bar orders via the `/counter` view. Both ultimately use the same socket event — the difference is who initiates it. |
| Vite HMR in Docker | `server.hmr.server = httpServer` passed to `createViteServer` | Docker only exposes port 3001. Without this, Vite spawns its HMR WebSocket on port 24678, which is unreachable from the browser. Attaching HMR to the existing HTTP server makes HMR traffic go through 3001. |
| Cart line grouping | Same menu item can appear as multiple `CartLine` entries, keyed by `lineId` (UUID) | Allows per-line notes (e.g. 2× flat white cold milk + 1× flat white oat milk). Menu card press increments the empty-notes line for that item; once notes are filled in that line is locked and the next press creates a new line. Badge shows total across all lines. |
| Order number field | Always visible in cart, pre-filled via `GET /api/v1/orders/next-number` | Staff need to verify the sequence before placing. The endpoint is a read-only preview — it does not increment the counter, so two concurrent previews return the same number (acceptable: number is display-only). |
| Table/QR mode | Order number field and table picker hidden in token mode (`isTokenMode`) | In v1 the kiosk is the only real entry point; table/QR mode is built but not the primary flow. These fields are kiosk-staff concerns and don't belong on a customer self-order screen. |
| Containerization | Docker + Docker Compose (dev: db + server only) | Reproducible environment. Dev uses volume mounts for hot reload. No separate client container — Vite runs as Express middleware. |
| Hot reload (dev) | `tsx watch` (server) + Vite HMR via middleware (client) | Single process, single port. Vite middleware mode provides full HMR on the same origin as the API. |
| Seed data | Dev-only, wipes and recreates on each run; production guard throws if `NODE_ENV=production` | Clean slate on each dev reseed. Guard prevents accidental data loss on prod. |
| Module system | ESM (`import`/`export`) throughout | All `package.json` files have `"type": "module"`. Local TS imports use `.js` extension (Node ESM requirement). |
| Dev schema management | `prisma db push` on container start | No migration files during early dev. Migrate to `prisma migrate dev` before schema stabilises and frontend work begins. |
| Alpine + Prisma | `openssl` via apk + `linux-musl-openssl-3.0.x` binaryTarget | Alpine ships without OpenSSL; Prisma's query engine dynamically links against it. Both required — one without the other fails. |
| Global design tokens | CSS custom properties in `client/src/index.css` consumed via `var(--token)` in MUI `sx` props | One-place change interface for font sizes, future colours. Dark mode will be added as a `[data-theme="dark"]` override block in the same file. No MUI theme changes needed for base token adjustments. |
| Predefined drink options (reverses "use the notes field") | `OptionGroup` / `Option` tables; order lines reference option IDs. The notes field stays for one-offs | Recurring wishes (oat milk, cold milk, extra shot) had to be typed for every coffee, and free text can neither be counted nor marked sold out. This replaces the earlier stance that item notes cover all modifiers and that cart line grouping makes a modifiers system unnecessary. |
| No name snapshot, archive instead of delete | Orders store option IDs only | Filtering stays by ID and a rename fixes wording everywhere, old orders included. The cost: renaming "Oat" to "Soy" would rewrite history, so the UI says to archive and create new instead. |
| Options per category, exclusion per drink | No per-drink additions | Per-category setup is little maintenance; exclusion covers the odd drink that should not offer a group. |
| Stock effects locked after first order | group `replacesMilk`, option `extraEspresso` | Step two will compute past consumption from them; editing later would silently change old figures. |
| Milk effect on the group, one milk group per drink | `OptionGroup.replacesMilk`, `SINGLE` only | Per option it allowed two "replacing" choices on one drink, and a half-flagged Milk group. On the group, "which milk does this drink use" has exactly one answer. |
| Drag and drop instead of sort numbers (groups, options) | `@dnd-kit`, server renumbers | Typed numbers allowed duplicates, whose order then silently fell back to the name. HTML5 drag events do not work with touch. |
| Second migration instead of editing the first | `20261228100000` | The first one was already pushed; a database that had applied it through `migrate deploy` would never re-run an edited file. |
| E2E tests on a disposable stack | `docker-compose.test.yaml`, guard in `e2e/global-setup.ts` (`/health` reports `e2e: true`) | The suite used to run against the dev server: it placed orders and reset the order counter there. Tests that also delete rows must be unable to reach real data. |
| Option names as columns | `name`, `nameDe`, `nameRo` instead of a translation table like `MenuItemTranslation` | One short string per language, saved atomically with the row. |
| Order-level notes removed | `Order.notes` dropped from UI, store, API, service, shared types, and DB column | Unnecessary complexity — item-level notes (`OrderItem.notes`) cover all real modifier use cases (milk type, temperature, extras). An order note had no defined recipient and would have required display space in every view. |
| Collapsible item notes | Notes field hidden by default; tap item name to expand; collapses on blur if left empty | Keeps the cart compact for the common case (no modifiers). Staff who need notes tap the name; the field disappears if unused, leaving no visual noise. |
| Cart line notes — `CartLineItem` component | Each cart line is its own component with local `showNotes` state | Avoids tracking a `Set<lineId>` of open states in the parent. Each line owns its own open/closed state independently. |
| Order number in tab row | `#` field rendered inline to the right of the Order/Open tabs (bar only) | Removes the number field from the scrollable cart body, where it was buried below the item list. Inline with tabs keeps it visible at all times while the Order tab is open. |
| Order number field post-submit | `resetCart` does not clear `orderNumber`; CartPanel re-fetches from API instead | Clearing in the store caused a blank field flash before the fetch resolved. Keeping the old value visible until the new one arrives is less jarring for staff placing rapid orders. |
| Sort order default | Add dialogs for categories and items default to `sortOrder: 1` | Non-technical staff expect counting to start at 1. Defaulting to 0 confused users who had to manually change it on every new item. |
| API auth scope | Management endpoints JWT-protected; ordering/operational endpoints open | Deployment is local-network only — network isolation is the security boundary. Adding app-level auth to operational endpoints would require embedding a credential in the client JS (visible in DevTools) or building per-role login flows for barista/counter screens. Neither is worth the complexity for a local deployment. Revisit if the app ever needs to be internet-facing. |
| Sound toggle hidden | `playBeep` and `soundEnabled` state kept in `BaristaView` but the UI button is not rendered | Feature was requested for future use but the current button placement was visually noisy. Preserving the logic means re-exposing it requires adding one JSX node, not rebuilding the feature. |
| Admin password storage | `AdminConfig` DB table (single bcrypt-hashed row, `id = 'singleton'`); `ADMIN_PASSWORD` env var is the one-time seed only | Storing a plain string in the env var made it impossible to change the password at runtime. Moving to DB + bcrypt enables a UI-driven password change without a redeploy. The env var is still required for first-run seeding. `bcryptjs` chosen over `bcrypt` — pure JS, no native bindings, works on Alpine without additional build deps. |
| Password change minimum length | API enforces 8-char minimum on new passwords; env-var seed bypasses this check | The env-var value may be short for dev convenience (`admin`). The minimum only applies to UI-driven changes, where staff have a keyboard and no excuse for a 4-character password. |
| Orders summary computed client-side | `computeSummary()` in `OrdersSection.tsx` aggregates totals from the already-fetched order array | No second API call needed — the orders endpoint already returns all required data. Adding a `/summary` endpoint would duplicate the query and add a round trip. The client computation is O(orders × items), which is negligible for the 200-order cap. |
| No test suite (v1) | Deliberate decision — no unit or integration tests added | For this app size and team, manual verification is faster than the infrastructure cost of a proper test suite (Vitest + Supertest + test DB). One Playwright smoke test at the end of Phase 10/11 is the only testing investment worth making. |
| e2e test card targeting | `data-orderid` attribute + POST response interception, not item name or order number | The DB accumulates orders across test runs. Item name selectors fail when the same item appears in multiple prior orders (all named "Americano"). Order number selectors fail when the same slot is reused across runs (test 5 resets counter to 1, so every run produces a #2 and #3). UUIDs are unique per order regardless of DB history. `waitForResponse` captures the UUID from the placement response; `data-orderid` on cards makes it queryable in the DOM. |
| Panel header stacking fix | `bgcolor: 'background.paper'` + `position: 'relative'` + `zIndex: 1` on all panel header boxes; `AppBar position="sticky"` in management | MUI `Card` sets `position: relative` internally, placing it ahead of static siblings in the same stacking context. Without an explicit z-index, panel headers (position: static) paint behind scrolled cards. `position: relative + zIndex: 1` on headers and `position: sticky` on AppBar (which MUI maps to `zIndex: 1100`) corrects the paint order. |
| i18n library | `react-i18next` + `i18next-browser-languagedetector` | Industry standard for React. The LanguageDetector plugin gives us the localStorage → navigator fallback chain for free. Alternatives (i18n-ally, lingui) require more setup and have smaller ecosystems. |
| Language storage: two-tier (localStorage + DB) | i18next caches to localStorage; `LanguageSync` component fetches DB on first render and overrides if different | DB is authoritative (admin sets it for the whole shop); localStorage is the fast path (returning devices show correct language immediately without a network round-trip before first render). Pure-DB would cause a language flash on every page load. Pure-localStorage would lose the admin-configured value on first visit to a new device. |
| `GET /auth/language` public (no JWT) | Same rationale as other operational endpoints — auth scope follows API auth scope decision above | All five views call this on startup before any login flow. Protecting it would require embedding a credential in the client JS or building unauthenticated token exchange — both worse than the exposure risk of returning a language code. |
| Badge letters "C"/"O" not translated | **Superseded by production feedback item 4.** `/pickup` now has its own `pickupLanguage` setting with translated letters (EN: C/O, DE: K/A, RO: C/A). `/counter` keeps C/O in all languages — it is staff-facing and changing it would confuse baristas trained on the current labels. The two screens are intentionally decoupled. |
| QR generation: client-side, not server-side | `qr-code-styling` (DOM Canvas) instead of planned `qrcode` (Node PNG) | Client-side gives richer output (dot shapes, gradients, logo, live preview) with zero server involvement. The library's own `.download()` handles PNG export. Server-side generation would require a headless canvas or separate binary, adds complexity, and the result is a plain black-and-white QR with no styling options. |
| QR base URL in AdminConfig | Stored in DB (`qrBaseUrl String @default("")`), not in env var | The URL is a runtime concern — it changes whenever the network changes, not when the app is deployed. Storing it in the DB lets the admin update it through the Settings UI without a redeploy or container restart. Empty string falls back to `window.location.origin`. |
| `crypto.randomUUID` fallback | `newLineId()` in `orderStore.ts` feature-detects and falls back to `Math.random` UUID v4 | The app runs over plain HTTP on a local network IP, which is not a secure context. `crypto.randomUUID()` is undefined in non-secure contexts, crashing the add-to-cart flow on any device accessing via IP. The fallback is sufficient because `lineId` is client-only state, never stored in the DB. |
| `touch-action: manipulation` on body | Applied globally, not per-view | Double-tap zoom is unwanted in every view (kiosk, barista, counter, pickup, management). A global rule is simpler and eliminates the risk of forgetting it on a new view. `manipulation` preserves pinch-zoom unlike `user-scalable=no`. |
| Image rendering | `CardMedia` with `objectFit: contain`, fixed height 120 px | These are composition diagrams, not photos — `contain` preserves the full image without cropping. Fixed height keeps the card grid uniform regardless of image aspect ratio. |
| `z.string().url()` avoided for QR URL validation | Custom `.refine()` with `new URL()` + protocol check | `new URL()` throws on exotic schemes (e.g. `h://j`) rather than returning a parse failure, which can propagate through `safeParse` in some Zod versions and crash the route handler. The explicit `http:`/`https:` protocol check is also the correct semantic constraint — only those protocols make sense as an ordering page base URL. |
| Dark mode state management | Zustand `themeStore` (not prop-threading or React Context) | SettingsSection is three components deep from App. A Zustand store avoids threading a callback through ManagementView → ManagementShell → SettingsSection, and follows the existing Zustand pattern already used for menu/orders. Mirrors the two-tier language pattern: localStorage = fast initial value (no flash), DB = authoritative sync on startup. |
