//! Zero-dependency Rust -> WebAssembly Connect Four AI engine.
//! Uses Negamax with Alpha-Beta Pruning, center-column move ordering,
//! and sliding 4-cell window heuristics.

use std::sync::atomic::{AtomicU32, AtomicU8, Ordering};

const ROWS: usize = 6;
const COLS: usize = 7;
const COL_ORDER: [usize; COLS] = [3, 2, 4, 1, 5, 0, 6];
const INF: i32 = 1_000_000;

static BOARD: [[AtomicU8; COLS]; ROWS] = [const { [const { AtomicU8::new(0) }; COLS] }; ROWS];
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

#[unsafe(no_mangle)]
pub extern "C" fn reset_board() {
    for row in &BOARD {
        for cell in row {
            cell.store(0, Ordering::Relaxed);
        }
    }
    LAST_NODES.store(0, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
pub extern "C" fn set_cell(row: u32, col: u32, val: u32) {
    let r = row as usize;
    let c = col as usize;
    if r < ROWS && c < COLS && val <= 2 {
        BOARD[r][c].store(val as u8, Ordering::Relaxed);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn best_move(depth: u32, ai_player: u32) -> i32 {
    if ai_player != 1 && ai_player != 2 {
        return -1;
    }
    let mut snapshot = [[0u8; COLS]; ROWS];
    for r in 0..ROWS {
        for c in 0..COLS {
            snapshot[r][c] = BOARD[r][c].load(Ordering::Relaxed);
        }
    }
    let (col, nodes) = find_best_move(&mut snapshot, depth, ai_player as u8);
    LAST_NODES.store(nodes, Ordering::Relaxed);
    col
}

#[unsafe(no_mangle)]
pub extern "C" fn get_last_nodes() -> u32 {
    LAST_NODES.load(Ordering::Relaxed)
}

// =========================================================================
// Othello (Reversi) AI Engine — Zero-dependency Negamax + Alpha-Beta
// =========================================================================

pub const OTHELLO_SIZE: usize = 8;
const OTHELLO_DIRS: [(i32, i32); 8] = [
    (-1, -1), (-1, 0), (-1, 1),
    (0, -1),           (0, 1),
    (1, -1),  (1, 0),  (1, 1),
];

const OTHELLO_WEIGHTS: [[i32; OTHELLO_SIZE]; OTHELLO_SIZE] = [
    [120, -20, 20,  5,  5, 20, -20, 120],
    [-20, -40, -5, -5, -5, -5, -40, -20],
    [ 20,  -5, 15,  3,  3, 15,  -5,  20],
    [  5,  -5,  3,  3,  3,  3,  -5,   5],
    [  5,  -5,  3,  3,  3,  3,  -5,   5],
    [ 20,  -5, 15,  3,  3, 15,  -5,  20],
    [-20, -40, -5, -5, -5, -5, -40, -20],
    [120, -20, 20,  5,  5, 20, -20, 120],
];

static OTHELLO_BOARD: [[AtomicU8; OTHELLO_SIZE]; OTHELLO_SIZE] =
    [const { [const { AtomicU8::new(0) }; OTHELLO_SIZE] }; OTHELLO_SIZE];
static OTHELLO_LAST_NODES: AtomicU32 = AtomicU32::new(0);

#[inline]
fn othello_opp(player: u8) -> u8 {
    if player == 1 { 2 } else { 1 }
}

fn othello_flips_in_dir(
    board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    row: usize,
    col: usize,
    dr: i32,
    dc: i32,
    player: u8,
) -> usize {
    let opp = othello_opp(player);
    let mut r = row as i32 + dr;
    let mut c = col as i32 + dc;
    let mut count = 0usize;
    while r >= 0 && r < OTHELLO_SIZE as i32 && c >= 0 && c < OTHELLO_SIZE as i32 {
        let cell = board[r as usize][c as usize];
        if cell == opp {
            count += 1;
        } else if cell == player {
            return count;
        } else {
            return 0;
        }
        r += dr;
        c += dc;
    }
    0
}

pub fn othello_is_valid_move(
    board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    row: usize,
    col: usize,
    player: u8,
) -> bool {
    if board[row][col] != 0 {
        return false;
    }
    for &(dr, dc) in &OTHELLO_DIRS {
        if othello_flips_in_dir(board, row, col, dr, dc, player) > 0 {
            return true;
        }
    }
    false
}

pub fn othello_apply_move(
    board: &mut [[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    row: usize,
    col: usize,
    player: u8,
) -> bool {
    if board[row][col] != 0 {
        return false;
    }
    let mut flipped_any = false;
    for &(dr, dc) in &OTHELLO_DIRS {
        let n = othello_flips_in_dir(board, row, col, dr, dc, player);
        if n > 0 {
            flipped_any = true;
            let mut r = row as i32 + dr;
            let mut c = col as i32 + dc;
            for _ in 0..n {
                board[r as usize][c as usize] = player;
                r += dr;
                c += dc;
            }
        }
    }
    if flipped_any {
        board[row][col] = player;
    }
    flipped_any
}

fn othello_legal_moves(
    board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    player: u8,
) -> Vec<(usize, usize)> {
    let mut moves = Vec::with_capacity(16);
    for r in 0..OTHELLO_SIZE {
        for c in 0..OTHELLO_SIZE {
            if othello_is_valid_move(board, r, c, player) {
                moves.push((r, c));
            }
        }
    }
    // Order moves by positional weight descending for faster alpha-beta pruning
    moves.sort_by(|a, b| OTHELLO_WEIGHTS[b.0][b.1].cmp(&OTHELLO_WEIGHTS[a.0][a.1]));
    moves
}

fn othello_count_discs(board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE]) -> (i32, i32) {
    let mut p1 = 0i32;
    let mut p2 = 0i32;
    for r in 0..OTHELLO_SIZE {
        for c in 0..OTHELLO_SIZE {
            if board[r][c] == 1 {
                p1 += 1;
            } else if board[r][c] == 2 {
                p2 += 1;
            }
        }
    }
    (p1, p2)
}

fn othello_evaluate(board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE], me: u8) -> i32 {
    let opp = othello_opp(me);
    let mut pos_score = 0i32;
    let mut my_discs = 0i32;
    let mut opp_discs = 0i32;

    for r in 0..OTHELLO_SIZE {
        for c in 0..OTHELLO_SIZE {
            let cell = board[r][c];
            if cell == me {
                pos_score += OTHELLO_WEIGHTS[r][c];
                my_discs += 1;
            } else if cell == opp {
                pos_score -= OTHELLO_WEIGHTS[r][c];
                opp_discs += 1;
            }
        }
    }

    let total_discs = my_discs + opp_discs;
    let my_mob = othello_legal_moves(board, me).len() as i32;
    let opp_mob = othello_legal_moves(board, opp).len() as i32;
    let mob_score = (my_mob - opp_mob) * 14;

    // Emphasize disc parity strongly during endgame (>= 50 discs)
    let parity_weight = if total_discs >= 50 { 16 } else { 1 };
    let parity_score = (my_discs - opp_discs) * parity_weight;

    // Corner adjacency bonus/penalty reduction once corner is occupied
    let corners = [(0, 0), (0, 7), (7, 0), (7, 7)];
    let mut corner_bonus = 0i32;
    for &(cr, cc) in &corners {
        if board[cr][cc] == me {
            corner_bonus += 45;
        } else if board[cr][cc] == opp {
            corner_bonus -= 45;
        }
    }

    pos_score + mob_score + parity_score + corner_bonus
}

fn othello_negamax(
    board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    depth: u32,
    mut alpha: i32,
    beta: i32,
    current: u8,
    passed_prev: bool,
    nodes: &mut u32,
) -> i32 {
    *nodes = nodes.saturating_add(1);
    let moves = othello_legal_moves(board, current);
    let opp = othello_opp(current);

    if moves.is_empty() {
        if passed_prev {
            // Game over — exact disc differential
            let (p1, p2) = othello_count_discs(board);
            let diff = if current == 1 { p1 - p2 } else { p2 - p1 };
            return if diff > 0 {
                100_000 + diff
            } else if diff < 0 {
                -100_000 + diff
            } else {
                0
            };
        }
        return -othello_negamax(board, depth, -beta, -alpha, opp, true, nodes);
    }

    if depth == 0 {
        return othello_evaluate(board, current);
    }

    let mut best = -INF;
    for (r, c) in moves {
        let mut next = *board;
        othello_apply_move(&mut next, r, c, current);
        let val = -othello_negamax(&next, depth - 1, -beta, -alpha, opp, false, nodes);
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
    best
}

pub fn othello_find_best_move(
    board: &[[u8; OTHELLO_SIZE]; OTHELLO_SIZE],
    depth: u32,
    ai_player: u8,
) -> (i32, u32) {
    let clamped_depth = depth.clamp(1, 5);
    let moves = othello_legal_moves(board, ai_player);
    if moves.is_empty() {
        return (-1, 1);
    }
    if moves.len() == 1 {
        let (r, c) = moves[0];
        return ((r * OTHELLO_SIZE + c) as i32, 1);
    }

    let opp = othello_opp(ai_player);
    let mut nodes: u32 = 0;
    let mut best_move: i32 = -1;
    let mut best_score = -INF - 1;
    let mut alpha = -INF;

    for (r, c) in moves {
        let mut next = *board;
        othello_apply_move(&mut next, r, c, ai_player);
        let score = -othello_negamax(&next, clamped_depth - 1, -INF, -alpha, opp, false, &mut nodes);
        if score > best_score {
            best_score = score;
            best_move = (r * OTHELLO_SIZE + c) as i32;
        }
        if score > alpha {
            alpha = score;
        }
    }

    (best_move, nodes)
}

#[unsafe(no_mangle)]
pub extern "C" fn othello_reset_board() {
    for row in &OTHELLO_BOARD {
        for cell in row {
            cell.store(0, Ordering::Relaxed);
        }
    }
    OTHELLO_LAST_NODES.store(0, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
pub extern "C" fn othello_set_cell(row: u32, col: u32, val: u32) {
    let r = row as usize;
    let c = col as usize;
    if r < OTHELLO_SIZE && c < OTHELLO_SIZE && val <= 2 {
        OTHELLO_BOARD[r][c].store(val as u8, Ordering::Relaxed);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn othello_best_move(depth: u32, ai_player: u32) -> i32 {
    if ai_player != 1 && ai_player != 2 {
        return -1;
    }
    let mut snapshot = [[0u8; OTHELLO_SIZE]; OTHELLO_SIZE];
    for r in 0..OTHELLO_SIZE {
        for c in 0..OTHELLO_SIZE {
            snapshot[r][c] = OTHELLO_BOARD[r][c].load(Ordering::Relaxed);
        }
    }
    let (mv, nodes) = othello_find_best_move(&snapshot, depth, ai_player as u8);
    OTHELLO_LAST_NODES.store(nodes, Ordering::Relaxed);
    mv
}

#[unsafe(no_mangle)]
pub extern "C" fn othello_get_last_nodes() -> u32 {
    OTHELLO_LAST_NODES.load(Ordering::Relaxed)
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

    fn initial_othello() -> [[u8; OTHELLO_SIZE]; OTHELLO_SIZE] {
        let mut b = [[0u8; OTHELLO_SIZE]; OTHELLO_SIZE];
        b[3][3] = 2;
        b[3][4] = 1;
        b[4][3] = 1;
        b[4][4] = 2;
        b
    }

    #[test]
    fn othello_initial_legal_moves_and_flip() {
        let mut b = initial_othello();
        let moves = othello_legal_moves(&b, 1);
        assert_eq!(moves.len(), 4);
        assert!(othello_apply_move(&mut b, 2, 3, 1));
        assert_eq!(b[2][3], 1);
        assert_eq!(b[3][3], 1);
    }

    #[test]
    fn othello_ai_prefers_corner_capture() {
        let mut b = initial_othello();
        // Set up top-left corner capture opportunity for player 2
        b[0][1] = 1;
        b[0][2] = 2;
        let (mv, nodes) = othello_find_best_move(&b, 3, 2);
        assert_eq!(mv, 0); // (0, 0) corner!
        assert!(nodes >= 1);
    }

    #[test]
    fn othello_returns_pass_when_no_moves() {
        let b = [[1u8; OTHELLO_SIZE]; OTHELLO_SIZE];
        let (mv, _) = othello_find_best_move(&b, 3, 2);
        assert_eq!(mv, -1);
    }

    #[test]
    fn othello_diagonal_flip_works() {
        let mut b = [[0u8; OTHELLO_SIZE]; OTHELLO_SIZE];
        b[0][0] = 1;
        b[1][1] = 2;
        b[2][2] = 2;
        assert!(othello_apply_move(&mut b, 3, 3, 1));
        assert_eq!(b[1][1], 1);
        assert_eq!(b[2][2], 1);
        assert_eq!(b[3][3], 1);
    }
}
