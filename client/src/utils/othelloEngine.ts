import { othelloFallbackMove, type OthelloBoard } from './othelloLogic';

export interface OthelloWasmExports {
  othello_reset_board: () => void;
  othello_set_cell: (row: number, col: number, val: number) => void;
  othello_best_move: (depth: number, aiPlayer: number) => number;
  othello_get_last_nodes: () => number;
}

export interface OthelloAiResult {
  row: number;
  col: number;
  pass: boolean;
  engine: 'rust-wasm' | 'ts-fallback';
  nodes: number;
  timeMs: number;
}

const WORKER_TIMEOUT_MS = 8_000;

let cachedExports: OthelloWasmExports | null = null;
let loadingPromise: Promise<OthelloWasmExports | null> | null = null;
let workerInstance: Worker | null = null;
let workerDisabled = false;
let workerSeq = 0;
const pendingWorker = new Map<
  number,
  (res: { ok: boolean; move?: number; nodes?: number; timeMs?: number }) => void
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
    const w = new Worker(new URL('../workers/othelloWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<{ id: number; ok: boolean; move?: number; nodes?: number; timeMs?: number }>) => {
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

export async function loadOthelloWasm(): Promise<OthelloWasmExports | null> {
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
      const exports = instance.exports as unknown as OthelloWasmExports;
      if (typeof exports.othello_best_move !== 'function') {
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

export async function computeOthelloAiMove(
  board: OthelloBoard,
  depth: 1 | 3 | 5,
  aiPlayer: 1 | 2 = 2
): Promise<OthelloAiResult> {
  const start = performance.now();

  let workerTimedOut = false;
  const worker = getWorker();
  if (worker) {
    const workerResult = await new Promise<{ ok: boolean; move?: number; nodes?: number; timeMs?: number }>(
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
    if (workerResult.ok && typeof workerResult.move === 'number') {
      const encoded = workerResult.move;
      return {
        row: encoded >= 0 ? Math.floor(encoded / 8) : -1,
        col: encoded >= 0 ? encoded % 8 : -1,
        pass: encoded < 0,
        engine: 'rust-wasm',
        nodes: workerResult.nodes ?? 0,
        timeMs: workerResult.timeMs ?? Math.round((performance.now() - start) * 10) / 10,
      };
    }
  }

  // Never block the main UI thread with the same full-depth search after a worker timeout
  if (!workerTimedOut) {
    const wasm = await loadOthelloWasm();
    if (wasm) {
      wasm.othello_reset_board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (board[r][c] !== 0) {
            wasm.othello_set_cell(r, c, board[r][c]);
          }
        }
      }
      const encoded = wasm.othello_best_move(depth, aiPlayer);
      const nodes = wasm.othello_get_last_nodes();
      return {
        row: encoded >= 0 ? Math.floor(encoded / 8) : -1,
        col: encoded >= 0 ? encoded % 8 : -1,
        pass: encoded < 0,
        engine: 'rust-wasm',
        nodes,
        timeMs: Math.round((performance.now() - start) * 10) / 10,
      };
    }
  }

  const fallback = othelloFallbackMove(board, aiPlayer);
  return {
    row: fallback?.row ?? -1,
    col: fallback?.col ?? -1,
    pass: !fallback,
    engine: 'ts-fallback',
    nodes: 1,
    timeMs: Math.round((performance.now() - start) * 10) / 10,
  };
}
