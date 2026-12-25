import { describe, expect, it } from 'vitest';
import {
  applyOthelloMove,
  countOthelloDiscs,
  createOthelloBoard,
  getLegalOthelloMoves,
  othelloFallbackMove,
} from './othelloLogic';

describe('Othello (Reversi) game logic', () => {
  it('starts with 4 centered discs and 4 legal opening moves', () => {
    const board = createOthelloBoard();
    expect(countOthelloDiscs(board)).toEqual({ p1: 2, p2: 2 });
    expect(getLegalOthelloMoves(board, 1)).toHaveLength(4);
  });

  it('flips bracketed discs and updates counts', () => {
    const board = createOthelloBoard();
    const res = applyOthelloMove(board, 2, 3, 1);
    expect(res).not.toBeNull();
    expect(res!.flipped).toEqual([[3, 3]]);
    expect(countOthelloDiscs(res!.board)).toEqual({ p1: 4, p2: 1 });
  });

  it('rejects illegal moves and prefers corner in TS fallback AI', () => {
    const board = createOthelloBoard();
    expect(applyOthelloMove(board, 0, 0, 1)).toBeNull();

    board[0][1] = 1;
    board[0][2] = 2;
    const mv = othelloFallbackMove(board, 2);
    expect(mv).toEqual({ row: 0, col: 0 });
  });
});
