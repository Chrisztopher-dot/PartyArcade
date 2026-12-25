export type OthelloCell = 0 | 1 | 2;
export type OthelloBoard = OthelloCell[][];

export const OTHELLO_SIZE = 8;

const DIRS: Array<[number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const WEIGHTS: number[][] = [
  [120, -20, 20, 5, 5, 20, -20, 120],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [5, -5, 3, 3, 3, 3, -5, 5],
  [20, -5, 15, 3, 3, 15, -5, 20],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [120, -20, 20, 5, 5, 20, -20, 120],
];

export function createOthelloBoard(): OthelloBoard {
  const b: OthelloBoard = Array.from({ length: OTHELLO_SIZE }, () =>
    Array<OthelloCell>(OTHELLO_SIZE).fill(0)
  );
  b[3][3] = 2;
  b[3][4] = 1;
  b[4][3] = 1;
  b[4][4] = 2;
  return b;
}

export function cloneOthelloBoard(board: OthelloBoard): OthelloBoard {
  return board.map((row) => [...row]) as OthelloBoard;
}

export function getFlipsForMove(
  board: OthelloBoard,
  row: number,
  col: number,
  player: 1 | 2
): Array<[number, number]> {
  if (row < 0 || row >= OTHELLO_SIZE || col < 0 || col >= OTHELLO_SIZE || board[row][col] !== 0) {
    return [];
  }
  const opp: OthelloCell = player === 1 ? 2 : 1;
  const allFlips: Array<[number, number]> = [];

  for (const [dr, dc] of DIRS) {
    let r = row + dr;
    let c = col + dc;
    const line: Array<[number, number]> = [];
    while (r >= 0 && r < OTHELLO_SIZE && c >= 0 && c < OTHELLO_SIZE) {
      if (board[r][c] === opp) {
        line.push([r, c]);
      } else if (board[r][c] === player) {
        if (line.length > 0) allFlips.push(...line);
        break;
      } else {
        break;
      }
      r += dr;
      c += dc;
    }
  }
  return allFlips;
}

export function getLegalOthelloMoves(board: OthelloBoard, player: 1 | 2): Array<{ row: number; col: number; flips: number }> {
  const moves: Array<{ row: number; col: number; flips: number }> = [];
  for (let r = 0; r < OTHELLO_SIZE; r++) {
    for (let c = 0; c < OTHELLO_SIZE; c++) {
      const flips = getFlipsForMove(board, r, c, player);
      if (flips.length > 0) {
        moves.push({ row: r, col: c, flips: flips.length });
      }
    }
  }
  return moves;
}

export function applyOthelloMove(
  board: OthelloBoard,
  row: number,
  col: number,
  player: 1 | 2
): { board: OthelloBoard; flipped: Array<[number, number]> } | null {
  const flips = getFlipsForMove(board, row, col, player);
  if (flips.length === 0) return null;
  const next = cloneOthelloBoard(board);
  next[row][col] = player;
  for (const [fr, fc] of flips) {
    next[fr][fc] = player;
  }
  return { board: next, flipped: flips };
}

export function countOthelloDiscs(board: OthelloBoard): { p1: number; p2: number } {
  let p1 = 0;
  let p2 = 0;
  for (let r = 0; r < OTHELLO_SIZE; r++) {
    for (let c = 0; c < OTHELLO_SIZE; c++) {
      if (board[r][c] === 1) p1 += 1;
      else if (board[r][c] === 2) p2 += 1;
    }
  }
  return { p1, p2 };
}

/** Lightweight TS positional + flip-count fallback when WASM is unavailable. */
export function othelloFallbackMove(board: OthelloBoard, aiPlayer: 1 | 2): { row: number; col: number } | null {
  const moves = getLegalOthelloMoves(board, aiPlayer);
  if (moves.length === 0) return null;
  moves.sort((a, b) => WEIGHTS[b.row][b.col] + b.flips * 2 - (WEIGHTS[a.row][a.col] + a.flips * 2));
  return { row: moves[0].row, col: moves[0].col };
}
