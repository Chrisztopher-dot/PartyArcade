# PartyArcade — Architecture Guide

This document details the core engineering mechanisms behind **PartyArcade**: room state persistence in Redis, session reconnects, live Trivia API caching & fallback, and low-latency Draw & Guess stroke synchronization.

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Clients
        TV["Host / TV Screen (React)"]
        Mobile["Player Phones (Controllers)"]
        Spec["Spectators"]
    end

    Nginx["Nginx Reverse Proxy\n(Static PWA + WS Upgrade)"]
    Server["Node.js + Express\nSocket.io Server"]
    Redis[("Redis 7\nState + Adapter + Cache")]
    Trivia["Open Trivia DB API\n(EN Questions)"]
    CW["AWS CloudWatch\n(Logs & Alarms)"]

    TV <-->|"HTTPS / WSS"| Nginx
    Mobile <-->|"HTTPS / WSS"| Nginx
    Spec <-->|"HTTPS / WSS"| Nginx
    Nginx <-->|"HTTP / WS"| Server
    Server <-->|"Pub/Sub & JSON TTL"| Redis
    Server -->|"HTTPS + Zod"| Trivia
    Server -->|"Structured pino JSON"| CW
```

## 2. Redis Room State & Automatic Fallback

Active rooms are stored under `room:<CODE>` as serialized JSON with a sliding TTL (`ROOM_TTL_SECONDS`, default 7200s):

- **Horizontal scaling:** When `REDIS_URL` is reachable, the server attaches `@socket.io/redis-adapter` using dedicated `pubClient` and `subClient` connections so room broadcasts work across multiple server replicas.
- **Role-scoped snapshots:** `roomManager.toPublicRoomState(room, viewerPlayerId)` projects a sanitized view per recipient. This guarantees the Imposter never receives the secret word, the TV screen hides secrets until reveal, and Trivia `correctIndex` is omitted during the question stage.
- **Graceful dev fallback:** If Redis is offline locally, `redisStore` automatically logs a warning and falls back to an in-memory `Map` with periodic TTL expiration cleanup.

## 3. Session Reconnect Flow

Reloading a mobile browser mid-game must not kick a player or wipe their score:

```mermaid
sequenceDiagram
    participant Client
    participant Session as sessionStorage
    participant Server as Socket.io Server
    participant Redis

    Client->>Server: room:join { roomCode, playerName }
    Server->>Redis: Save player { id (UUID), sessionToken, score, connected: true }
    Server-->>Client: ack { roomCode, playerId, sessionToken, state }
    Client->>Session: Store roomCode, playerId & sessionToken

    Note over Client,Server: Network drop or page reload
    Client->>Server: disconnect
    Server->>Redis: Set player.connected = false (keep seat & score)

    Client->>Server: Socket reconnects
    Client->>Session: Read roomCode, playerId & sessionToken
    Client->>Server: room:reconnect { roomCode, playerId, sessionToken }
    Server->>Redis: Verify token (timingSafeEqual), rebind socketId & connected = true
    Server-->>Client: ack + full personalized room:state
```

## 4. Trivia API Caching & Fallback Pipeline

`server/src/services/triviaService.ts` implements a resilient read-through pipeline:

1. **Swedish rooms (`sv`):** Always served immediately from the curated local Swedish bank (36+ questions, including culture and language questions).
2. **English rooms (`en`) — Cache check:** Looks up `trivia:en:<category>:<difficulty>:<amount>` in Redis/memory cache. On cache hit, returns shuffled questions tagged `source: "cache"`.
3. **External fetch + Zod validation:** Queries `TRIVIA_API_URL` (Open Trivia DB) with a 3.5s `AbortController` timeout. Validates payload structure strictly via `OpenTdbResponseSchema` and decodes HTML entities before caching with `TRIVIA_CACHE_TTL_SECONDS`.
4. **Automatic fallback:** On timeout, HTTP error, rate limit, or invalid schema, logs a structured warning via `pino` and transparently falls back to the local English bank (`source: "local"`).

## 5. Draw & Guess Stroke Sync

To keep canvas drawing smooth across mismatched phone and TV aspect ratios:

- **Normalized coordinates:** Every pointer point is normalized to `[0, 1]` relative to canvas width/height before transmission.
- **Chunking & throttling:** Long strokes are chunked to stay below the Zod limit (`200` points per stroke) and throttled at `45 strokes / sec` per socket by `SocketRateLimiter`.
- **Dual delivery:** New strokes are broadcast immediately via `socket.to(roomCode).emit('draw:stroke', stroke)` for minimal latency *and* appended atomically to a Redis list (`draw:strokes:<CODE>`, capped at 300 strokes) so reconnecting or late-joining spectators see the full drawing without read-modify-write races. Live segments stream via ephemeral `draw:preview` and `draw:undo` pops in O(1).
- **Spoiler protection:** Correct guesses are stored with `text: "✓"` in the public feed so other players cannot read the answer.

## 6. Offline Pocket Arcade & Daily Seed

- `vite-plugin-pwa` caches static assets for offline play via Workbox.
- `client/src/utils/dailySeed.ts` hashes the current UTC date (`YYYY-MM-DD`) using FNV-1a and feeds a deterministic Mulberry32 PRNG so every player gets the same daily Word Puzzle word and 2048 starting board without a backend round-trip.
