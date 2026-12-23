//! Zero-dependency Rust -> WebAssembly Connect Four AI engine.
//! Uses Negamax with Alpha-Beta Pruning, center-column move ordering,
//! and sliding 4-cell window heuristics.

use std::sync::atomic::{AtomicU32, Ordering};

const ROWS: usize = 6;
const COLS: usize = 7;
const COL_ORDER: [usize; COLS] = [3, 2, 4, 1, 5, 0, 6];
const INF: i32 = 1_000_000;

static mut BOARD: [[u8; COLS]; ROWS] = [[0; COLS]; ROWS];
static LAST_NODES: AtomicU32 = AtomicU32::new(0);

#[inline]
fn check_winner(board: &[[u8; COLS]; ROWS], player: u8) -> bool {
    // Horizontal
    for r in 0..ROWS {
        for c in 0..=(COLS - 4) {
            if board[r][c] == player
                && board[r][c + 1] == player
                && board[r][c + 2] == player
                && board[r][c + 3] == player
            {
                return true;
            }
        }
    }
    // Vertical
    for c in 0..COLS {
        for r in 0..=(ROWS - 4) {
            if board[r][c] == player
                && board[r + 1][c] == player
                && board[r + 2][c] == player
                && board[r + 3][c] == player
            {
                return true;
            }
        }
    }
    // Diagonal down-right
    for r in 0..=(ROWS - 4) {
        for c in 0..=(COLS - 4) {
            if board[r][c] == player
                && board[r + 1][c + 1] == player
                && board[r + 2][c + 2] == player
                && board[r + 3][c + 3] == player
            {
                return true;
            }
        }
    }
    // Diagonal up-right
    for r in 3..ROWS {
        for c in 0..=(COLS - 4) {
            if board[r][c] == player
                && board[r - 1][c + 1] == player
                && board[r - 2][c + 2] == player
                && board[r - 3][c + 3] == player
            {
                return true;
            }
        }
    }
    false
}

#[inline]
fn next_open_row(board: &[[u8; COLS]; ROWS], col: usize) -> Option<usize> {
    for r in (0..ROWS).rev() {
        if board[r][col] == 0 {
            return Some(r);
        }
    }
    None
}

#[inline]
fn score_window(window: [u8; 4], me: u8, opp: u8) -> i32 {
    let mut my_cnt = 0;
    let mut opp_cnt = 0;
    let mut empty = 0;
    for cell in window {
        if cell == me {
            my_cnt += 1;
        } else if cell == opp {
            opp_cnt += 1;
        } else {
            empty += 1;
        }
    }
    if my_cnt == 4 {
        10_000
    } else if my_cnt == 3 && empty == 1 {
        90
    } else if my_cnt == 2 && empty == 2 {
        12
    } else if opp_cnt == 3 && empty == 1 {
        -110
    } else if opp_cnt == 2 && empty == 2 {
        -10
    } else {
        0
    }
}

fn evaluate(board: &[[u8; COLS]; ROWS], me: u8) -> i32 {
    let opp = if me == 1 { 2 } else { 1 };
    let mut score = 0;

    // Strong center column control bonus
    for r in 0..ROWS {
        if board[r][3] == me {
            score += 6;
        } else if board[r][3] == opp {
            score -= 6;
        }
    }

    // Horizontal windows
    for r in 0..ROWS {
        for c in 0..=(COLS - 4) {
            score += score_window(
                [board[r][c], board[r][c + 1], board[r][c + 2], board[r][c + 3]],
                me,
                opp,
            );
        }
    }
    // Vertical windows
    for c in 0..COLS {
        for r in 0..=(ROWS - 4) {
            score += score_window(
                [board[r][c], board[r + 1][c], board[r + 2][c], board[r + 3][c]],
                me,
                opp,
            );
        }
    }
    // Diagonal down-right
    for r in 0..=(ROWS - 4) {
        for c in 0..=(COLS - 4) {
            score += score_window(
                [
                    board[r][c],
                    board[r + 1][c + 1],
                    board[r + 2][c + 2],
                    board[r + 3][c + 3],
                ],
                me,
                opp,
            );
        }
    }
    // Diagonal up-right
    for r in 3..ROWS {
        for c in 0..=(COLS - 4) {
            score += score_window(
                [
                    board[r][c],
                    board[r - 1][c + 1],
                    board[r - 2][c + 2],
                    board[r - 3][c + 3],
                ],
                me,
                opp,
            );
        }
    }

    score
}

fn negamax(
    board: &mut [[u8; COLS]; ROWS],
    depth: u32,
    mut alpha: i32,
    beta: i32,
    current: u8,
    nodes: &mut u32,
) -> i32 {
    *nodes = nodes.saturating_add(1);
    let opp = if current == 1 { 2 } else { 1 };

    if check_winner(board, opp) {
        return -(INF - (20 - depth as i32) * 100);
    }

    let mut has_move = false;
    for &c in &COL_ORDER {
        if next_open_row(board, c).is_some() {
            has_move = true;
            break;
        }
    }
    if !has_move {
        return 0;
    }
    if depth == 0 {
        return evaluate(board, current);
    }

    let mut best = -INF;
    for &col in &COL_ORDER {
        if let Some(row) = next_open_row(board, col) {
            board[row][col] = current;
            let val = -negamax(board, depth - 1, -beta, -alpha, opp, nodes);
            board[row][col] = 0;

            if val > best {
                best = val;
            }
            if val > alpha {
                alpha = val;
            }
            if alpha >= beta {
                break;
            }
        }
    }
    best
}

pub fn find_best_move(board: &mut [[u8; COLS]; ROWS], depth: u32, ai_player: u8) -> (i32, u32) {
    let clamped_depth = depth.clamp(1, 7);
    let opp = if ai_player == 1 { 2 } else { 1 };
    let mut nodes: u32 = 0;
    let mut best_col: i32 = -1;
    let mut best_score = -INF - 1;

    // 1. Immediate winning move shortcut
    for &col in &COL_ORDER {
        if let Some(row) = next_open_row(board, col) {
            board[row][col] = ai_player;
            let wins = check_winner(board, ai_player);
            board[row][col] = 0;
            if wins {
                return (col as i32, 1);
            }
        }
    }

    // 2. Full alpha-beta negamax search
    for &col in &COL_ORDER {
        if let Some(row) = next_open_row(board, col) {
            board[row][col] = ai_player;
            let score = -negamax(board, clamped_depth - 1, -INF, INF, opp, &mut nodes);
            board[row][col] = 0;
            if score > best_score {
                best_score = score;
                best_col = col as i32;
            }
        }
    }

    (best_col, nodes)
}

#[no_mangle]
pub extern "C" fn reset_board() {
    unsafe {
        BOARD = [[0; COLS]; ROWS];
    }
    LAST_NODES.store(0, Ordering::Relaxed);
}

#[no_mangle]
pub extern "C" fn set_cell(row: u32, col: u32, val: u32) {
    let r = row as usize;
    let c = col as usize;
    if r < ROWS && c < COLS && val <= 2 {
        unsafe {
            BOARD[r][c] = val as u8;
        }
    }
}

#[no_mangle]
pub extern "C" fn best_move(depth: u32, ai_player: u32) -> i32 {
    if ai_player != 1 && ai_player != 2 {
        return -1;
    }
    let mut snapshot = unsafe { BOARD };
    let (col, nodes) = find_best_move(&mut snapshot, depth, ai_player as u8);
    LAST_NODES.store(nodes, Ordering::Relaxed);
    col
}

#[no_mangle]
pub extern "C" fn get_last_nodes() -> u32 {
    LAST_NODES.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_immediate_win() {
        let mut board = [[0u8; COLS]; ROWS];
        board[5][0] = 2;
        board[5][1] = 2;
        board[5][2] = 2;
        let (col, _) = find_best_move(&mut board, 4, 2);
        assert_eq!(col, 3);
    }

    #[test]
    fn blocks_opponent_threat() {
        let mut board = [[0u8; COLS]; ROWS];
        board[5][0] = 1;
        board[5][1] = 1;
        board[5][2] = 1;
        let (col, _) = find_best_move(&mut board, 4, 2);
        assert_eq!(col, 3);
    }

    #[test]
    fn prefers_center_on_empty_board() {
        let mut board = [[0u8; COLS]; ROWS];
        let (col, nodes) = find_best_move(&mut board, 4, 2);
        assert_eq!(col, 3);
        assert!(nodes > 10);
    }
}
