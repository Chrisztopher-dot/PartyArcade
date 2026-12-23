# Content Rotation & Adding New Games

PartyArcade prevents stale, repetitive sessions through four built-in layers:

## 1. Per-Room & Per-Device Anti-Repetition
- **PartyBox (Server + Redis):** `server/src/services/contentRotation.ts` remembers played **Trivia question fingerprints**, **Imposter secret words**, and **Draw & Guess words** per room for 7 days (`seen:*` keys in Redis, with automatic in-memory fallback). Items never repeat until the pool cycles.
- **Pocket Arcade (Browser + `localStorage`):** **Word Puzzle** tracks played Free Play words per language (`partyarcade:wordle:seen:sv` / `en`) and rotates cleanly through the whole dictionary before repeating. **Daily Challenge** automatically serves a new date-seeded puzzle every UTC midnight.

## 2. Rolling Trivia Pool (Open Trivia DB)
- For English rounds, `triviaService.ts` maintains a **rolling Redis pool of up to 150 unique questions** per category/difficulty.
- Whenever fewer than `2 × amount` unseen questions remain for a room, it automatically fetches a fresh batch of 25+ questions from Open Trivia DB and merges them (deduplicated by question fingerprint).

## 3. Live Remote Content Packs (`CONTENT_FEED_URL`)
To ship new **Swedish & English** questions, Imposter words, and Draw & Guess words over time **without redeploying the app**, host a static HTTPS JSON file (e.g., on GitHub Pages, S3 + CloudFront, or a CMS) and set `CONTENT_FEED_URL`.

The server validates every pack strictly with **Zod**, sanitizes all strings, caches for **6 hours** in Redis, and merges seamlessly with the built-in banks.

Example payload:
```json
{
  "version": "2026-12-23",
  "updatedAt": "2026-12-23T12:00:00Z",
  "trivia": [
    {
      "id": "dec2026-sv-1",
      "language": "sv",
      "category": "culture",
      "difficulty": "medium",
      "question": "Vilken svensk stad arrangerar årligen Bokmässan?",
      "options": ["Malmö", "Göteborg", "Uppsala", "Lund"],
      "correctIndex": 1
    }
  ],
  "imposterWords": [
    { "language": "sv", "category": "Vinter", "word": "Isbana" }
  ],
  "drawWords": [
    { "language": "en", "category": "Sci-Fi", "word": "Telescope" }
  ]
}
```

Inspect active pool sizes anytime via `GET /api/content/status`.

## 4. Adding New Games Over Time
- **Pocket Arcade game:** Add a React component in `client/src/games/arcade/`, pure logic in `client/src/utils/`, translations in `client/src/i18n/{sv,en}.ts`, and register it in `client/src/App.tsx`.
- **PartyBox game:** Add its state type to `ActiveGameState` / `PublicRoomState`, add Zod event schemas in `server/src/schemas.ts`, wire handlers in `server/src/socketHandlers/`, and add its view component in `client/src/games/party/`.
