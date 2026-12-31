export type CellValue = 0 | 1 | 2;
export type ConnectFourBoard = CellValue[][];

export interface WasmExports {
  reset_board: () => void;
  set_cell: (row: number, col: number, val: number) => void;
  best_move: (depth: number, aiPlayer: number) => number;
  get_last_nodes: () => number;
}

export interface AiMoveResult {
  col: number;
  engine: 'rust-wasm' | 'ts-fallback';
  nodes: number;
  timeMs: number;
}

const WORKER_TIMEOUT_MS = 8_000;

let cachedExports: WasmExports | null = null;
let loadingPromise: Promise<WasmExports | null> | null = null;
let workerInstance: Worker | null = null;
let workerDisabled = false;
let workerSeq = 0;
const pendingWorker = new Map<
  number,
  (res: { ok: boolean; col?: number; nodes?: number; timeMs?: number }) => void
>();

function resetBrokenWorker(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  for (const resolver of pendingWorker.values()) resolver({ ok: false });
  pendingWorker.clear();
}

function getWorker(): Worker | null {
  if (workerDisabled || typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (workerInstance) return workerInstance;
  try {
    const w = new Worker(new URL('../workers/c4Worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<{ id: number; ok: boolean; col?: number; nodes?: number; timeMs?: number }>) => {
      const resolver = pendingWorker.get(event.data.id);
      if (resolver) {
        pendingWorker.delete(event.data.id);
        resolver(event.data);
      }
    };
    w.onerror = () => {
      workerDisabled = true;
      resetBrokenWorker();
    };
    workerInstance = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

export async function loadWasmEngine(): Promise<WasmExports | null> {
  if (cachedExports) return cachedExports;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
        loadingPromise = null;
        return null;
      }
      const res = await fetch('/wasm/party_engine.wasm');
      if (!res.ok) {
        loadingPromise = null;
        return null;
      }
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes);
      const exports = instance.exports as unknown as WasmExports;
      if (typeof exports.best_move !== 'function') {
        loadingPromise = null;
        return null;
      }
      cachedExports = exports;
      return cachedExports;
    } catch {
      loadingPromise = null;
      return null;
    }
  })();

  return loadingPromise;
}

export function isWasmReady(): boolean {
  return cachedExports !== null;
}

// Lightweight TS fallback so the game never breaks if WASM is unavailable
function fallbackMove(board: ConnectFourBoard, aiPlayer: CellValue): number {
  const order = [3, 2, 4, 1, 5, 0, 6];
  const opp: CellValue = aiPlayer === 1 ? 2 : 1;

  const findRow = (col: number): number => {
    for (let r = 5; r >= 0; r--) {
      if (board[r][col] === 0) return r;
    }
    return -1;
  };

  const isWin = (b: ConnectFourBoard, p: CellValue): boolean => {
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 7; c++) {
        if (b[r][c] !== p) continue;
        const dirs = [
          [0, 1],
          [1, 0],
          [1, 1],
          [-1, 1],
        ];
        for (const [dr, dc] of dirs) {
          let ok = true;
          for (let k = 1; k < 4; k++) {
            const nr = r + dr * k;
            const nc = c + dc * k;
            if (nr < 0 || nr >= 6 || nc < 0 || nc >= 7 || b[nr][nc] !== p) {
              ok = false;
              break;
            }
          }
          if (ok) return true;
        }
      }
    }
    return false;
  };

  for (const col of order) {
    const r = findRow(col);
    if (r === -1) continue;
    board[r][col] = aiPlayer;
    const win = isWin(board, aiPlayer);
    board[r][col] = 0;
    if (win) return col;
  }
  for (const col of order) {
    const r = findRow(col);
    if (r === -1) continue;
    board[r][col] = opp;
    const block = isWin(board, opp);
    board[r][col] = 0;
    if (block) return col;
  }
  return order.find((c) => findRow(c) !== -1) ?? -1;
}

export async function computeConnectFourAiMove(
  board: ConnectFourBoard,
  depth: number,
  aiPlayer: CellValue = 2
): Promise<AiMoveResult> {
  const start = performance.now();

  // Offload Rust/WASM search to a Web Worker with a hard timeout so depth 6 never hangs UI
  let workerTimedOut = false;
  const worker = getWorker();
  if (worker) {
    const workerResult = await new Promise<{ ok: boolean; col?: number; nodes?: number; timeMs?: number }>(
      (resolve) => {
        const id = ++workerSeq;
        const timer = window.setTimeout(() => {
          if (pendingWorker.delete(id)) {
            workerTimedOut = true;
            resetBrokenWorker();
            resolve({ ok: false });
          }
        }, WORKER_TIMEOUT_MS);
        pendingWorker.set(id, (res) => {
          window.clearTimeout(timer);
          resolve(res);
        });
        worker.postMessage({ id, board, depth, aiPlayer });
      }
    );
    if (workerResult.ok && typeof workerResult.col === 'number') {
      return {
        col: workerResult.col,
        engine: 'rust-wasm',
        nodes: workerResult.nodes ?? 0,
        timeMs: workerResult.timeMs ?? Math.round((performance.now() - start) * 10) / 10,
      };
    }
  }

  // Never block the main UI thread with the same full-depth search after a worker timeout
  if (!workerTimedOut) {
    const wasm = await loadWasmEngine();
    if (wasm) {
      wasm.reset_board();
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 7; c++) {
          if (board[r][c] !== 0) {
            wasm.set_cell(r, c, board[r][c]);
          }
        }
      }
      const col = wasm.best_move(depth, aiPlayer);
      const nodes = wasm.get_last_nodes();
      return {
        col,
        engine: 'rust-wasm',
        nodes,
        timeMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }
  }

  const clone = board.map((row) => [...row]) as ConnectFourBoard;
  const col = fallbackMove(clone, aiPlayer);
  return {
    col,
    engine: 'ts-fallback',
    nodes: 7,
    timeMs: Math.round((performance.now() - start) * 10) / 10,
  };
}
