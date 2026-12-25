# PartyArcade

**Real-time Multiplayer & Offline Arcade Platform**

[![CI](https://img.shields.io/badge/CI-GitHub%20Actions-blue?logo=github-actions)](.github/workflows/ci.yml)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-5.3-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Terraform](https://img.shields.io/badge/Terraform-AWS-7B42BC?logo=terraform&logoColor=white)](infra/)
[![Rust WASM](https://img.shields.io/badge/Rust%20%2B%20WASM-32%20KB%20AI-DEA584?logo=rust&logoColor=black)](wasm-engine/)
[![Security Audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-84cc16)](SECURITY.md)

A modern, bilingual (`SV` / `EN`) gaming hub combining **real-time social multiplayer rooms** (**PartyBox**) with **offline-ready singleplayer classics** (**Pocket Arcade**), engineered with containerization, Redis-backed horizontal scaling, HTTPS/TLS production overlays, AWS Terraform IaC, automated secret scanning, and full E2E QA across mobile, tablet, and desktop.

> **Screenshots**
>
> | Home & Dual Modes | Cyber Breaker (60 FPS Canvas) | PartyBox Lobby (QR + Tournament) | Connect Four (Rust + WASM AI) | Mobile Word Puzzle (SV) |
> | :---: | :---: | :---: | :---: | :---: |
> | ![PartyArcade Home](docs/screenshots/home-desktop.png) | ![Cyber Breaker](docs/screenshots/cyber-breaker.png) | ![PartyBox Lobby](docs/screenshots/partybox-lobby.png) | ![Connect Four Rust WASM](docs/screenshots/connect-four-wasm.png) | ![Mobile Word Puzzle](docs/screenshots/mobile-word-puzzle.png) |

---

## Key Features

### PartyBox (Multiplayer via Socket.io + Redis)
- **4-letter room codes & QR join** (`qrcode.react`) pointing straight to `/?room=XXXX`
- **Dual-Screen Mode, Game Show Audio & Voice Readout:** Host can run as a **TV / Big Screen** display while guests play from mobile controllers, with a **host-only Web Audio API Game Show pack** (final-5s tension ticks, drumroll reveal chimes in Quick Quiz / Most Likely To / Bluffa Rätt, and Tournament Podium fanfare — never overlapping on guest phones, synced to Mute & `prefers-reduced-motion`) plus an opt-in **Web Speech API Text-to-Speech** toggle (`Uppläsning` / `Voice`, off by default) synced to `sv-SE`/`en-US`
- **Hardened Session Reconnect:** `sessionStorage` + cryptographic 192-bit `sessionToken` verified with `crypto.timingSafeEqual` restores players (and scores) seamlessly without session-hijacking risk
- **Spectator Mode:** Latecomers or extra guests (>8 players) join as spectators and send live floating emoji reactions
- **Room Language (`SV` / `EN`):** Host controls language for trivia questions, categories, and secret words
- **Anti-Repetition Rotation:** 7-day Redis-backed seen history prevents repeated trivia questions, Imposter words, and Draw & Guess words per room
- **Games Included:**
  1. **Quick Quiz (Trivia):** Configurable timer (`10/15/20/30s`), speed-based scoring, leaderboard & podium. Supports a **rolling Open Trivia DB pool** (up to 150 unique questions cached in Redis) + local curated JSON fallback (36+ questions per language) + optional `CONTENT_FEED_URL` remote packs + optional AI-generated themed packs (`LLM_API_KEY`)
  2. **Imposter:** Social deduction where 1 or 2 players (5+ players) don't know the secret word — role reveal, configurable discussion timer, first-speaker prompt, and voting
  3. **Draw & Guess:** Real-time normalized HTML5 Canvas with **live stroke preview**, colors, touch brush presets (`S/M/L/XL`), **paint-bucket flood fill**, eraser, **O(1) Undo**, clear, progressive letter hints (at 50% & 75% elapsed time), custom words, and spoiler-free guess feed
  4. **Most Likely To ("Vem i rummet?"):** Simultaneous secret voting on funny prompts (`5/8/10` rounds) with animated vote breakdown bars and consensus bonus points
  5. **Reaction Duel:** Random CSPRNG delay (`2–5s`), neon-green flash, **latency-adjusted millisecond scoring**, round countdown, live leaderboard, and false-start traps across 5 fast rounds
  6. **Connect Four 1v1:** Server-authoritative head-to-head online Connect Four with live win-line highlight, colorblind-safe markers, and spectator mode
  7. **Ordbomb (Hot Potato):** CSPRNG random fuse timer (secret server-only `fuseEndsAt`, qualitative `fuseHeat` indicator), SV/EN combo validation with dictionary + smart fallback heuristic, speed-boost passing, bomb SFX, elimination rounds & last-player-standing winner
  8. **Bluffa Rätt (Fibbage-style):** Players submit convincing fake answers to tricky SV/EN trivia prompts; server mixes unique lies with the truth via CSPRNG Fisher-Yates shuffle, awards points for spotting the truth and bonuses for every player fooled by your bluff
- **Tournament Mode, Shareable Packs & Host Tools:** Toggle cumulative scoring across games, **Podium Rematch / Random Next Game**, **Tournament MVP Awards** (Fastest Brain, Master Detective, Top Artist, Sharpshooter, Bomb Survivor, Bluff Master), **Kick player** (`room:kick` with automatic round advancement), **Next / Reveal** (`room:skipRound` across all timed games), **grace-period host migration** (45s), **clock-skew-safe timers** (`serverTime` offset), **built-in local example theme packs** (`GET /api/packs/presets`, `POST /api/packs/preset` — zero API keys needed), optional **AI Theme Packs** (`POST /api/packs/generate`, defaults to Google Gemini's free OpenAI-compatible API via `LLM_API_KEY` with strict `5 req / 15 min` per-IP rate limiting), and **Shareable Custom Theme Packs** exported/imported as compressed URL hashes (`#pack=z1...`) or 6-char Redis-backed share codes with 7-day TTL (`POST /api/packs/share`, `GET /api/packs/share/:code`, `POST /api/packs/share/:code/apply`)

### Pocket Arcade (Singleplayer, Offline PWA)
1. **Cyber Breaker (`NEW · 60 FPS Canvas`):** Neon brick-breaker with sub-stepped circle-vs-AABB physics, additive glow trails, parallax starfield, shockwaves, particles, micro screen-shake, 5 procedural levels (plus deterministic **Daily Seed** & **Ghost Target `?challenge=`** friend-share links), armored & explosive plasma bricks, combo multipliers (`1x–8x`), and 5 power-ups (**Wide**, **Multi-Ball**, **Plasma Ball**, **Twin Lasers**, **Energy Shield**)
2. **2048:** Arrow keys, WASD, swipe & accessible buttons, 1-step Undo (`Ctrl+Z`), highscores, emoji result share, **Daily Challenge** seeded board, and **Ghost Mode `?challenge=`** replay links
3. **Reflex Rush:** 30-second accelerating target game with combo multiplier & accuracy stats
4. **Word Puzzle (Wordle-style):** 6 tries on 5-letter words with separate **Swedish (`Å`/`Ä`/`Ö`)** and **English** dictionaries, custom keyboards, anti-repetition Free Play, emoji share grid (`🟩🟨⬛🟩🟩`), stats, and Daily Challenge streaks
5. **Memory Match:** 16-card neon pair game with move counter, timer, best moves, emoji share, and **Daily Challenge** seeded deck
6. **Connect Four (`Rust + WASM AI`):** Zero-dependency **Rust → WebAssembly (`32 KB` combined engine)** Negamax + Alpha-Beta Pruning AI (Easy 2 / Medium 4 / Hard 6 plies deep) running off the main thread in a **Web Worker**, with stale-move cancellation, live node & `ms` telemetry, local 2-player mode, **Play Online 1v1** launcher, and offline PWA precaching
7. **Othello / Reversi (`Rust + WASM AI`):** Classic 8×8 Reversi powered by the same **Rust → WebAssembly** Negamax + Alpha-Beta Pruning AI (Easy / Medium / Hard) in a dedicated **Web Worker** (`othelloWorker.ts`) with TypeScript fallback, colorblind-safe disc markers (`●` Cyan / `◆` Coral), move hints with flip counts, local 2-player mode, and offline PWA support
8. **Neon Snake:** Accelerating classic arcade snake with wrap/walls toggle, swipe, WASD, arrows, and mobile D-pad
9. **Minesweeper:** First-click-safe flood-fill logic puzzle, `8×8` & `10×10` boards, mobile flag mode, and desktop right-click

### Platform & Security Highlights
- **Full i18n (`SV` / `EN`)** with persistent header switcher and localized trivia categories
- **Achievements, Profile & Backup:** Persisted in `localStorage` with non-blocking unlock toasts (timer-safe), remembered Host/Join nickname & avatar, and **JSON backup export/import** with prototype-pollution protection
- **Routing, Resilience & Accessibility:** URL deep-link routing (`?game=<id>`) with History API Back navigation, React `ErrorBoundary`, `Escape`-dismissible modals, `aria-live` game announcements, and colorblind-safe shape markers (`▲/◆/●/■`, `●/◆`)
- **Scaling Hardening:** Atomic Redis lists (`draw:strokes:<CODE>`) eliminating stroke read-modify-write races, non-blocking Redis `SCAN` (replacing `KEYS`), and distributed-ready Redis `INCR`/`PEXPIRE` rate limiting (`allowAsync`)
- **Zero-Cost Audio & Speech:** Web Audio API `soundManager` (no external audio assets) + `speechManager` (native Web Speech API for Host/TV mode, synced to global Mute and graceful browser fallback)
- **Defense in Depth:** `helmet`, strict `CORS_ORIGIN`, `express-rate-limit`, Socket.io throttling (`100 KB` payload cap), **Zod** env & payload validation, SSRF guards, `Cache-Control: no-store`, global error handler (no stack trace leaks), and `pino` log redaction
- **Supply Chain & Secret Protection:** `.gitignore`, `.dockerignore`, `.gitleaks.toml`, custom `npm run security:check`, Dependabot grouping, and **0 vulnerabilities** (`npm audit`)
- **Optional Error Tracking (Sentry Free Tier):** Zero-dependency, dynamically loaded Sentry envelope reporters (`SENTRY_DSN` / `VITE_SENTRY_DSN`) with low default `tracesSampleRate` (`0.05`), aggressive scrubbing of `sessionToken`/keys/headers/room codes, and fallback to `pino` / `console.error` when unset

---

## Architecture Overview

```mermaid
flowchart LR
    Client["React 19 + Vite PWA\n(TV Host / Mobile / Rust WASM)"]
    Wasm["Rust -> WebAssembly\n(Connect Four & Othello AI)"]
    Edge["HTTPS/TLS Edge\n(Caddy or AWS ALB TLS 1.3)"]
    Nginx["Nginx Reverse Proxy\n(Static + CSP + /api + WS)"]
    Server["Node.js 22 + Express 5\nSocket.io Server"]
    Redis[("Redis 7\nRooms, Adapter, Cache & Rotation")]
    Trivia["Open Trivia DB API\n+ Optional Content Feed"]
    SSM["AWS SSM Parameter Store\n(SecureString Secrets)"]
    CW["AWS CloudWatch\n(Logs & Alarms)"]

    Client <-->|"In-Browser 32 KB"| Wasm
    Client <-->|"HTTPS / WSS"| Edge
    Edge <-->|"HTTP / WS"| Nginx
    Nginx <-->|"HTTP / WS"| Server
    Server <-->|"rediss:// / TLS"| Redis
    Server -->|"HTTPS + Zod"| Trivia
    Server -.->|"Runtime Secrets"| SSM
    Server -->|"pino JSON logs"| CW
```

See [docs/architecture.md](docs/architecture.md), [docs/api.md](docs/api.md), [docs/content-updates.md](docs/content-updates.md), and [SECURITY.md](SECURITY.md) for full details.

---

## Quick Start

### 1. Local Development
```bash
cp .env.example .env
npm install
npm run dev
```
- **Client:** http://localhost:5173
- **Server & Healthcheck:** http://localhost:3001/health
- **Note:** If Redis is not running locally, the server automatically falls back to an in-memory store with TTL cleanup.

### 2. Docker Compose (Local Production-Like Stack)
```bash
cp .env.example .env
docker compose up --build
```
- **App (Nginx + SPA + WS Proxy):** http://localhost:8080
- **Healthcheck:** http://localhost:8080/health

### 3. Public Production Overlay (Automatic HTTPS/TLS via Caddy + Redis Auth)
```bash
DOMAIN=partyarcade.example.com \
REDIS_PASSWORD=$(openssl rand -hex 24) \
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

---

## Testing & Quality

```bash
npm run security:check  # Secret scan, VITE_* leak guard, key/state file check
npm run lint            # ESLint (client, server, e2e)
npm run typecheck       # TypeScript strict typecheck
npm test                # Vitest 5 unit tests (94 tests)
cargo test --manifest-path wasm-engine/Cargo.toml  # Rust AI tests (7 tests)
npm run build           # Production build (server + client PWA + code-split chunks)
npm run test:e2e        # Playwright E2E (sync, Ordbomb/Bluffa Rätt, reconnect & responsive QA — 9 tests)
node scripts/load-test.mjs --url http://localhost:3001 --rooms 50 --players 8  # Stress test (50×8)
```

---

## Infrastructure as Code (AWS / Terraform)

The [infra/](infra/) directory provisions:
- VPC with public and private subnets (ready for ElastiCache Redis / ECS Fargate)
- Least-privilege Security Groups (HTTP/HTTPS only; internal Redis port `6379` restricted to app SG)
- Hardened Amazon Linux 2023 EC2 host (IMDSv2 with `hop_limit = 1`, encrypted gp3 volume, SSM Session Manager)
- **AWS SSM Parameter Store** ([infra/secrets.tf](infra/secrets.tf)) for `SecureString` secrets (`redis_url`, `llm_api_key`, `sentry_dsn`) and optional runtime config (`ignore_changes` prevents secrets from entering state/Git), synced securely to `.env` via [scripts/sync-ssm-env.sh](scripts/sync-ssm-env.sh) during CD
- Optional **AWS ALB with TLS 1.3** & HTTP→HTTPS `301` redirect ([infra/alb_tls.tf](infra/alb_tls.tf))
- **CloudWatch** Log Group + CPU and status-check alarms

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
terraform init -backend=false
terraform fmt -check -recursive
terraform validate
```

---

## Project Progress & Changelog

- **v1.0 — Core Platform & MVP:** Scaffolded monorepo (`client` + `server`), Neo-Arcade theme, SV/EN i18n, Web Audio sound manager, achievements, Pocket Arcade (`2048`, `Reflex Rush`, `Word Puzzle` w/ Daily Challenge), PartyBox (`Quick Quiz`, `Imposter`, `Draw & Guess`, QR join, Host/TV mode, Spectator mode), Redis adapter with in-memory fallback, Docker Compose, AWS Terraform, GitHub Actions CI & Dependabot.
- **v1.1 — Security & Secret Protection:** Added 192-bit `sessionToken` (`timingSafeEqual`) reconnect protection, `maxHttpBufferSize` cap (`100 KB`), SSRF guards, strict `Cache-Control: no-store`, Zod fail-fast env validation (`config.ts`), external trivia sanitization, `localStorage` prototype-pollution guard, `.dockerignore`, hardened Nginx CSP & Docker Compose, `.gitleaks.toml`, `scripts/security-check.mjs`, CI security job, and [SECURITY.md](SECURITY.md).
- **v1.2 — Fresh Content Rotation:** Implemented Redis-backed 7-day anti-repetition (`contentRotation.ts`), rolling OpenTDB question pool (up to 150 unique questions), optional HTTPS remote content packs (`CONTENT_FEED_URL`), `GET /api/content/status`, Word Puzzle Free Play anti-repetition, and [docs/content-updates.md](docs/content-updates.md).
- **v1.3 — Cross-Device QA & Responsive Polish:** Added Playwright responsive QA suite across smartphone (`390×844`), tablet (`768×1024`), and desktop (`1440×900`). Fixed mobile header mute clipping, instant 2048 tile rendering, non-blocking achievement toast positioning, translated Swedish trivia categories, safe-area insets, and scrollable modals.
- **v1.4 — Major Stack Upgrades & Production TLS:** Upgraded to **React 19.3**, **Express 5.3**, **Tailwind CSS 4.3**, **Framer Motion 15**, **Lucide React 1**, **Vite PWA 2.0**, **Vitest 5.1**, **Zod 4.6**, `node:22-alpine`, and Terraform `1.15.8`. Achieved **0 npm audit vulnerabilities** across all 628 packages. Added Caddy TLS overlay (`docker-compose.prod.yml`), AWS ALB TLS 1.3 (`infra/alb_tls.tf`), AWS SSM Parameter Store (`infra/secrets.tf`), and `REQUIRE_REDIS_TLS` enforcement.
- **v1.5 — New Games, Tournament Mode, Code-Splitting & Verified Docker Stack:** Added **Most Likely To ("Vem i rummet?")** party game, **Memory Match** offline arcade game (with Daily Challenge), **Tournament Mode** (cumulative scores across games), emoji **Share Result** buttons (`Word Puzzle`, `2048`, `Memory`, `Podium`), Vite **code-splitting** (`552 kB → 258 kB` initial chunk, zero warnings), starter remote feed (`docs/content-feed.json`), keyless **AWS OIDC CD workflow** (`.github/workflows/cd.yml`), `render.yaml` Blueprint, and real screenshots. Verified **`docker compose up --build`** end-to-end with Redis 7 adapter (`redis: { connected: true }`), fixing `client/tsconfig.json` test exclusion and Docker Redis URL override. Synced `infra/secrets.tf` with `content_feed_url` & `require_redis_tls`.
- **v1.6 — Rust/WASM Engine & Advanced Games:** Added a zero-dependency **Rust → WebAssembly (`21 KB`)** Negamax + Alpha-Beta Pruning Connect Four AI engine ([wasm-engine/](wasm-engine/)), compiled into `client/public/wasm/party_engine.wasm` with offline PWA precaching and TypeScript fallback. Added **Connect Four** (vs. Rust AI depths 2/4/6 or local 2P), **Neon Snake** (wrap/walls toggle + swipe/D-pad), **Minesweeper** (first-click-safe flood fill + mobile flag mode), and PartyBox **Reaction Duel** (millisecond multiplayer showdown with false-start traps). Added `rust-wasm` CI job and unit tests across Rust & TypeScript.
- **v1.7 — Polish, Online 1v1, Live Canvas & Scaling Hardening:** Fixed Connect Four stale AI moves and moved Rust/WASM search into a **Web Worker**, added **clock-skew-safe countdowns** (`serverTime` offset), full `skipRound` across all timed games, smart `kick`/leave round advancement, **45s grace-period host migration**, toast timeout cleanup, React `ErrorBoundary`, and `?game=<id>` URL/Back routing. Added **Connect Four 1v1** online PartyBox mode, per-game lobby settings (**Trivia timer**, **Imposter 2-imposter mode + discuss timer + first speaker**, **Draw & Guess rounds/timer/custom words/progressive letter hints**, **Most Likely rounds**), **live `draw:preview` streaming**, **paint-bucket flood fill**, **O(1) `draw:undo`** backed by atomic Redis lists, **Reaction Duel latency-adjusted scoring + countdown + live leaderboard**, **Podium Rematch / Random Next Game / MVP Awards**, optional **AI Theme Pack generator** (`POST /api/packs/generate` via `LLM_API_KEY`), remembered player profile & **JSON progress backup export/import**, non-blocking Redis `SCAN`, distributed-ready `allowAsync` rate limiting, and accessibility improvements (`Escape` modals, `aria-live`, colorblind-safe markers). Expanded suite to **49 unit tests** and dual-context **Connect Four 1v1** + routing E2E checks.
- **v1.8 — Host/TV Voice Readout & Safe Free-Tier AI Theme Packs:** Added opt-in **Web Speech API Text-to-Speech** (`speechManager.ts`) for Host/TV mode synced with `sv-SE`/`en-US` and global Mute (`subscribeMute`), reading questions/answers in **Quick Quiz** and prompts/winners in **Most Likely To** with graceful fallback when unsupported. Hardened `POST /api/packs/generate` for public zero-cost hosting: defaults to Google Gemini's free OpenAI-compatible API (`LLM_API_KEY`, configurable `LLM_API_URL`/`LLM_MODEL` with HTTPS validation), adds strict per-IP rate limiting (`LLM_RATE_LIMIT_MAX=5` / `LLM_RATE_LIMIT_WINDOW_MINUTES=15`) + room existence check, strips markdown code fences from JSON responses, and adds **4 bilingual local example theme packs** (`GET /api/packs/presets`, `POST /api/packs/preset`) so everything works out of the box without API keys. Expanded suite to **61 unit tests**.
- **Optional Sentry Setup (Free Tier):** Added zero-dependency, lazy-loaded Sentry envelope reporting (`server/src/services/sentry.ts`, `client/src/utils/sentry.ts`) gated strictly on `SENTRY_DSN` / `VITE_SENTRY_DSN` with `tracesSampleRate=0.05`, session deduplication/caps, aggressive PII/token/room-code scrubbing, `pino` redaction, and scoped Nginx CSP `connect-src` rules for `*.ingest*.sentry.io`.
- **v1.9 — Full Deployment Chain Sync (Terraform SSM → CD → Docker & Render):** Connected all optional LLM theme pack and Sentry variables across `infra/secrets.tf` (`SecureString` + `ignore_changes`), `infra/main.tf` (`jq` bootstrap), `scripts/sync-ssm-env.sh` (allow-listed, mode-`600` atomic sync skipping `PLACEHOLDER_*` values), hardened keyless `.github/workflows/cd.yml` (input validation + `jq -n` SSM payload), `client/Dockerfile`, `docker-compose.yml`, and `render.yaml`. Expanded suite to **70 unit tests**.
- **v1.10 — Symmetrical Hub Redesign & Cyber Breaker (60 FPS Canvas):** Redesigned the home layout into a full-width **PartyBox showcase** (with 6 directly clickable game tiles) above a balanced **4×2 Pocket Arcade grid** with category filter pills (`All` / `Action` / `Puzzle` / `Strategy`) and uniform neon card badges. Added **Cyber Breaker** (`breakerEngine.ts` + `CyberBreakerGame.tsx`), a 60 FPS HiDPI Canvas neon brick-breaker featuring sub-stepped circle-vs-AABB physics, 5 procedural levels, armored & explosive plasma bricks, additive trails, shockwaves, particles, micro screen-shake, and 5 power-ups (`Wide`, `Multi-Ball`, `Plasma`, `Twin Lasers`, `Shield`). Updated Playwright QA across mobile, tablet, and desktop and expanded suite to **75 unit tests**.
- **v1.11 — Jackbox Audio Pack, Ordbomb, Bluffa Rätt, Shareable Packs, Othello WASM, Ghost Replays & Reconnect E2E:**
  - **Phase 1 (Host Audio & TV Polish):** Extended `soundManager.ts` with a host-only Web Audio API Game Show pack (`tensionTick`, `drumroll`, `revealChime`, `drumrollReveal`, `podiumFanfare`, `cancelShowCues`), synced to global Mute and `prefers-reduced-motion` (`useReducedMotion`, `useHostCountdownTick`).
  - **Phase 2 (New PartyBox Games):** Added **Ordbomb** (Hot Potato word bomb with CSPRNG fuse timer, qualitative `fuseHeat`, SV/EN dictionaries + fallback validation, bomb SFX) and **Bluffa Rätt** (Fibbage-style trivia bluffing with CSPRNG shuffle, unique-lie grouping, truth/fool scoring), plus Tournament Mode MVP awards (**Bomb Survivor**, **Bluff Master**).
  - **Phase 3 (Shareable Custom Theme Packs):** Added compressed URL-hash export/import (`packShare.ts`, `#pack=z1...`) and Redis-backed 6-char CSPRNG share codes with 7-day TTL and strict Zod validation + rate limiting (`POST /api/packs/share`, `GET /api/packs/share/:code`, `POST /api/packs/share/:code/apply`).
  - **Phase 4 (Rust/WASM Othello / Reversi):** Extended `wasm-engine/src/lib.rs` with zero-dependency **Othello AI** (Negamax + Alpha-Beta Pruning, positional/mobility/parity weights, corner ordering), recompiled `party_engine.wasm` (**32 KB**), added `othelloWorker.ts`, `othelloEngine.ts` (TS fallback), and `OthelloGame.tsx` (colorblind-safe markers, local 2P, move hints).
  - **Phase 5 (Ghost Mode / Daily Challenge Replays):** Added `challengeReplay.ts` (prototype-pollution guarded) with best Daily run saving and `?challenge=` friend-share links for **2048** and **Cyber Breaker** (with deterministic seeded brick layouts).
  - **Phase 6 (Load Testing, Reconnect E2E & A11y QA):** Added standalone `scripts/load-test.mjs` (50×8 rooms stress test), `tests/e2e/reconnect.spec.ts` (mid-round drop/reload `sessionToken` recovery for *Draw & Guess* and *Reaction Duel*), and expanded `responsive-qa.spec.ts` with Othello, `Escape`-key modal dismissal, and focus checks. Expanded test suite to **93 JS/TS unit tests**, **7 Rust unit tests**, and **7 Playwright E2E tests** with zero new dependencies.
- **v1.12 — Full QA Audit, Security & Production Hardening:**
  - **Server & Security Fixes:** Fixed `Cache-Control: no-store` middleware ordering so every `/health` and `/api/*` response is non-cached; added server-side `NEED_2_PLAYERS` enforcement for `bomb` and `bluff` in `room:startGame`; added constant-time `verifyHostSession` (`playerId` + `sessionToken`) authentication to all `roomCode`-mutating pack REST endpoints (`POST /api/packs/preset`, `/api/packs/generate`, `/api/packs/share/:code/apply`); fixed Ordbomb so the last surviving player wins when an opponent leaves/is kicked; added qualitative server-driven `bombHeatTimers` (`calm → warm → hot`) without exposing exact fuse timestamps; fixed Reaction Duel all-false-start handling and `ROUND_CLOSED` ack; ensured `clearTimeout` runs in `finally` inside `customPackService.ts`.
  - **Nginx, CSP & PWA Fixes:** Added `'wasm-unsafe-eval'` to CSP (`script-src`) so Rust/WASM AI runs in production Docker/Nginx (and Web Workers); excluded `sw.js`, `registerSW.js`, and `workbox-*.js` from 30-day immutable caching so PWA updates roll out immediately; added explicit `application/wasm` MIME type and repeated security headers in static `location` blocks; generated PNG PWA icons (`icon-192.png`, `icon-512.png`) and iOS `apple-touch-icon`.
  - **UI/UX, Responsive & A11y Polish:** Synced Home PartyBox showcase to a balanced **4×2 grid** with all 8 games (adding **Ordbomb** and **Bluffa Rätt**); changed Pocket Arcade to a balanced **3×3 grid** (9 games, zero orphan cards); fixed tablet filter pill wrapping (`flex-nowrap whitespace-nowrap`); moved achievement toast to the bottom (`bg-slate-900`) so it never overlaps mobile/tablet titles; switched mobile ReactionBar to a symmetrical 4×2 grid; linked `htmlFor`/`id` in `HostRoomModal`; gated `artist` badge unlock to active players; added 12 s timeout to socket `emitAck`.
  - **Tests & Docs Sync:** Updated `scripts/load-test.mjs` to separate expected gameplay rejections from errors (`0` real errors verified across 20×4 rooms), added unit test for `verifyHostSession`, added `tests/e2e/new-games.spec.ts` (**Ordbomb** + **Bluffa Rätt**), and synced `README.md`, `SECURITY.md`, `docs/api.md`, and `docs/architecture.md`. Expanded suite to **94 JS/TS unit tests**, **7 Rust unit tests**, and **9 Playwright E2E tests**.

---

## Project Structure

```text
├── wasm-engine/            # Rust -> WebAssembly (32 KB Alpha-Beta Connect Four & Othello AI)
│   ├── Cargo.toml
│   └── src/lib.rs          # Zero-dependency engine + Rust unit tests
├── client/                 # React 19, TypeScript, Vite, Tailwind 4, PWA, Nginx Dockerfile
│   ├── public/wasm/        # Compiled offline-cached party_engine.wasm
│   └── src/
│       ├── components/     # Header, ErrorBoundary, modals, reactions, achievements, ShareButton
│       ├── data/           # SV & EN Wordle dictionaries
│       ├── games/arcade/   # Cyber Breaker, 2048, Reflex, Word Puzzle, Memory, Connect Four, Othello, Snake, Minesweeper
│       ├── games/party/    # Lobby, Trivia, Imposter, Draw & Guess, Most Likely To, Reaction Duel, Ordbomb, Bluffa Rätt, Connect Four 1v1
│       ├── hooks/          # usePartySocket, useCountdown, useHostCountdownTick, useReducedMotion
│       ├── i18n/           # Type-safe SV / EN translations + LanguageContext
│       ├── types/
│       ├── workers/        # c4Worker.ts & othelloWorker.ts (off-main-thread Rust/WASM AI)
│       └── utils/          # arcadeLogic, advancedGames, breakerEngine, othelloLogic, othelloEngine, wasmEngine, packShare, challengeReplay, dailySeed, shareText, storage, soundManager, speechManager
├── server/                 # Node.js 22, Express 5, Socket.io, Redis adapter, pino, Zod 4
│   └── src/
│       ├── config.ts       # Fail-fast Zod env & secret validation
│       ├── data/           # SV & EN trivia banks, word lists, prompts, bombData, bluffPrompts & local themePacks
│       ├── services/       # triviaService, contentRotation, contentPackService, customPackService (incl. share codes)
│       └── socketHandlers/ # Real-time game engine & distributed-ready rate limiter
├── infra/                  # Terraform AWS VPC, SGs, EC2, ALB TLS, SSM Secrets, CloudWatch, Caddyfile
├── scripts/                # security-check.mjs, load-test.mjs & sync-ssm-env.sh
├── docs/                   # architecture.md, api.md, content-updates.md, content-feed.json & screenshots/
├── tests/e2e/              # Playwright dual-context sync, reconnect recovery & responsive QA tests
├── .github/                # CI (5 jobs incl. Rust WASM & Playwright), CD (AWS OIDC) & Dependabot
├── render.yaml             # One-click Render Blueprint (Redis + Server + Static Client)
├── docker-compose.yml      # Local stack (client, server, redis)
├── docker-compose.prod.yml # Production HTTPS/TLS overlay (Caddy + Redis auth)
└── SECURITY.md             # Security controls & pre-push checklist
```
