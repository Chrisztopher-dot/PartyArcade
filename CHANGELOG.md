# Changelog — PartyArcade

All notable releases and engineering milestones for **PartyArcade**.

## v1.13 — English Default, Full SV/EN Localization Audit & Word List Cleanup
- **English as Default:**
  - Switched default language to `'en'` in `LanguageContext.tsx` (respects explicit user choice in `localStorage`), `client/index.html` (`lang="en"`), server Zod schemas (`CreateRoomSchema`, `GeneratePackSchema`, `PresetPackSchema`, `SharePackSchema`), and `/api/packs/presets`.
- **Full SV/EN Localization Audit:**
  - Translated English PartyBox game titles (`Ordbomb` → **Word Bomb**, `Bluffa Rätt` → **Bluff It**).
  - Localized `shareText.ts` (Word Puzzle, 2048, Memory, Podium) with `uiLang`, `ErrorBoundary.tsx` (reads saved language even after a React crash), `RoomModals.tsx` TV Screen fallback, points/votes units across `Leaderboard`, `ImposterView`, and `CyberBreakerGame`, and technical/ARIA labels across all Arcade and PartyBox games.
- **Language-Switch Bug Fix:**
  - Added `clearRoomCustomPacks` in `customPackService.ts` and cleared `customWords`, `room:customTrivia:*`, and `room:customWords:*` when the host switches `room.settings.language` (unless explicit new `customWords` are passed in the same update).
- **Word List Cleanup & Tests:**
  - Removed dead truncated Swedish Wordle array and fixed misspelled/sliced entries (`GLÖMA` → `VÄRME`, `FIEST` → `FLINT`, `KNIGH` → `KNACK`) in `wordleWords.ts`.
  - Fixed `'Filmcamera'` → `'Filmkamera'` in `themePacks.ts`.
  - Updated `roomAndSchemas.test.ts`, `tests/e2e/new-games.spec.ts`, and `tests/e2e/responsive-qa.spec.ts` to match EN defaults and localized labels.

## v1.12 — Full QA Audit, Security & Production Hardening
- **Server & Security Fixes:**
  - Fixed `Cache-Control: no-store` middleware ordering in `server/src/index.ts` so every `/health` and `/api/*` response is non-cached.
  - Added server-side `NEED_2_PLAYERS` enforcement for `bomb` and `bluff` in `room:startGame`.
  - Added constant-time `verifyHostSession` (`playerId` + `sessionToken`) authentication to all `roomCode`-mutating pack REST endpoints (`POST /api/packs/preset`, `POST /api/packs/generate`, `POST /api/packs/share/:code/apply`).
  - Fixed **Ordbomb** so the last surviving player wins when an opponent leaves or is kicked (instead of eliminating the survivor).
  - Added qualitative server-driven `bombHeatTimers` (`calm → warm → hot`) without exposing exact fuse timestamps.
  - Fixed **Reaction Duel** all-false-start early round end and added `ROUND_CLOSED` ack handling.
  - Ensured `clearTimeout(timeout)` always runs in `finally` inside `customPackService.ts`.
- **Nginx, CSP & PWA Fixes:**
  - Added `'wasm-unsafe-eval'` to CSP (`script-src`) so Rust/WASM AI runs in production Docker/Nginx (and Web Workers).
  - Excluded `sw.js`, `registerSW.js`, and `workbox-*.js` from 30-day immutable caching so PWA updates roll out immediately.
  - Added explicit `application/wasm` MIME type and repeated security headers across static `location` blocks.
  - Generated PNG PWA icons (`icon-192.png`, `icon-512.png`) and iOS `apple-touch-icon`.
- **UI/UX, Responsive & A11y Polish:**
  - Synced Home **PartyBox** (4×2, 8 games) and **Pocket Arcade** (3×3, 9 games) as matching twin `glass-panel` showcases with ambient corner glows, `CheckCircle2` feature chips, single-row filter pills, and uniform compact neon game tiles (plus balanced mobile odd-last span).
  - Refreshed `docs/screenshots/home-desktop.png` and verified clean `npm audit --audit-level=low` (**0 vulnerabilities**), `security:check`, and static risky-pattern scan.
  - Moved achievement toast to the bottom (`bg-slate-900`) so it never overlaps mobile/tablet titles.
  - Updated mobile `ReactionBar` to a symmetrical 4×2 grid.
  - Linked `htmlFor`/`id` in `HostRoomModal`, gated `artist` achievement unlock to active contestants, and added a 12 s timeout to socket `emitAck`.
- **Tests & Docs Sync:**
  - Updated `scripts/load-test.mjs` to separate expected gameplay rejections from real errors (`0` real errors verified across 20×4 rooms).
  - Added unit test for `verifyHostSession` and `tests/e2e/new-games.spec.ts` (**Ordbomb** & **Bluffa Rätt**).
  - Synced `README.md`, `SECURITY.md`, `docs/api.md`, and `docs/architecture.md`. Expanded suite to **94 JS/TS unit tests**, **7 Rust unit tests**, and **9 Playwright E2E tests**.

## v1.11 — Jackbox Audio Pack, Ordbomb, Bluffa Rätt, Shareable Packs, Othello WASM, Ghost Replays & Reconnect E2E
- **Host Audio & TV Polish:** Extended `soundManager.ts` with a host-only Web Audio API Game Show pack (`tensionTick`, `drumroll`, `revealChime`, `drumrollReveal`, `podiumFanfare`, `cancelShowCues`), synced to global Mute and `prefers-reduced-motion` (`useReducedMotion`, `useHostCountdownTick`).
- **New PartyBox Games:** Added **Ordbomb** (Hot Potato word bomb with CSPRNG fuse timer, qualitative `fuseHeat`, SV/EN dictionaries + fallback validation, bomb SFX) and **Bluffa Rätt** (Fibbage-style trivia bluffing with CSPRNG shuffle, unique-lie grouping, truth/fool scoring), plus Tournament Mode MVP awards (**Bomb Survivor**, **Bluff Master**).
- **Shareable Custom Theme Packs:** Added compressed URL-hash export/import (`packShare.ts`, `#pack=z1...`) and Redis-backed 6-char CSPRNG share codes with 7-day TTL and strict Zod validation + rate limiting (`POST /api/packs/share`, `GET /api/packs/share/:code`, `POST /api/packs/share/:code/apply`).
- **Rust/WASM Othello / Reversi:** Extended `wasm-engine/src/lib.rs` with zero-dependency **Othello AI** (Negamax + Alpha-Beta Pruning, positional/mobility/parity weights, corner ordering), recompiled `party_engine.wasm` (**32 KB**), added `othelloWorker.ts`, `othelloEngine.ts` (TS fallback), and `OthelloGame.tsx` (colorblind-safe markers, local 2P, move hints).
- **Ghost Mode / Daily Challenge Replays:** Added `challengeReplay.ts` (prototype-pollution guarded) with best Daily run saving and `?challenge=` friend-share links for **2048** and **Cyber Breaker** (with deterministic seeded brick layouts).
- **Load Testing, Reconnect E2E & A11y QA:** Added standalone `scripts/load-test.mjs` (50×8 rooms stress test), `tests/e2e/reconnect.spec.ts` (mid-round drop/reload `sessionToken` recovery for *Draw & Guess* and *Reaction Duel*), and expanded `responsive-qa.spec.ts` with Othello, `Escape`-key modal dismissal, and focus checks. Expanded test suite to **93 JS/TS unit tests**, **7 Rust unit tests**, and **7 Playwright E2E tests** with zero new dependencies.

## v1.10 — Symmetrical Hub Redesign & Cyber Breaker (60 FPS Canvas)
- Redesigned the home layout into a full-width **PartyBox showcase** above a categorized Pocket Arcade grid (`All` / `Action` / `Puzzle` / `Strategy`) with uniform neon badges.
- Added **Cyber Breaker** (`breakerEngine.ts` + `CyberBreakerGame.tsx`), a 60 FPS HiDPI Canvas neon brick-breaker featuring sub-stepped circle-vs-AABB physics, 5 procedural levels, armored & explosive plasma bricks, additive trails, shockwaves, particles, micro screen-shake, and 5 power-ups (`Wide`, `Multi-Ball`, `Plasma`, `Twin Lasers`, `Shield`).
- Expanded test suite to **75 unit tests**.

## v1.9 — Full Deployment Chain Sync (Terraform SSM → CD → Docker & Render)
- Connected all optional LLM theme pack and Sentry variables across `infra/secrets.tf` (`SecureString` + `ignore_changes`), `infra/main.tf` (`jq` bootstrap), `scripts/sync-ssm-env.sh` (allow-listed, mode-`600` atomic sync skipping `PLACEHOLDER_*` values), hardened keyless `.github/workflows/cd.yml` (input validation + `jq -n` SSM payload), `client/Dockerfile`, `docker-compose.yml`, and `render.yaml`.
- Added optional zero-dependency Sentry envelope reporting (`server/src/services/sentry.ts`, `client/src/utils/sentry.ts`) with PII/token/room-code scrubbing and `pino` redaction. Expanded suite to **70 unit tests**.

## v1.8 — Host/TV Voice Readout & Safe Free-Tier AI Theme Packs
- Added opt-in **Web Speech API Text-to-Speech** (`speechManager.ts`) for Host/TV mode synced with `sv-SE`/`en-US` and global Mute (`subscribeMute`), reading questions/answers in **Quick Quiz** and prompts/winners in **Most Likely To**.
- Hardened `POST /api/packs/generate` for public zero-cost hosting (defaults to Google Gemini's free OpenAI-compatible API, strict per-IP rate limiting, HTTPS validation, markdown fence stripping) and added **4 bilingual local example theme packs** (`GET /api/packs/presets`, `POST /api/packs/preset`). Expanded suite to **61 unit tests**.

## v1.7 — Polish, Online 1v1, Live Canvas & Scaling Hardening
- Moved Connect Four Rust/WASM search into a **Web Worker** with stale-move cancellation; added **clock-skew-safe countdowns** (`serverTime` offset), `skipRound` across all timed games, smart `kick`/leave round advancement, **45s grace-period host migration**, toast timeout cleanup, React `ErrorBoundary`, and `?game=<id>` URL/Back routing.
- Added **Connect Four 1v1**, per-game lobby settings, **live `draw:preview` streaming**, **paint-bucket flood fill**, **O(1) `draw:undo`** backed by atomic Redis lists, **Reaction Duel latency-adjusted scoring**, **Podium Rematch / Random Next Game / MVP Awards**, optional **AI Theme Pack generator**, remembered profile & **JSON progress backup export/import**, non-blocking Redis `SCAN`, distributed-ready `allowAsync` rate limiting, and accessibility improvements. Expanded suite to **49 unit tests**.

## v1.6 — Rust/WASM Engine & Advanced Games
- Added zero-dependency **Rust → WebAssembly (`21 KB`)** Negamax + Alpha-Beta Pruning Connect Four AI engine (`wasm-engine/`), compiled into `client/public/wasm/party_engine.wasm` with offline PWA precaching and TypeScript fallback.
- Added **Connect Four** (vs. Rust AI depths 2/4/6 or local 2P), **Neon Snake**, **Minesweeper**, and PartyBox **Reaction Duel**, plus `rust-wasm` CI job and unit tests.

## v1.5 — New Games, Tournament Mode, Code-Splitting & Verified Docker Stack
- Added **Most Likely To ("Vem i rummet?")**, **Memory Match** (with Daily Challenge), **Tournament Mode**, emoji **Share Result** buttons, Vite **code-splitting** (`552 kB → 258 kB` initial chunk), starter remote feed (`docs/content-feed.json`), keyless **AWS OIDC CD workflow** (`.github/workflows/cd.yml`), `render.yaml` Blueprint, and real screenshots.
- Verified `docker compose up --build` end-to-end with Redis 7 adapter (`redis: { connected: true }`).

## v1.4 — Major Stack Upgrades & Production TLS
- Upgraded to **React 19.3**, **Express 5.3**, **Tailwind CSS 4.3**, **Framer Motion 15**, **Lucide React 1**, **Vite PWA 2.0**, **Vitest 5.1**, **Zod 4.6**, `node:22-alpine`, and Terraform `1.15.8` with **0 npm audit vulnerabilities**.
- Added Caddy TLS overlay (`docker-compose.prod.yml`), AWS ALB TLS 1.3 (`infra/alb_tls.tf`), AWS SSM Parameter Store (`infra/secrets.tf`), and `REQUIRE_REDIS_TLS` enforcement.

## v1.3 — Cross-Device QA & Responsive Polish
- Added Playwright responsive QA suite across smartphone (`390×844`), tablet (`768×1024`), and desktop (`1440×900`), fixing mobile header clipping, 2048 tile rendering, toast positioning, Swedish trivia category labels, safe-area insets, and scrollable modals.

## v1.2 — Fresh Content Rotation
- Implemented Redis-backed 7-day anti-repetition (`contentRotation.ts`), rolling OpenTDB question pool (up to 150 unique questions), optional HTTPS remote content packs (`CONTENT_FEED_URL`), `GET /api/content/status`, Word Puzzle Free Play anti-repetition, and `docs/content-updates.md`.

## v1.1 — Security & Secret Protection
- Added 192-bit `sessionToken` (`timingSafeEqual`) reconnect protection, `maxHttpBufferSize` cap (`100 KB`), SSRF guards, strict `Cache-Control: no-store`, Zod fail-fast env validation (`config.ts`), external trivia sanitization, `localStorage` prototype-pollution guard, `.dockerignore`, hardened Nginx CSP & Docker Compose, `.gitleaks.toml`, `scripts/security-check.mjs`, CI security job, and `SECURITY.md`.

## v1.0 — Core Platform & MVP
- Scaffolded monorepo (`client` + `server`), Neo-Arcade theme, SV/EN i18n, Web Audio sound manager, achievements, Pocket Arcade (`2048`, `Reflex Rush`, `Word Puzzle` w/ Daily Challenge), PartyBox (`Quick Quiz`, `Imposter`, `Draw & Guess`, QR join, Host/TV mode, Spectator mode), Redis adapter with in-memory fallback, Docker Compose, AWS Terraform, GitHub Actions CI & Dependabot.
