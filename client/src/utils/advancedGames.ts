import type { CellValue, ConnectFourBoard } from './wasmEngine';

// ============================================================================
// CONNECT FOUR LOGIC
// ============================================================================
export const C4_ROWS = 6;
export const C4_COLS = 7;

export function createConnectFourBoard(): ConnectFourBoard {
  return Array.from({ length: C4_ROWS }, () => Array<CellValue>(C4_COLS).fill(0));
}

export function dropConnectFourPiece(
  board: ConnectFourBoard,
  col: number,
  player: CellValue
): { board: ConnectFourBoard; row: number } | null {
  if (col < 0 || col >= C4_COLS) return null;
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) {
      const next = board.map((row) => [...row]) as ConnectFourBoard;
      next[r][col] = player;
      return { board: next, row: r };
    }
  }
  return null;
}

export function findConnectFourWinner(
  board: ConnectFourBoard
): { winner: CellValue; line: Array<[number, number]> } | null {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [-1, 1],
  ];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (p === 0) continue;
      for (const [dr, dc] of dirs) {
        const line: Array<[number, number]> = [[r, c]];
        let ok = true;
        for (let k = 1; k < 4; k++) {
          const nr = r + dr * k;
          const nc = c + dc * k;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || board[nr][nc] !== p) {
            ok = false;
            break;
          }
          line.push([nr, nc]);
        }
        if (ok) return { winner: p, line };
      }
    }
  }
  return null;
}

export function isConnectFourDraw(board: ConnectFourBoard): boolean {
  return board[0].every((cell) => cell !== 0);
}

// ============================================================================
// NEON SNAKE LOGIC
// ============================================================================
export interface Point {
  x: number;
  y: number;
}
export type SnakeDir = 'up' | 'down' | 'left' | 'right';
export const SNAKE_SIZE = 16;

export function isOppositeDir(a: SnakeDir, b: SnakeDir): boolean {
  return (
    (a === 'up' && b === 'down') ||
    (a === 'down' && b === 'up') ||
    (a === 'left' && b === 'right') ||
    (a === 'right' && b === 'left')
  );
}

export function stepSnake(params: {
  snake: Point[];
  dir: SnakeDir;
  food: Point;
  wrapWalls: boolean;
  boardSize?: number;
}): { snake: Point[]; ate: boolean; dead: boolean } {
  const { snake, dir, food, wrapWalls, boardSize = SNAKE_SIZE } = params;
  const head = snake[0];
  let nx = head.x + (dir === 'right' ? 1 : dir === 'left' ? -1 : 0);
  let ny = head.y + (dir === 'down' ? 1 : dir === 'up' ? -1 : 0);

  if (wrapWalls) {
    nx = (nx + boardSize) % boardSize;
    ny = (ny + boardSize) % boardSize;
  } else if (nx < 0 || nx >= boardSize || ny < 0 || ny >= boardSize) {
    return { snake, ate: false, dead: true };
  }

  const ate = nx === food.x && ny === food.y;
  const bodyToCheck = ate ? snake : snake.slice(0, -1);
  if (bodyToCheck.some((seg) => seg.x === nx && seg.y === ny)) {
    return { snake, ate: false, dead: true };
  }

  const nextSnake = [{ x: nx, y: ny }, ...(ate ? snake : snake.slice(0, -1))];
  return { snake: nextSnake, ate, dead: false };
}

export function spawnFood(snake: Point[], boardSize = SNAKE_SIZE): Point {
  const occupied = new Set(snake.map((p) => `${p.x},${p.y}`));
  const free: Point[] = [];
  for (let y = 0; y < boardSize; y++) {
    for (let x = 0; x < boardSize; x++) {
      if (!occupied.has(`${x},${y}`)) free.push({ x, y });
    }
  }
  if (free.length === 0) return { x: 0, y: 0 };
  return free[Math.floor(Math.random() * free.length)];
}

// ============================================================================
// MINESWEEPER LOGIC
// ============================================================================
export interface MineCell {
  isMine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
}
export type MineBoard = MineCell[][];

export function createEmptyMineBoard(size: number): MineBoard {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({
      isMine: false,
      revealed: false,
      flagged: false,
      adjacent: 0,
    }))
  );
}

/** Places mines while keeping the first-clicked cell (and its 8 neighbors) safe. */
export function populateMines(
  size: number,
  mineCount: number,
  safeRow: number,
  safeCol: number,
  rng: () => number = Math.random
): MineBoard {
  const board = createEmptyMineBoard(size);
  const candidates: Array<[number, number]> = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (Math.abs(r - safeRow) <= 1 && Math.abs(c - safeCol) <= 1) continue;
      candidates.push([r, c]);
    }
  }

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  for (const [r, c] of candidates.slice(0, Math.min(mineCount, candidates.length))) {
    board[r][c].isMine = true;
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c].isMine) continue;
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr][nc].isMine) {
            count++;
          }
        }
      }
      board[r][c].adjacent = count;
    }
  }

  return board;
}

/** Flood-fill reveal for empty cells. Returns updated board and whether a mine was hit. */
export function revealMineCell(
  board: MineBoard,
  row: number,
  col: number
): { board: MineBoard; hitMine: boolean } {
  const size = board.length;
  const next = board.map((r) => r.map((cell) => ({ ...cell })));
  const start = next[row][col];
  if (start.revealed || start.flagged) return { board: next, hitMine: false };

  if (start.isMine) {
    start.revealed = true;
    return { board: next, hitMine: true };
  }

  const queue: Array<[number, number]> = [[row, col]];
  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    const cell = next[r][c];
    if (cell.revealed || cell.flagged || cell.isMine) continue;
    cell.revealed = true;
    if (cell.adjacent === 0) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && !next[nr][nc].revealed) {
            queue.push([nr, nc]);
          }
        }
      }
    }
  }

  return { board: next, hitMine: false };
}

export function isMineBoardWon(board: MineBoard): boolean {
  for (const row of board) {
    for (const cell of row) {
      if (!cell.isMine && !cell.revealed) return false;
    }
  }
  return true;
}
