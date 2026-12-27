#!/usr/bin/env node
/**
 * PartyArcade PartyBox Stress / Load Test Script
 *
 * Simulates concurrent PartyBox rooms × players hammering real-time
 * `draw:preview`, `draw:stroke`, and `duel:tap` events, reporting
 * p50 / p95 / p99 latency and error counts.
 *
 * Usage:
 *   node scripts/load-test.mjs --url http://localhost:3001 --rooms 50 --players 8 --duration 8
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

function parsePositiveInt(raw, fallback, min = 1) {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.max(min, n) : fallback;
}

function parseArgs(argv) {
  const opts = {
    url: process.env.LOAD_TEST_URL || 'http://localhost:3001',
    rooms: 50,
    players: 8,
    durationSec: 8,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (arg === '--rooms' && argv[i + 1]) opts.rooms = parsePositiveInt(argv[++i], 50, 1);
    else if (arg === '--players' && argv[i + 1]) opts.players = parsePositiveInt(argv[++i], 8, 2);
    else if (arg === '--duration' && argv[i + 1]) opts.durationSec = parsePositiveInt(argv[++i], 8, 2);
  }
  return opts;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function connectSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = io(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 10_000,
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error('CONNECT_TIMEOUT'));
    }, 10_000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function emitAck(socket, event, payload, stats, bucket, expectedErrors = [], pendingTimers = null) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const timer = setTimeout(() => {
      pendingTimers?.delete(timer);
      stats.errors += 1;
      stats.timeouts += 1;
      resolve({ ok: false, error: 'ACK_TIMEOUT' });
    }, 8_000);
    timer.unref();
    pendingTimers?.add(timer);

    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      pendingTimers?.delete(timer);
      const elapsed = performance.now() - t0;
      bucket.push(elapsed);
      if (!res || res.ok === false) {
        if (res && expectedErrors.includes(res.error)) {
          stats.expectedRejects += 1;
        } else {
          stats.errors += 1;
        }
      } else {
        stats.ok += 1;
      }
      resolve(res);
    });
  });
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const half = Math.ceil(opts.rooms / 2);
  console.log(
    `[load-test] Starting ${opts.rooms} rooms × ${opts.players} players (${opts.rooms * opts.players} sockets) against ${opts.url} for ${opts.durationSec}s...`
  );

  const stats = {
    ok: 0,
    expectedRejects: 0,
    errors: 0,
    timeouts: 0,
    connectErrors: 0,
    drawEvents: 0,
    duelTaps: 0,
  };
  const roomCreateLat = [];
  const startGameLat = [];
  const joinLat = [];
  const duelLat = [];
  const activeSockets = [];
  const pendingTimers = new Set();

  const createRoomBatch = async (roomIdx) => {
    const isDrawRoom = roomIdx < half;
    const game = isDrawRoom ? 'draw' : 'duel';
    try {
      const host = await connectSocket(opts.url);
      activeSockets.push(host);
      const createRes = await emitAck(
        host,
        'room:create',
        {
          playerName: `Host${roomIdx}`,
          avatar: '🎮',
          language: roomIdx % 2 === 0 ? 'sv' : 'en',
          hostIsPlayer: true,
          selectedGame: game,
        },
        stats,
        roomCreateLat
      );
      if (!createRes?.ok || !createRes.roomCode) return null;

      const roomCode = createRes.roomCode;
      const members = [{ socket: host, isHost: true }];

      for (let p = 1; p < opts.players; p++) {
        try {
          const s = await connectSocket(opts.url);
          activeSockets.push(s);
          await emitAck(
            s,
            'room:join',
            { roomCode, playerName: `P${roomIdx}_${p}`, avatar: '⚡' },
            stats,
            joinLat
          );
          members.push({ socket: s, isHost: false });
        } catch {
          stats.connectErrors += 1;
          stats.errors += 1;
        }
      }

      await emitAck(host, 'room:startGame', { roomCode, game }, stats, startGameLat, [], pendingTimers);
      return { roomCode, game, members };
    } catch {
      stats.connectErrors += 1;
      stats.errors += 1;
      return null;
    }
  };

  // Ramp rooms in batches of 10 to avoid local SYN spikes
  const rooms = [];
  for (let i = 0; i < opts.rooms; i += 10) {
    const slice = Array.from({ length: Math.min(10, opts.rooms - i) }, (_, k) => createRoomBatch(i + k));
    const created = await Promise.all(slice);
    rooms.push(...created.filter(Boolean));
  }

  console.log(`[load-test] Ready: ${rooms.length}/${opts.rooms} rooms active (${activeSockets.length} sockets).`);

  // Hammer draw:preview / draw:stroke and duel:tap simultaneously
  const intervals = [];
  for (const room of rooms) {
    if (room.game === 'draw') {
      const drawer = room.members[0]?.socket;
      if (!drawer) continue;
      const iv = setInterval(() => {
        const x = Math.random() * 0.9;
        const y = Math.random() * 0.9;
        drawer.emit('draw:preview', {
          roomCode: room.roomCode,
          from: { x, y },
          to: { x: Math.min(1, x + 0.04), y: Math.min(1, y + 0.04) },
          color: '#38bdf8',
          size: 6,
          tool: 'pen',
        });
        stats.drawEvents += 1;
        if (Math.random() < 0.25) {
          drawer.emit('draw:stroke', {
            roomCode: room.roomCode,
            stroke: {
              id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              points: [
                { x, y },
                { x: Math.min(1, x + 0.05), y: Math.min(1, y + 0.05) },
              ],
              color: '#a3e635',
              size: 6,
              tool: 'pen',
            },
          });
          stats.drawEvents += 1;
        }
      }, 150);
      intervals.push(iv);
    } else {
      const iv = setInterval(() => {
        for (const member of room.members) {
          if (Math.random() < 0.25) {
            stats.duelTaps += 1;
            void emitAck(
              member.socket,
              'duel:tap',
              { roomCode: room.roomCode },
              stats,
              duelLat,
              ['ALREADY_ANSWERED', 'ROUND_CLOSED', 'RATE_LIMITED', 'SPECTATOR'],
              pendingTimers
            );
          }
        }
      }, 600);
      intervals.push(iv);
    }
  }

  await new Promise((r) => setTimeout(r, opts.durationSec * 1000));
  for (const iv of intervals) clearInterval(iv);
  for (const t of pendingTimers) clearTimeout(t);
  pendingTimers.clear();
  // Cleanly leave rooms before disconnecting so server timers & rooms are released immediately
  await Promise.allSettled(
    rooms.flatMap((room) =>
      room.members.map(
        (m) =>
          new Promise((resolve) => {
            const done = setTimeout(resolve, 500);
            done.unref();
            m.socket.emit('room:leave', { roomCode: room.roomCode }, () => {
              clearTimeout(done);
              resolve();
            });
          })
      )
    )
  );
  for (const s of activeSockets) s.disconnect();

  const sortNum = (arr) => [...arr].sort((a, b) => a - b);
  const sCreate = sortNum(roomCreateLat);
  const sStart = sortNum(startGameLat);
  const sJoin = sortNum(joinLat);
  const sDuel = sortNum(duelLat);

  console.log('\n=== PartyArcade Load Test Summary ===');
  console.log(
    JSON.stringify(
      {
        roomsTarget: opts.rooms,
        roomsActive: rooms.length,
        socketsConnected: activeSockets.length,
        okAcks: stats.ok,
        expectedRejects: stats.expectedRejects,
        errors: stats.errors,
        timeouts: stats.timeouts,
        connectErrors: stats.connectErrors,
        drawEventsSent: stats.drawEvents,
        duelTapsSent: stats.duelTaps,
        latencyMs: {
          roomCreate: { p50: percentile(sCreate, 50), p95: percentile(sCreate, 95), p99: percentile(sCreate, 99) },
          roomStart: { p50: percentile(sStart, 50), p95: percentile(sStart, 95), p99: percentile(sStart, 99) },
          roomJoin: { p50: percentile(sJoin, 50), p95: percentile(sJoin, 95), p99: percentile(sJoin, 99) },
          duelTap: { p50: percentile(sDuel, 50), p95: percentile(sDuel, 95), p99: percentile(sDuel, 99) },
        },
      },
      null,
      2
    )
  );

  if (rooms.length === 0 || stats.errors > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('[load-test] Fatal error:', err);
  process.exit(1);
});
