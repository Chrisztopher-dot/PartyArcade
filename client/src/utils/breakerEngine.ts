import { createSeededRng } from './dailySeed';

export const WORLD_W = 800;
export const WORLD_H = 560;
export const BRICK_COLS = 10;
export const BRICK_GAP = 6;
export const BRICK_SIDE_PAD = 24;
export const BRICK_TOP_OFFSET = 58;
export const BRICK_H = 22;
export const BRICK_W = (WORLD_W - BRICK_SIDE_PAD * 2 - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS;

export const PADDLE_BASE_W = 128;
export const PADDLE_WIDE_W = 192;
export const PADDLE_H = 14;
export const PADDLE_Y = WORLD_H - 36;
export const BALL_RADIUS = 7;

export type BrickKind = 'normal' | 'armor' | 'plasma';
export type PowerUpKind = 'wide' | 'multi' | 'fire' | 'laser' | 'shield';

export interface Brick {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  col: number;
  hp: number;
  maxHp: number;
  kind: BrickKind;
  color: string;
}

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  stuck: boolean;
  trail: Array<{ x: number; y: number }>;
}

export interface PowerUp {
  id: number;
  kind: PowerUpKind;
  x: number;
  y: number;
  vy: number;
}

export interface LaserBolt {
  x: number;
  y: number;
  vy: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface BreakerState {
  status: 'idle' | 'playing' | 'paused' | 'levelClear' | 'gameOver';
  level: number;
  score: number;
  lives: number;
  combo: number;
  maxCombo: number;
  paddleX: number;
  paddleW: number;
  balls: Ball[];
  bricks: Brick[];
  powerUps: PowerUp[];
  lasers: LaserBolt[];
  particles: Particle[];
  shockwaves: Shockwave[];
  wideTimer: number;
  fireTimer: number;
  laserTimer: number;
  shieldTimer: number;
  laserCooldown: number;
  shakeTimer: number;
  shakeIntensity: number;
  nextId: number;
  /** Optional deterministic seed for Daily / Ghost Challenge runs. */
  seed?: number;
}

export type BreakerEvent =
  | 'brickHit'
  | 'brickBreak'
  | 'plasmaBoom'
  | 'paddleHit'
  | 'powerUp'
  | 'loseLife'
  | 'levelClear'
  | 'gameOver';

const ROW_COLORS = ['#ff6b6b', '#f97316', '#facc15', '#a3e635', '#38bdf8', '#a855f7'];
const POWERUP_POOL: PowerUpKind[] = ['wide', 'multi', 'fire', 'laser', 'shield'];

export const POWERUP_META: Record<PowerUpKind, { label: string; color: string }> = {
  wide: { label: 'W', color: '#38bdf8' },
  multi: { label: 'M', color: '#facc15' },
  fire: { label: 'F', color: '#f97316' },
  laser: { label: 'L', color: '#ff6b6b' },
  shield: { label: 'S', color: '#a3e635' },
};

/** Generates a procedural brick layout for any level number (cycles 5 distinct designs). */
export function buildLevelBricks(
  level: number,
  startId = 1,
  seed?: number
): { bricks: Brick[]; nextId: number } {
  const rng = seed !== undefined ? createSeededRng((seed + level * 7919) >>> 0) : null;
  const patternOffset = seed !== undefined ? Math.abs(seed) % 5 : 0;
  const pattern = (level - 1 + patternOffset) % 5;
  const rows = 6;
  const extraArmor = Math.min(2, Math.floor((level - 1) / 5));
  const bricks: Brick[] = [];
  let nextId = startId;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < BRICK_COLS; c++) {
      let spawn = false;
      let kind: BrickKind = 'normal';

      if (pattern === 0) {
        // Neon Wave
        spawn = r >= 1 || (c >= 1 && c <= 8);
        if (r === 2 && (c === 3 || c === 6)) kind = 'plasma';
        else if (r === 0 && (c === 2 || c === 7)) kind = 'armor';
      } else if (pattern === 1) {
        // Cyber Diamond
        const dist = Math.abs(r - 2.5) + Math.abs(c - 4.5);
        spawn = dist <= 4.5;
        if (dist <= 1.2) kind = 'plasma';
        else if (dist >= 3.5 && dist <= 4.2) kind = 'armor';
      } else if (pattern === 2) {
        // Twin Fortress
        spawn = (c <= 3 || c >= 6) || r === 0 || r === 4;
        if (r === 2 && (c === 1 || c === 8)) kind = 'plasma';
        else if (r === 4 && c >= 3 && c <= 6) kind = 'armor';
      } else if (pattern === 3) {
        // Pixel Crown
        spawn = r >= 2 || (r === 1 && c % 2 === 0) || (r === 0 && (c === 0 || c === 4 || c === 5 || c === 9));
        if (r === 3 && (c === 2 || c === 4 || c === 5 || c === 7)) kind = 'plasma';
        else if (r === 5) kind = 'armor';
      } else {
        // Overdrive Checkerboard
        spawn = (r + c) % 2 === 0 || r === 0 || r === rows - 1;
        if (r === 2 && (c === 2 || c === 7)) kind = 'plasma';
        else if (r === 0 || r === rows - 1) kind = 'armor';
      }

      if (!spawn) continue;
      if (rng && kind === 'normal') {
        const roll = rng();
        if (roll < 0.08) kind = 'plasma';
        else if (roll > 0.9) kind = 'armor';
      }
      const maxHp =
        kind === 'armor' ? 2 + extraArmor : kind === 'plasma' ? 1 : r <= 1 && level >= 3 ? 2 : 1;

      bricks.push({
        id: nextId++,
        x: BRICK_SIDE_PAD + c * (BRICK_W + BRICK_GAP),
        y: BRICK_TOP_OFFSET + r * (BRICK_H + BRICK_GAP),
        w: BRICK_W,
        h: BRICK_H,
        row: r,
        col: c,
        hp: maxHp,
        maxHp,
        kind,
        color:
          kind === 'plasma'
            ? '#facc15'
            : kind === 'armor'
              ? '#94a3b8'
              : ROW_COLORS[r % ROW_COLORS.length],
      });
    }
  }

  return { bricks, nextId };
}

export function getBallSpeedForLevel(level: number): number {
  return Math.min(540, 350 + (level - 1) * 24);
}

export function createStuckBall(paddleX: number, id: number): Ball {
  return {
    id,
    x: paddleX,
    y: PADDLE_Y - BALL_RADIUS - 3,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    stuck: true,
    trail: [],
  };
}

export function createInitialBreakerState(level = 1, seed?: number): BreakerState {
  const paddleX = WORLD_W / 2;
  const { bricks, nextId } = buildLevelBricks(level, 1, seed);
  return {
    status: 'idle',
    level,
    score: 0,
    lives: 3,
    combo: 0,
    maxCombo: 0,
    paddleX,
    paddleW: PADDLE_BASE_W,
    balls: [createStuckBall(paddleX, nextId)],
    bricks,
    powerUps: [],
    lasers: [],
    particles: [],
    shockwaves: [],
    wideTimer: 0,
    fireTimer: 0,
    laserTimer: 0,
    shieldTimer: 0,
    laserCooldown: 0,
    shakeTimer: 0,
    shakeIntensity: 0,
    nextId: nextId + 1,
    ...(seed !== undefined ? { seed } : {}),
  };
}

export function startNextLevel(state: BreakerState): BreakerState {
  const nextLevel = state.level + 1;
  const paddleX = WORLD_W / 2;
  const { bricks, nextId } = buildLevelBricks(nextLevel, state.nextId, state.seed);
  return {
    ...state,
    status: 'playing',
    level: nextLevel,
    combo: 0,
    paddleX,
    paddleW: PADDLE_BASE_W,
    balls: [createStuckBall(paddleX, nextId)],
    bricks,
    powerUps: [],
    lasers: [],
    wideTimer: 0,
    fireTimer: 0,
    laserTimer: 0,
    shieldTimer: 0,
    laserCooldown: 0,
    nextId: nextId + 1,
  };
}

export function launchStuckBalls(
  state: BreakerState,
  angleJitter = 0.22,
  rng: () => number = Math.random
): void {
  const speed = getBallSpeedForLevel(state.level);
  for (const ball of state.balls) {
    if (!ball.stuck) continue;
    const offset = (rng() - 0.5) * angleJitter * 2;
    const angle = -Math.PI / 2 + offset;
    ball.vx = Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    ball.stuck = false;
  }
}

export function clampPaddleX(x: number, paddleW: number): number {
  const half = paddleW / 2;
  return Math.max(half + 6, Math.min(WORLD_W - half - 6, x));
}

function spawnParticles(
  state: BreakerState,
  x: number,
  y: number,
  color: string,
  count: number,
  speedScale = 1
): void {
  for (let i = 0; i < count; i++) {
    if (state.particles.length >= 220) state.particles.shift();
    const angle = Math.random() * Math.PI * 2;
    const spd = (55 + Math.random() * 190) * speedScale;
    const maxLife = 0.28 + Math.random() * 0.32;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      life: maxLife,
      maxLife,
      color,
      size: 2 + Math.random() * 3.5,
    });
  }
}

function spawnShockwave(state: BreakerState, x: number, y: number, color: string, maxRadius: number): void {
  if (state.shockwaves.length >= 16) state.shockwaves.shift();
  state.shockwaves.push({
    x,
    y,
    radius: 6,
    maxRadius,
    color,
    life: 0.38,
    maxLife: 0.38,
  });
}

function applyBrickDamage(
  state: BreakerState,
  brickIndex: number,
  dmg: number,
  events: Set<BreakerEvent>,
  rng: () => number
): void {
  const brick = state.bricks[brickIndex];
  if (!brick || brick.hp <= 0) return;

  brick.hp -= dmg;
  const cx = brick.x + brick.w / 2;
  const cy = brick.y + brick.h / 2;

  if (brick.hp > 0) {
    spawnParticles(state, cx, cy, '#cbd5e1', 6, 0.7);
    events.add('brickHit');
    return;
  }

  state.combo = Math.min(8, state.combo + 1);
  if (state.combo > state.maxCombo) state.maxCombo = state.combo;
  const basePts = brick.kind === 'plasma' ? 150 : brick.kind === 'armor' ? 120 : 60 + (6 - brick.row) * 10;
  state.score += basePts * state.combo;

  spawnParticles(state, cx, cy, brick.color, brick.kind === 'plasma' ? 22 : 12, brick.kind === 'plasma' ? 1.4 : 1);
  events.add('brickBreak');

  if (rng() < (brick.kind === 'plasma' ? 0.55 : 0.16)) {
    const kind = POWERUP_POOL[Math.floor(rng() * POWERUP_POOL.length)];
    state.powerUps.push({ id: state.nextId++, kind, x: cx, y: cy, vy: 145 });
  }

  if (brick.kind === 'plasma') {
    events.add('plasmaBoom');
    state.shakeTimer = 0.24;
    state.shakeIntensity = 7;
    spawnShockwave(state, cx, cy, '#facc15', 115);
    // Chain-detonate adjacent bricks
    for (let i = 0; i < state.bricks.length; i++) {
      if (i === brickIndex) continue;
      const other = state.bricks[i];
      if (other.hp <= 0) continue;
      if (Math.abs(other.row - brick.row) <= 1 && Math.abs(other.col - brick.col) <= 1) {
        applyBrickDamage(state, i, 2, events, rng);
      }
    }
  }
}

function applyPowerUp(state: BreakerState, kind: PowerUpKind, rng: () => number): void {
  if (kind === 'wide') {
    state.wideTimer = 10;
    state.paddleW = PADDLE_WIDE_W;
    state.paddleX = clampPaddleX(state.paddleX, state.paddleW);
  } else if (kind === 'fire') {
    state.fireTimer = 7;
  } else if (kind === 'laser') {
    state.laserTimer = 8;
  } else if (kind === 'shield') {
    state.shieldTimer = 12;
  } else if (kind === 'multi') {
    const extras: Ball[] = [];
    const speed = getBallSpeedForLevel(state.level);
    for (const b of state.balls) {
      if (state.balls.length + extras.length >= 5) break;
      const baseAngle = b.stuck ? -Math.PI / 2 : Math.atan2(b.vy, b.vx);
      const spread = (rng() < 0.5 ? 1 : -1) * 0.34;
      extras.push({
        id: state.nextId++,
        x: b.x,
        y: b.y,
        vx: Math.cos(baseAngle + spread) * speed,
        vy: Math.sin(baseAngle + spread) * speed,
        radius: BALL_RADIUS,
        stuck: false,
        trail: [],
      });
      b.stuck = false;
      if (Math.hypot(b.vx, b.vy) < 10) {
        b.vx = Math.cos(baseAngle - spread) * speed;
        b.vy = Math.sin(baseAngle - spread) * speed;
      }
    }
    state.balls.push(...extras);
  }
}

/**
 * Advances the Cyber Breaker simulation by dt seconds (mutates state in place for 60 FPS efficiency).
 * Returns discrete gameplay events for sound/UI cues.
 */
export function stepBreaker(
  state: BreakerState,
  dtRaw: number,
  paddleTargetX: number,
  rng: () => number = Math.random
): BreakerEvent[] {
  const dt = Math.min(0.033, Math.max(0.001, dtRaw));
  const events = new Set<BreakerEvent>();

  // Animate particles & shockwaves even in idle/levelClear/gameOver states
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 220 * dt;
    p.life -= dt;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    const s = state.shockwaves[i];
    s.life -= dt;
    const progress = 1 - Math.max(0, s.life / s.maxLife);
    s.radius = 8 + (s.maxRadius - 8) * progress;
    if (s.life <= 0) state.shockwaves.splice(i, 1);
  }
  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  }

  if (state.status !== 'playing') return Array.from(events);

  // Power-up timers
  if (state.wideTimer > 0) {
    state.wideTimer = Math.max(0, state.wideTimer - dt);
    if (state.wideTimer === 0) state.paddleW = PADDLE_BASE_W;
  }
  if (state.fireTimer > 0) state.fireTimer = Math.max(0, state.fireTimer - dt);
  if (state.shieldTimer > 0) state.shieldTimer = Math.max(0, state.shieldTimer - dt);
  if (state.laserTimer > 0) {
    state.laserTimer = Math.max(0, state.laserTimer - dt);
    state.laserCooldown -= dt;
    if (state.laserCooldown <= 0) {
      state.laserCooldown = 0.36;
      state.lasers.push(
        { x: state.paddleX - state.paddleW * 0.36, y: PADDLE_Y - 6, vy: -640 },
        { x: state.paddleX + state.paddleW * 0.36, y: PADDLE_Y - 6, vy: -640 }
      );
    }
  }

  state.paddleX = clampPaddleX(paddleTargetX, state.paddleW);

  // Update lasers
  for (let i = state.lasers.length - 1; i >= 0; i--) {
    const bolt = state.lasers[i];
    bolt.y += bolt.vy * dt;
    if (bolt.y < -12) {
      state.lasers.splice(i, 1);
      continue;
    }
    const hitIdx = state.bricks.findIndex(
      (b) => b.hp > 0 && bolt.x >= b.x && bolt.x <= b.x + b.w && bolt.y >= b.y && bolt.y <= b.y + b.h
    );
    if (hitIdx !== -1) {
      applyBrickDamage(state, hitIdx, 1, events, rng);
      state.lasers.splice(i, 1);
    }
  }

  // Update balls with 2 sub-steps to prevent tunneling
  const subSteps = 2;
  const subDt = dt / subSteps;
  const paddleLeft = state.paddleX - state.paddleW / 2;
  const paddleRight = state.paddleX + state.paddleW / 2;

  for (let s = 0; s < subSteps; s++) {
    for (let i = state.balls.length - 1; i >= 0; i--) {
      const ball = state.balls[i];
      if (ball.stuck) {
        ball.x = state.paddleX;
        ball.y = PADDLE_Y - ball.radius - 3;
        continue;
      }

      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;

      // Wall collisions
      if (ball.x - ball.radius < 0) {
        ball.x = ball.radius;
        ball.vx = Math.abs(ball.vx);
      } else if (ball.x + ball.radius > WORLD_W) {
        ball.x = WORLD_W - ball.radius;
        ball.vx = -Math.abs(ball.vx);
      }
      if (ball.y - ball.radius < 0) {
        ball.y = ball.radius;
        ball.vy = Math.abs(ball.vy);
      }

      // Shield bounce
      if (state.shieldTimer > 0 && ball.vy > 0 && ball.y + ball.radius >= WORLD_H - 6) {
        ball.y = WORLD_H - 6 - ball.radius;
        ball.vy = -Math.abs(ball.vy);
        spawnShockwave(state, ball.x, WORLD_H - 6, '#a3e635', 42);
        events.add('paddleHit');
      }

      // Paddle collision with angle control
      if (
        ball.vy > 0 &&
        ball.y + ball.radius >= PADDLE_Y &&
        ball.y - ball.radius <= PADDLE_Y + PADDLE_H &&
        ball.x >= paddleLeft - ball.radius * 0.5 &&
        ball.x <= paddleRight + ball.radius * 0.5
      ) {
        const hitNorm = Math.max(-1, Math.min(1, (ball.x - state.paddleX) / (state.paddleW / 2)));
        const angle = hitNorm * 1.05 - Math.PI / 2;
        const speed = Math.min(600, Math.max(getBallSpeedForLevel(state.level), Math.hypot(ball.vx, ball.vy)));
        ball.vx = Math.cos(angle) * speed;
        ball.vy = Math.sin(angle) * speed;
        ball.y = PADDLE_Y - ball.radius - 1;
        state.combo = 0;
        spawnParticles(state, ball.x, PADDLE_Y, '#38bdf8', 5, 0.55);
        events.add('paddleHit');
      }

      // Brick collisions
      for (let bi = 0; bi < state.bricks.length; bi++) {
        const b = state.bricks[bi];
        if (b.hp <= 0) continue;
        const closestX = Math.max(b.x, Math.min(ball.x, b.x + b.w));
        const closestY = Math.max(b.y, Math.min(ball.y, b.y + b.h));
        const dx = ball.x - closestX;
        const dy = ball.y - closestY;
        if (dx * dx + dy * dy <= ball.radius * ball.radius) {
          applyBrickDamage(state, bi, state.fireTimer > 0 ? 3 : 1, events, rng);
          if (state.fireTimer <= 0) {
            const overlapX = Math.min(ball.x + ball.radius - b.x, b.x + b.w - (ball.x - ball.radius));
            const overlapY = Math.min(ball.y + ball.radius - b.y, b.y + b.h - (ball.y - ball.radius));
            if (overlapX < overlapY) {
              ball.vx = -ball.vx;
            } else {
              ball.vy = -ball.vy;
            }
          }
          break;
        }
      }

      // Fell below screen
      if (ball.y - ball.radius > WORLD_H + 10) {
        state.balls.splice(i, 1);
      }
    }
  }

  // Record ball trails once per frame
  for (const ball of state.balls) {
    if (!ball.stuck) {
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 10) ball.trail.shift();
    }
  }

  // Remove destroyed bricks
  state.bricks = state.bricks.filter((b) => b.hp > 0);

  // Update power-ups
  for (let i = state.powerUps.length - 1; i >= 0; i--) {
    const p = state.powerUps[i];
    p.y += p.vy * dt;
    if (
      p.y + 10 >= PADDLE_Y &&
      p.y - 10 <= PADDLE_Y + PADDLE_H &&
      p.x >= paddleLeft - 12 &&
      p.x <= paddleRight + 12
    ) {
      applyPowerUp(state, p.kind, rng);
      spawnParticles(state, p.x, PADDLE_Y, POWERUP_META[p.kind].color, 14, 0.85);
      events.add('powerUp');
      state.powerUps.splice(i, 1);
      continue;
    }
    if (p.y > WORLD_H + 24) {
      state.powerUps.splice(i, 1);
    }
  }

  // Check level clear
  if (state.bricks.length === 0) {
    state.status = 'levelClear';
    state.score += 300 * state.level;
    spawnShockwave(state, WORLD_W / 2, WORLD_H / 3, '#a3e635', 280);
    events.add('levelClear');
    return Array.from(events);
  }

  // Check lost life
  if (state.balls.length === 0) {
    state.lives -= 1;
    state.combo = 0;
    if (state.lives <= 0) {
      state.status = 'gameOver';
      events.add('gameOver');
    } else {
      state.balls.push(createStuckBall(state.paddleX, state.nextId++));
      state.wideTimer = 0;
      state.fireTimer = 0;
      state.laserTimer = 0;
      state.paddleW = PADDLE_BASE_W;
      events.add('loseLife');
    }
  }

  return Array.from(events);
}
