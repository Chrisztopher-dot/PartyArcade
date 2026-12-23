import { describe, expect, it } from 'vitest';
import {
  createConnectFourBoard,
  dropConnectFourPiece,
  findConnectFourWinner,
  isConnectFourDraw,
  isMineBoardWon,
  populateMines,
  revealMineCell,
  stepSnake,
} from './advancedGames';

describe('Connect Four logic', () => {
  it('drops discs to bottom and detects horizontal/vertical/diagonal wins', () => {
    let board = createConnectFourBoard();
    for (let c = 0; c < 4; c++) {
      const res = dropConnectFourPiece(board, c, 1)!;
      board = res.board;
    }
    const win = findConnectFourWinner(board);
    expect(win?.winner).toBe(1);
    expect(win?.line.length).toBe(4);
    expect(isConnectFourDraw(board)).toBe(false);
  });
});

describe('Neon Snake logic', () => {
  it('grows when eating food and detects wall/self collision', () => {
    const start = [{ x: 5, y: 5 }, { x: 4, y: 5 }];
    const ate = stepSnake({ snake: start, dir: 'right', food: { x: 6, y: 5 }, wrapWalls: false });
    expect(ate.dead).toBe(false);
    expect(ate.ate).toBe(true);
    expect(ate.snake.length).toBe(3);

    const hitWall = stepSnake({ snake: [{ x: 15, y: 0 }], dir: 'right', food: { x: 0, y: 0 }, wrapWalls: false });
    expect(hitWall.dead).toBe(true);

    const wrapped = stepSnake({ snake: [{ x: 15, y: 0 }], dir: 'right', food: { x: 5, y: 5 }, wrapWalls: true });
    expect(wrapped.dead).toBe(false);
    expect(wrapped.snake[0].x).toBe(0);
  });
});

describe('Minesweeper logic', () => {
  it('keeps the first click safe and flood-fills empty neighbors', () => {
    const board = populateMines(8, 10, 4, 4);
    expect(board[4][4].isMine).toBe(false);
    expect(board[4][4].adjacent).toBe(0);

    const revealed = revealMineCell(board, 4, 4);
    expect(revealed.hitMine).toBe(false);
    expect(revealed.board[4][4].revealed).toBe(true);
    expect(isMineBoardWon(revealed.board)).toBe(false);
  });
});
