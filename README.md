# PartyArcade

**Real-time multiplayer party hub & offline-first arcade platform** — engineered with Socket.io, Redis-backed horizontal scaling, Rust/WebAssembly, AWS Terraform IaC, automated security scanning, and full E2E QA across mobile, tablet, and desktop.

[![CI](https://img.shields.io/github/actions/workflow/status/Chrisztopher-dot/PartyArcade/ci.yml?branch=main&label=CI)](https://github.com/Chrisztopher-dot/PartyArcade/actions)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-5.3-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Redis](https://img.shields.io/badge/Redis-8-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Rust WASM](https://img.shields.io/badge/Rust%20%2B%20WASM-32%20KB%20AI-DEA584?logo=rust&logoColor=black)](wasm-engine/)
[![Terraform](https://img.shields.io/badge/Terraform-AWS-7B42BC?logo=terraform&logoColor=white)](infra/)
[![Security Audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-84cc16)](SECURITY.md)

[**Architecture**](./docs/architecture.md) · [**API Docs**](./docs/api.md) · [**Content Updates**](./docs/content-updates.md) · [**Security**](./SECURITY.md) · [**Changelog**](./CHANGELOG.md)

> *Tip: To test multiplayer solo, open a room in one tab and join with the 4-letter code in an incognito window.*

| Home & Dual Modes | Cyber Breaker (60 FPS Canvas) | PartyBox Lobby (QR + Tournament) | Connect Four (Rust + WASM AI) | Mobile Word Puzzle (SV) |
| :---: | :---: | :---: | :---: | :---: |
| ![PartyArcade Home](docs/screenshots/home-desktop.png) | ![Cyber Breaker](docs/screenshots/cyber-breaker.png) | ![PartyBox Lobby](docs/screenshots/partybox-lobby.png) | ![Connect Four Rust WASM](docs/screenshots/connect-four-wasm.png) | ![Mobile Word Puzzle](docs/screenshots/mobile-word-puzzle.png) |

---

## Highlights & Engineering Decisions

- **Off-Main-Thread AI (`Rust → WASM`):** Connect Four and Othello AIs run in a single zero-dependency, zero-`unsafe` **32 KB** WebAssembly module compiled from Rust (Edition 2024) inside dedicated Web Workers (`c4Worker.ts`, `othelloWorker.ts`) with 8s crash/timeout recovery, stale-move cancellation, and TypeScript fallback — keeping the UI at 60 FPS and working fully offline via PWA precaching.
- **Horizontal Scaling & Atomic State (`Redis 8`):** Multi-instance Socket.io sync via Redis adapter, per-room async mutex (`withRoomLock`), atomic `SET NX` room/share allocation, non-blocking `SCAN` operations, atomic Redis lists (`draw:strokes:<CODE>`) eliminating canvas race conditions, O(1) `draw:undo`, 7-day anti-repetition rotation, and distributed-ready `INCR`/`PEXPIRE` rate limiting.
- **Defense in Depth:** Cryptographic 192-bit `sessionToken` verified with `crypto.timingSafeEqual` for hijack-resistant reconnects and header-authenticated (`Authorization: Bearer` + `X-Player-Id`) pack REST endpoints (`verifyHostSession`), Socket.io WebSocket `allowRequest` origin enforcement, per-IP + per-socket rate limiting & connection caps, opaque Bluff option IDs (`opt-*`) & role-scoped `customWords` projection, Zod fail-fast env/payload validation with BiDi stripping, strict CSP (**zero `'unsafe-inline'` scripts**, `'wasm-unsafe-eval'` strictly for local WASM) on non-root `nginx/nginx-unprivileged` + matching Render headers, outbound SSRF/private-IP guards with `redirect: 'error'` and streaming response byte caps, configurable `TRUST_PROXY_HOPS`, non-immutable PWA `sw.js`, `Cache-Control: no-store` on dynamic API/health routes, secret scanning (`.gitleaks.toml` + `security:check`), and zero-secret Terraform state via AWS SSM Parameter Store.
- **Production-Ready Infrastructure (`AWS / Terraform`):** VPC with public/private subnets, least-privilege Security Groups (EC2 closed to public 80/443 when ALB TLS is enabled; explicit egress rules), hardened EC2 (IMDSv2, encrypted gp3, SHA-256 verified Docker Compose bootstrap, SSM Session Manager), optional ALB post-quantum TLS 1.3 (`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`) / Caddy automatic HTTPS overlay, CloudWatch alarms, and environment-gated keyless AWS OIDC CD.
- **Zero-Cost Media & Optional Observability:** Native Web Audio API synthesizer (`soundManager.ts`, including host-only TV Game Show cues) and browser Web Speech API (`speechManager.ts`) for Host/TV mode — plus optional zero-dependency Sentry envelope reporting (`SENTRY_DSN` / `VITE_SENTRY_DSN`) with PII/token/room-code scrubbing.

---

## Games Included

### PartyBox (8 Real-Time Multiplayer Games · `EN` default / `SV`)
4-letter room codes, QR join (`/?room=XXXX`), dual-screen **Host/TV mode**, **Spectator mode** with live emoji reactions, **Tournament Mode** with MVP awards, **Shareable Theme Packs** (`#pack=z1...` URL hashes or 6-char Redis codes, auto-cleared on room language switch), built-in local presets, and optional LLM pack generation (`LLM_API_KEY`).

| Game | Players | Highlights |
| :--- | :---: | :--- |
| **Quick Quiz (Trivia)** | 1+ | Configurable timer (`10–30s`), rolling OpenTDB pool (150 Qs cached) + local EN/SV bank + remote feed |
| **Imposter** | 3+ | 1 or 2 imposters (5+), role reveal, discussion timer, first-speaker prompt & secret voting |
| **Draw & Guess** | 2+ | Normalized Canvas with live stroke preview, flood fill, eraser, O(1) Undo, letter hints & spoiler-free feed |
| **Most Likely To** | 2+ | Simultaneous secret voting ("Vem i rummet?") with animated bar breakdown & consensus bonus |
| **Reaction Duel** | 1+ | CSPRNG delay (`2–5s`), latency-adjusted ms scoring, false-start traps across 5 fast rounds |
| **Word Bomb** *(SV: Ordbomb)* | 2+ | Hot Potato word bomb with secret server-only fuse, escalating `fuseHeat` ticks & EN/SV dictionary + fallback |
| **Bluff It** *(SV: Bluffa Rätt)* | 2+ | Fibbage-style bluffing with CSPRNG shuffle, unique-lie grouping & truth/fool scoring |
| **Connect Four 1v1** | 2 | Server-authoritative online Connect Four with win-line highlight & spectator support |

### Pocket Arcade (9 Offline-First Singleplayer Games · PWA)
1. **Cyber Breaker** — 60 FPS HiDPI Canvas neon brick-breaker, 5 procedural levels, Daily Seed, Ghost Target (`?challenge=`), and 5 power-ups
2. **2048** — Arrow/WASD/swipe, 1-step Undo, Daily Seed, Ghost Mode (`?challenge=`) & emoji share
3. **Reflex Rush** — 30-second accelerating target rush with combo multipliers & accuracy stats
4. **Word Puzzle** — 6 tries, separate **SV (`Å`/`Ä`/`Ö`)** and **EN** dictionaries, anti-repetition Free Play & Daily streaks
5. **Memory Match** — 16-card neon pair game with Daily seeded deck & move counter
6. **Connect Four** — Rust/WASM Alpha-Beta AI (Easy 2 / Medium 4 / Hard 6 plies) in a Web Worker + local 2P & Online 1v1 launcher
7. **Othello / Reversi** — Rust/WASM Negamax Alpha-Beta AI in a Web Worker, move hints with flip counts, colorblind-safe markers & local 2P
8. **Neon Snake** — Accelerating snake with wrap/walls toggle, swipe, WASD, arrows & mobile D-pad
9. **Minesweeper** — First-click-safe flood fill, `8×8` & `10×10` boards & mobile flag mode

---

## Repository Map

| Domain | Path | Key Contents |
| :--- | :--- | :--- |
| **Cloud & IaC** | `infra/`, `.github/workflows/`, `render.yaml` | Terraform AWS VPC/SGs/EC2/ALB/SSM, CloudWatch, Caddy TLS, CI (5 jobs) & OIDC CD |
| **Backend & Sync** | `server/src/` | Express 5, Socket.io game engine, Redis adapter, Zod 4 validation, pino redaction, theme/share packs |
| **Rust / WASM** | `wasm-engine/` | Zero-dependency Connect Four & Othello Alpha-Beta AI engines + Rust unit tests |
| **Frontend & PWA** | `client/src/` | React 19, Tailwind 4, 60 FPS Canvas games, Web Workers, EN (default) / SV i18n, PNG+SVG PWA icons |
| **Security & QA** | `SECURITY.md`, `scripts/`, `tests/e2e/` | Secret scanning, SSM env sync, load tester, Playwright sync, reconnect & responsive E2E suites |
| **Documentation** | `docs/`, `CHANGELOG.md` | Architecture guide, full REST & Socket.io contract, content feeds, screenshots & release history |

---

## Architecture Overview

```mermaid
flowchart LR
    Client["React 19 + Vite PWA\n(TV Host / Mobile / Rust WASM)"]
    Wasm["Rust -> WebAssembly\n(Connect Four & Othello AI)"]
    Edge["HTTPS/TLS Edge\n(Caddy or AWS ALB TLS 1.3)"]
    Nginx["Non-Root Nginx Proxy\n(Static + Strict CSP + /api + WS)"]
    Server["Node.js 26 + Express 5\nSocket.io Server"]
    Redis[("Redis 8\nRooms, Adapter, Cache & Rotation")]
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

---

## Quick Start

```bash
# Local development (automatic in-memory fallback if Redis isn't running)
cp .env.example .env
npm install
npm run dev
# Client: http://localhost:5173 · Server & Health: http://localhost:3001/health

# Production-like local stack (Nginx + Node 26 + Redis 8)
docker compose up --build
# App & Health: http://localhost:8080

# Public production overlay (automatic Let's Encrypt HTTPS via Caddy + Redis auth)
DOMAIN=partyarcade.example.com \
REDIS_PASSWORD=$(openssl rand -hex 24) \
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

---

## Testing & Quality

```bash
npm run security:check                                                     # Secret scan, VITE_* leak guard & .gitignore check
npm run lint                                                               # ESLint (client, server, e2e)
npm run typecheck                                                          # TypeScript strict typecheck
npm test                                                                   # Vitest 5 unit tests (107 tests)
cargo test --manifest-path wasm-engine/Cargo.toml                          # Rust AI unit tests (7 tests)
npm run build                                                              # Production build (server + client PWA)
npm run test:e2e                                                           # Playwright E2E (sync, Word Bomb/Bluff It, reconnect & responsive QA — 9 tests)
node scripts/load-test.mjs --url http://localhost:3001 --rooms 50 --players 8  # Stress test (50×8 rooms)
```

---

## Infrastructure as Code (AWS / Terraform)

The [infra/](infra/) directory provisions a least-privilege VPC (public + private subnets), Security Groups, hardened Amazon Linux 2023 EC2 host (IMDSv2, encrypted gp3, SSM Session Manager), **AWS SSM Parameter Store** ([infra/secrets.tf](infra/secrets.tf)) synced to `.env` via [scripts/sync-ssm-env.sh](scripts/sync-ssm-env.sh), optional **AWS ALB with TLS 1.3** ([infra/alb_tls.tf](infra/alb_tls.tf)), and **CloudWatch** logs & alarms.

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
terraform init -backend=false
terraform fmt -check -recursive
terraform validate
```

---

<details>
<summary><strong>Recent Releases (v1.10 – v1.14)</strong></summary>

- **v1.14:** Full QA audit, bugfix pass, white-box security hardening & stack refresh — upgraded to TypeScript 6.0, Node 26 LTS, Redis 8, Rust Edition 2024 (zero-`unsafe` atomic WASM engine), and AWS ALB PQ TLS 1.3 (`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`); fixed 50+ backend/frontend/UI/a11y bugs (incl. React StrictMode double-scoring in 2048 & Snake, per-room async mutex, opaque Bluff option IDs, Draw active-stroke preservation & 4× faster flood fill, WAI-ARIA gridcell hierarchy); hardened WebSocket origin enforcement (`allowRequest`), per-IP rate limiting & connection caps, host-authenticated `POST /api/packs/generate` & `/share` via `Authorization: Bearer` headers + daily LLM cap, `customWords` secret projection, outbound SSRF/redirect/byte-cap guards, deep Sentry scrubbing, strict zero-`'unsafe-inline'` CSP on non-root `nginx/nginx-unprivileged`, Render security headers, strict ALB-only EC2 ingress, SHA-256 verified Compose install, and environment-gated OIDC CD (**107** JS/TS, **7** Rust, **9** E2E tests, **0** audit vulnerabilities).
- **v1.13:** Full **EN (default) / SV** localization audit & hardening — English set as application/schema/HTML default, localized game names (**Word Bomb** / **Bluff It**), localized share text, error boundary, points/votes units & ARIA labels across all games, auto-clearing custom trivia/word packs on room language switch (`clearRoomCustomPacks`), and cleaned Word Puzzle (`wordleWords.ts`) & theme pack (`themePacks.ts`) word lists.
- **v1.12:** Full QA audit, security scan & hardening — `Cache-Control: no-store` route ordering, `bomb`/`bluff` min-player guards, `verifyHostSession` auth on pack REST endpoints, Ordbomb survivor win fix + live `fuseHeat` timers, Nginx `'wasm-unsafe-eval'` CSP + non-immutable `sw.js`, PNG PWA icons, matching twin-panel **PartyBox (4×2)** & **Pocket Arcade (3×3)** home showcase with feature chips & compact neon badges, bottom achievement toast, symmetrical mobile `ReactionBar`, load-test rejection separation, 2 new E2E specs (**94** JS/TS, **7** Rust, **9** E2E), updated `home-desktop.png`, and clean `npm audit` (**0 vulnerabilities** across all deps) + static security scan.
- **v1.11:** Host-only Game Show audio pack, **Ordbomb**, **Bluffa Rätt**, shareable custom packs (URL hash + 6-char Redis codes), **Othello Rust/WASM AI** (32 KB combined engine), Ghost Mode `?challenge=` replays, load test script, and mid-round reconnect E2E tests.
- **v1.10:** Symmetrical hub redesign with category filters and **Cyber Breaker** (60 FPS HiDPI Canvas, 5 levels, 5 power-ups).

See the complete version history in [CHANGELOG.md](CHANGELOG.md).

</details>
