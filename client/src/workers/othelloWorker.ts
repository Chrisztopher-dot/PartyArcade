/// <reference lib="webworker" />
export type OthelloCell = 0 | 1 | 2;
export type OthelloBoard = OthelloCell[][];

interface OthelloWasmExports {
  othello_reset_board: () => void;
  othello_set_cell: (row: number, col: number, val: number) => void;
  othello_best_move: (depth: number, aiPlayer: number) => number;
  othello_get_last_nodes: () => number;
}

interface WorkerRequest {
  id: number;
  board: OthelloBoard;
  depth: number;
  aiPlayer: 1 | 2;
}

let cachedExports: OthelloWasmExports | null = null;
let loadingPromise: Promise<OthelloWasmExports | null> | null = null;

async function ensureWasm(): Promise<OthelloWasmExports | null> {
  if (cachedExports) return cachedExports;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    try {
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

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, board, depth, aiPlayer } = event.data;
  try {
    const start = performance.now();
    const wasm = await ensureWasm();

    if (!wasm) {
      self.postMessage({ id, ok: false });
      return;
    }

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
    self.postMessage({
      id,
      ok: true,
      move: encoded,
      nodes,
      timeMs: Math.round((performance.now() - start) * 10) / 10,
    });
  } catch {
    self.postMessage({ id, ok: false });
  }
};
