# PartyArcade — API & Socket.io Contract

All `/health` and `/api/*` responses include `Cache-Control: no-store` (registered prior to route handlers) and strict security headers via `helmet`.

## REST Endpoints

| Method | Path | Rate Limit | Auth | Description |
|--------|------|------------|------|-------------|
| `GET` | `/health` | None | None | Returns server status, uptime, and Redis connection status (`mode`, `connected` in dev; `connected` only in prod). |
| `GET` | `/api/trivia` | 60 req/min | None | Query params: `lang` (`sv`/`en`), `amount` (1–20), `category`, `difficulty`. Returns `{ language, source, count, questions }`. |
| `GET` | `/api/content/status` | 60 req/min | None | Returns current pool sizes (`triviaPool`, `imposterWords`, `drawWords` per language), `llmConfigured`, and remote content pack status. |
| `GET` | `/api/packs/presets` | 60 req/min | None | Query params: `lang` (`sv`/`en`). Lists built-in local example theme packs (zero API keys required). |
| `POST` | `/api/packs/preset` | 60 req/min | Host auth if `roomCode` set | Loads a local theme pack preset; when `roomCode` is provided, requires host `Authorization: Bearer <sessionToken>` + `X-Player-Id`. |
| `POST` | `/api/packs/generate` | 5 req / 15 min + daily cap | Host auth (required) | Optional LLM-powered themed pack generator (`LLM_API_KEY`); requires active `roomCode` + matching host session. |
| `POST` | `/api/packs/share` | 20 req / 10 min | Host auth (required) | Stores a Zod-validated custom pack under a 6-char CSPRNG share code in Redis (7-day TTL); requires active `roomCode` + matching host session. |
| `GET` | `/api/packs/share/:code` | 60 req/min | None | Retrieves a stored shared pack by 6-char code. |
| `POST` | `/api/packs/share/:code/apply` | 60 req/min | Host auth (required) | Applies a shared pack to `roomCode`; requires matching host `Authorization: Bearer <sessionToken>` + `X-Player-Id`. |
| `GET` | `/api/rooms/:code` | 60 req/min | None | Public room summary for join previews (`exists`, `phase`, `language`, `selectedGame`, `activePlayers`, `maxPlayers`, `willSpectate`). |

## Socket.io Events

All client-to-server payloads are validated with **Zod** (`server/src/schemas.ts`), rate-limited, and sanitized before persistence. `maxHttpBufferSize` is capped at `100 KB`.

### Client → Server

| Event | Payload | Ack / Behavior |
|-------|---------|----------------|
| `room:create` | `{ playerName, avatar?, language, hostIsPlayer, selectedGame }` | Creates room with 4-char code; returns `{ ok, roomCode, playerId, sessionToken, state }`. |
| `room:join` | `{ roomCode, playerName, avatar?, asSpectator? }` | Joins room as player or spectator; returns private `sessionToken`. |
| `room:reconnect` | `{ roomCode, playerId, sessionToken }` | Constant-time token verification (`timingSafeEqual`) before reattaching session. |
| `room:updateSettings` | `{ roomCode, language?, selectedGame?, tournamentMode?, triviaCategory?, triviaDifficulty?, triviaRounds?, triviaSeconds?, imposterDiscussSeconds?, imposterCount?, drawRoundsPerPlayer?, drawSeconds?, likelyRounds?, bluffRounds?, customWords? }` | Host only. Broadcasts updated lobby state. |
| `room:startGame` | `{ roomCode, game? }` | Host only. Enforces minimum players: 1 (`trivia`, `duel`), 2 (`draw`, `likely`, `c4`, `bomb`, `bluff`), 3 (`imposter`). |
| `room:skipRound` | `{ roomCode }` | Host only. Advances current timed game stage cleanly. |
| `room:kick` | `{ roomCode, targetPlayerId }` | Host only. Removes player, emits `room:kicked`, and advances round if needed. |
| `room:returnToLobby` | `{ roomCode }` | Host only. Clears active timers (incl. draw hints & bomb heat) and returns room to lobby. |
| `room:leave` | `{ roomCode }` | Removes player cleanly, migrates host if needed, advances active round if needed, and deletes empty rooms. |
| `trivia:answer` | `{ roomCode, optionIndex (0–3) }` | Locks player answer and awards speed-weighted score (`500–1000`). |
| `imposter:startVoting` | `{ roomCode }` | Host forces vote; players toggle ready-to-vote (majority triggers vote). |
| `imposter:vote` | `{ roomCode, targetPlayerId }` | Casts elimination vote; round resolves when all connected players vote. |
| `likely:vote` | `{ roomCode, targetPlayerId }` | Casts secret vote in Most Likely To; reveals when all connected players vote. |
| `duel:tap` | `{ roomCode, clientElapsedMs? }` | Records false start (`wait`) or latency-adjusted reaction ms (`go`). Ends early if all players false-start; acks `ROUND_CLOSED` otherwise. |
| `c4:move` | `{ roomCode, col (0–6) }` | Server-authoritative online 1v1 Connect Four move. |
| `bomb:submit` | `{ roomCode, word }` | Active bomb holder only. Validates combo + dictionary/fallback heuristic, passes bomb, trims fuse safely, and triggers qualitative heat updates. |
| `bluff:submit` | `{ roomCode, text }` | Submits fake answer (rejects exact truth match via `MATCHES_TRUTH`). |
| `bluff:vote` | `{ roomCode, optionId }` | Votes for truth (blocks voting for own bluff via `CANT_VOTE_OWN`). |
| `draw:preview` | `{ roomCode, from, to, color, size, tool }` | Drawer only. Ephemeral live stroke segment preview (throttled 60/s). |
| `draw:stroke` | `{ roomCode, stroke }` | Drawer only. Normalized `[0,1]` points (incl. `pen`, `eraser`, `fill`), appended atomically to Redis list `draw:strokes:<CODE>` (throttled 45/s). |
| `draw:undo` | `{ roomCode }` | Drawer only. O(1) pops last stroke from Redis list and relays `draw:undo` delta (throttled 12/2s). |
| `draw:clear` | `{ roomCode }` | Drawer only. Clears Redis stroke list and shared canvas. |
| `draw:guess` | `{ roomCode, text }` | Non-drawers. Exact match awards points to both guesser & drawer. |
| `reaction:send` | `{ roomCode, emoji }` | Players & spectators. Throttled (5/2s). |

### Server → Client

| Event | Description |
|-------|-------------|
| `room:state` | Personalized `PublicRoomState` snapshot (role secrets, `correctIndex`, exact bomb `fuseEndsAt`, `socketId`, and `sessionToken` stripped). |
| `room:kicked` | Sent strictly to a player removed via `room:kick`. |
| `draw:preview` | Live stroke segment preview relayed to other clients in the room. |
| `draw:stroke` | Real-time stroke delta relayed to other clients in the room. |
| `draw:undo` | Removes `{ strokeId }` from all canvases in the room. |
| `draw:clear` | Clears canvas on all clients in the room. |
| `reaction:new` | Floating emoji payload `{ id, emoji, playerName, isSpectator, x }`. |
