# PartyArcade — API & Socket.io Contract

## REST Endpoints

| Method | Path | Rate Limit | Description |
|--------|------|------------|-------------|
| `GET` | `/health` | None | Returns server status, uptime, Redis connection status (`mode`, `connected`), and active room count. Used by Docker Compose & monitoring. |
| `GET` | `/api/trivia` | 60 req/min | Query params: `lang` (`sv`/`en`), `amount` (1–20), `category`, `difficulty`. Returns `{ language, source, count, questions }`. |
| `GET` | `/api/content/status` | 60 req/min | Returns current pool sizes (`triviaPool`, `imposterWords`, `drawWords` per language) and remote content pack status. |
| `GET` | `/api/rooms/:code` | 60 req/min | Public room summary for join previews (`exists`, `phase`, `language`, `activePlayers`, `willSpectate`). |

## Socket.io Events

All client-to-server payloads are validated with **Zod** (`server/src/schemas.ts`) and sanitized before persistence.

### Client → Server

| Event | Payload | Ack / Behavior |
|-------|---------|----------------|
| `room:create` | `{ playerName, avatar?, language, hostIsPlayer, selectedGame }` | Creates room with 4-char code; returns `{ ok, roomCode, playerId, sessionToken, state }`. |
| `room:join` | `{ roomCode, playerName, avatar?, asSpectator? }` | Joins room as player or spectator; returns private `sessionToken`. |
| `room:reconnect` | `{ roomCode, playerId, sessionToken }` | Constant-time token verification (`timingSafeEqual`) before reattaching session. |
| `room:updateSettings` | `{ roomCode, language?, selectedGame?, triviaCategory?, triviaDifficulty?, triviaRounds? }` | Host only. Broadcasts updated lobby state. |
| `room:startGame` | `{ roomCode, game? }` | Host only. Enforces minimum player counts per game. |
| `room:returnToLobby` | `{ roomCode }` | Host only. Clears active timers and returns room to lobby. |
| `room:leave` | `{ roomCode }` | Removes player cleanly, migrates host if needed, and deletes empty rooms. |
| `trivia:answer` | `{ roomCode, optionIndex (0–3) }` | Locks player answer and awards speed-weighted score (`500–1000`). |
| `imposter:startVoting` | `{ roomCode }` | Host forces vote; players toggle ready-to-vote (majority triggers vote). |
| `imposter:vote` | `{ roomCode, targetPlayerId }` | Casts elimination vote; round resolves when all connected players vote. |
| `draw:stroke` | `{ roomCode, stroke }` | Drawer only. Normalized `[0,1]` points, throttled (45/s). |
| `draw:undo` | `{ roomCode }` | Drawer only. Pops last stroke and syncs room state (throttled 10/2s). |
| `draw:clear` | `{ roomCode }` | Drawer only. Clears shared canvas. |
| `draw:guess` | `{ roomCode, text }` | Non-drawers. Exact match awards points to both guesser & drawer. |
| `reaction:send` | `{ roomCode, emoji }` | Players & spectators. Throttled (5/2s). |

### Server → Client

| Event | Description |
|-------|-------------|
| `room:state` | Personalized `PublicRoomState` snapshot (role secrets stripped). |
| `draw:stroke` | Real-time stroke delta relayed to other clients in the room. |
| `draw:clear` | Clears canvas on all clients in the room. |
| `reaction:new` | Floating emoji payload `{ id, emoji, playerName, isSpectator, x }`. |
