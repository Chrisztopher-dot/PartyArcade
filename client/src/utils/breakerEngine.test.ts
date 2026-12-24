import { describe, expect, it } from 'vitest';
import {
  buildLevelBricks,
  clampPaddleX,
  createInitialBreakerState,
  launchStuckBalls,
  PADDLE_BASE_W,
  startNextLevel,
  stepBreaker,
  WORLD_W,
} from './breakerEngine';

describe('Cyber Breaker physics engine', () => {
  it('generates distinct procedural brick layouts across all 5 patterns', () => {
    const counts = [1, 2, 3, 4, 5].map((lvl) => buildLevelBricks(lvl).bricks.length);
    for (const c of counts) {
      expect(c).toBeGreaterThan(20);
    }
    expect(new Set(counts).size).toBeGreaterThanOrEqual(3);
  });

  it('clamps paddle position safely inside playfield walls', () => {
    expect(clampPaddleX(-100, PADDLE_BASE_W)).toBe(PADDLE_BASE_W / 2 + 6);
    expect(clampPaddleX(WORLD_W + 100, PADDLE_BASE_W)).toBe(WORLD_W - PADDLE_BASE_W / 2 - 6);
  });

  it('launches stuck balls and advances score/bricks on collision', () => {
    const state = createInitialBreakerState(1);
    state.status = 'playing';
    expect(state.balls[0].stuck).toBe(true);

    launchStuckBalls(state, 0);
    expect(state.balls[0].stuck).toBe(false);
    expect(state.balls[0].vy).toBeLessThan(0);

    // Move ball straight into the first brick to verify damage + combo + particles
    const brick = state.bricks[0];
    state.balls[0].x = brick.x + brick.w / 2;
    state.balls[0].y = brick.y + brick.h + 2;
    state.balls[0].vx = 0;
    state.balls[0].vy = -300;
    brick.hp = 1;
    const beforeCount = state.bricks.length;

    const events = stepBreaker(state, 0.016, state.paddleX, () => 0.99);
    expect(events).toContain('brickBreak');
    expect(state.bricks.length).toBeLessThan(beforeCount);
    expect(state.score).toBeGreaterThan(0);
    expect(state.particles.length).toBeGreaterThan(0);
  });

  it('handles plasma chain explosions and level progression cleanly', () => {
    const state = createInitialBreakerState(1);
    state.status = 'playing';
    const plasma = state.bricks.find((b) => b.kind === 'plasma')!;
    const initialCount = state.bricks.length;

    state.balls[0].stuck = false;
    state.balls[0].x = plasma.x + plasma.w / 2;
    state.balls[0].y = plasma.y + plasma.h + 2;
    state.balls[0].vx = 0;
    state.balls[0].vy = -300;

    const events = stepBreaker(state, 0.016, state.paddleX, () => 0.99);
    expect(events).toContain('plasmaBoom');
    expect(state.bricks.length).toBeLessThan(initialCount - 1);

    // Clear all bricks -> levelClear -> startNextLevel
    state.bricks = [];
    const clearEvents = stepBreaker(state, 0.016, state.paddleX, () => 0.99);
    expect(clearEvents).toContain('levelClear');
    expect(state.status).toBe('levelClear');

    const next = startNextLevel(state);
    expect(next.level).toBe(2);
    expect(next.status).toBe('playing');
    expect(next.bricks.length).toBeGreaterThan(0);
  });

  it('triggers loseLife and gameOver when balls fall past bottom edge', () => {
    const state = createInitialBreakerState(1);
    state.status = 'playing';
    state.lives = 1;
    state.balls[0].stuck = false;
    state.balls[0].y = 600;
    state.balls[0].vy = 300;

    const events = stepBreaker(state, 0.016, state.paddleX, () => 0.99);
    expect(events).toContain('gameOver');
    expect(state.status).toBe('gameOver');
    expect(state.lives).toBe(0);
  });
});
