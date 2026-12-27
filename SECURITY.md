# Security Policy — PartyArcade

## Built-in Security Controls
- **No hardcoded secrets:** All runtime configuration uses environment variables documented in `.env.example`. Never commit `.env`, `*.tfvars`, `*.tfstate`, or private keys.
- **Session Hijack Protection:** Each player receives a cryptographic 192-bit `sessionToken` strictly in the private `room:create` / `room:join` ack. It is never broadcast in `room:state`, is verified via constant-time comparison (`crypto.timingSafeEqual`) during `room:reconnect`, and old sockets are evicted from rooms on reconnect.
- **Role-Scoped State Projection:** The server strips restricted fields (Imposter secret word — including for spectators, Trivia `correctIndex`, Bluff truth/authors with opaque randomized `opt-*` option IDs, Ordbomb exact `fuseEndsAt`, `settings.customWords` for non-hosts & during gameplay, `socketId`, and `sessionToken`) before broadcasting snapshots.
- **Input Validation & Sanitization:** All REST queries, external Trivia/Feed/LLM responses, and Socket.io payloads are validated with **Zod** and sanitized against ASCII control characters and Unicode BiDi spoofing characters. Client progress backup imports enforce a strict key allowlist and runtime shape validation.
- **SSRF, Origin & Payload Guards:** External HTTP fetches enforce HTTPS, block loopback/RFC1918/link-local/metadata IP literals in production, set `redirect: 'error'`, and read responses through bounded streaming byte caps (256–512 KB). Socket.io enforces `CORS_ORIGIN` on WebSocket upgrade handshakes via `allowRequest` and caps `maxHttpBufferSize` at `100 KB`.
- **Rate Limiting, Flood & Quota Protection:** Configurable `TRUST_PROXY_HOPS` ensures accurate client IP resolution behind Nginx/Caddy/ALB; `express-rate-limit` + a global daily LLM budget cap protect REST endpoints; per-socket **and** per-IP rate limiting, per-IP concurrent WebSocket caps, a 500 active-room ceiling, bounded in-memory fallback Maps, and Draw flood-fill rate/round caps protect WebSockets.
- **HTTP & CSP Hardening:** `helmet` (API) with `Cache-Control: no-store` on `/health` and `/api/*` and scrubbed `pino-http` URLs; non-root `nginx/nginx-unprivileged` (client) with strict CSP (**zero `'unsafe-inline'` in `script-src`**, `'wasm-unsafe-eval'` strictly for local WASM, `object-src 'none'`, `frame-ancestors 'self'`), conditional HTTPS HSTS, non-immutable `sw.js`, `server_tokens off`, and dotfile blocking; matching security headers in `render.yaml`.
- **Host Authorization on Pack REST Endpoints:** `POST /api/packs/generate`, `POST /api/packs/share`, `POST /api/packs/share/:code/apply`, and room-scoped `POST /api/packs/preset` require and verify the host's `playerId` + `sessionToken` in constant time (`verifyHostSession`) via `Authorization: Bearer` + `X-Player-Id` headers.
- **Optional Privacy-First Telemetry (Sentry):** `SENTRY_DSN` and `VITE_SENTRY_DSN` are strictly optional (disabled when empty). Outbound envelopes scrub JSON/quoted secrets, `sessionToken`, room codes, API keys, Redis URLs, cookies, and auth headers, truncate nested `extra` objects beyond depth 3, and forbid HTTP redirects.
- **Container Hardening:** `.dockerignore` prevents secrets from entering images; strict `npm ci` (no `|| npm install` fallback); non-root `node` and `nginx/nginx-unprivileged` containers with `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`; Redis isolated on the internal Docker network with dangerous commands disabled (`FLUSHALL`, `FLUSHDB`, `CONFIG`, `DEBUG`, `MODULE`, `SLAVEOF`, `REPLICAOF`, `EVAL`, `EVALSHA`).
- **AWS / Terraform & CI/CD Hardening:** IMDSv2 enforced (`http_put_response_hop_limit = 1`), encrypted gp3 root volume, least-privilege Security Groups (EC2 ports 80/443 closed to `0.0.0.0/0` when `enable_alb_tls = true` and restricted strictly to `alb_sg`; explicit egress rules), SHA-256 verified Docker Compose install in `user_data`, keyless access via SSM Session Manager & AWS SSM Parameter Store (`SecureString`), ALB TLS 1.3 PQ policy with deletion protection in prod, Caddy Let's Encrypt overlay, `REQUIRE_REDIS_TLS=true` (`rediss://`) guard, and environment-gated GitHub Actions CD via AWS OIDC (`.github/workflows/cd.yml`). Note: multi-node horizontal scaling requires sticky sessions (enabled via ALB `lb_cookie`).

## Before Pushing to Git (Checklist)
1. Run `npm run security:check` to verify no secrets exist and `.gitignore` is intact.
2. Confirm `git status` does **not** include `.env`, `infra/terraform.tfvars`, `*.tfstate`, or `infra/.terraform/`.
3. Optional — enable a local git pre-commit hook:
   ```bash
   ln -sf ../../scripts/security-check.mjs .git/hooks/pre-commit && chmod +x scripts/security-check.mjs
   ```
   *(Or run `npm run security:check` manually from your shell hook.)*
4. Never commit real API keys into GitHub Actions workflows — store them in **GitHub Actions Secrets** or **AWS SSM Parameter Store / Secrets Manager**.

## Reporting a Vulnerability
Please report security issues privately by contacting the repository owner rather than opening a public issue.
