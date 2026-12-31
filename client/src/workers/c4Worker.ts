/// <reference lib="webworker" />
export type CellValue = 0 | 1 | 2;
export type ConnectFourBoard = CellValue[][];

interface WasmExports {
  reset_board: () => void;
  set_cell: (row: number, col: number, val: number) => void;
  best_move: (depth: number, aiPlayer: number) => number;
  get_last_nodes: () => number;
}

interface WorkerRequest {
  id: number;
  board: ConnectFourBoard;
  depth: number;
  aiPlayer: CellValue;
}

let cachedExports: WasmExports | null = null;
let loadingPromise: Promise<WasmExports | null> | null = null;

async function ensureWasm(): Promise<WasmExports | null> {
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

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, board, depth, aiPlayer } = event.data;
  try {
    const start = performance.now();
    const wasm = await ensureWasm();

    if (!wasm) {
      self.postMessage({ id, ok: false });
      return;
    }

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
    self.postMessage({
      id,
      ok: true,
      col,
      nodes,
      timeMs: Math.round((performance.now() - start) * 10) / 10,
    });
  } catch {
    self.postMessage({ id, ok: false });
  }
};
