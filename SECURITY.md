# Security Policy — PartyArcade

## Built-in Security Controls
- **No hardcoded secrets:** All runtime configuration uses environment variables documented in `.env.example`. Never commit `.env`, `*.tfvars`, `*.tfstate`, or private keys.
- **Session Hijack Protection:** Each player receives a cryptographic 192-bit `sessionToken` strictly in the private `room:create` / `room:join` ack. It is never broadcast in `room:state` and is verified via constant-time comparison (`crypto.timingSafeEqual`) during `room:reconnect`.
- **Role-Scoped State Projection:** The server strips restricted fields (Imposter word, Trivia `correctIndex`, `socketId`, `sessionToken`) before broadcasting snapshots.
- **Input Validation & Sanitization:** All REST queries, external Trivia API responses, and Socket.io payloads are validated with **Zod** and sanitized against control characters.
- **SSRF & Payload Guards:** External trivia fetches enforce HTTPS (localhost HTTP allowed in dev only) with a 3.5s timeout. Socket.io `maxHttpBufferSize` is capped at `100 KB`.
- **Rate Limiting & Throttling:** `express-rate-limit` protects REST endpoints; per-socket sliding-window throttling protects all mutating Socket.io events.
- **HTTP Hardening:** `helmet` (API) with `Cache-Control: no-store` applied before all `/health` and `/api/*` routes, Nginx security headers + CSP (`'wasm-unsafe-eval'` strictly for the local Rust/WASM AI engine, repeated across static asset blocks) + non-immutable `sw.js` + `server_tokens off` + dotfile blocking (client), and `x-powered-by` disabled.
- **Host Authorization on Pack REST Endpoints:** Whenever `POST /api/packs/preset`, `POST /api/packs/generate`, or `POST /api/packs/share/:code/apply` receives a `roomCode`, the server requires and verifies the host's `playerId` + `sessionToken` in constant time (`verifyHostSession`).
- **Optional Privacy-First Telemetry (Sentry):** `SENTRY_DSN` and `VITE_SENTRY_DSN` are strictly optional (disabled when empty). Note that `VITE_SENTRY_DSN` is intentionally permitted by `npm run security:check` because a Sentry DSN is a public ingest URL — auth tokens (`SENTRY_AUTH_TOKEN`, `VITE_*_TOKEN`, `VITE_*_KEY`) remain strictly forbidden. Outbound envelopes scrub `sessionToken`, room codes (`/api/rooms/[ROOM]`, `?room=[ROOM]`), API keys, Redis URLs, cookies, and auth headers, and Nginx CSP allows only `https://*.ingest*.sentry.io` in `connect-src`.
- **Container Hardening:** `.dockerignore` prevents secrets from entering images; containers run with `no-new-privileges:true`, `cap_drop: [ALL]` on the Node server, read-only filesystem, non-root `node` user, and Redis isolated on the internal Docker network.
- **AWS / Terraform Hardening:** IMDSv2 enforced (`http_put_response_hop_limit = 1`), encrypted gp3 root volume, least-privilege Security Groups, keyless access via SSM Session Manager, AWS SSM Parameter Store (`SecureString`, `ignore_changes = [value]` in `infra/secrets.tf`), optional ALB TLS 1.3 (`infra/alb_tls.tf`), Caddy Let's Encrypt overlay (`docker-compose.prod.yml`), `REQUIRE_REDIS_TLS=true` (`rediss://`) guard, and keyless GitHub Actions CD via AWS OIDC (`.github/workflows/cd.yml`).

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
