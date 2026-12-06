/**
 * 拼图接力：纯计算。
 *
 * 玩法是「轮流点亮」而不是拖拽：轮到你时点一块碎片，它就自动归位。
 * 好处是移动端零拖拽、零挫败，也不需要在库里存「某块放在某个格子」的二维状态，
 * 只存已归位的编号数组（最多 12 个整数）。
 */

export const PUZZLE_COLS = 3
export const PUZZLE_ROWS = 4
export const PUZZLE_PIECES = PUZZLE_COLS * PUZZLE_ROWS

/** 碎片编号 → 在网格里的行列 */
export function pieceGrid(
  index: number,
  cols: number = PUZZLE_COLS,
  rows: number = PUZZLE_ROWS
): { row: number; col: number } {
  const safe = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0
  return { row: Math.floor(safe / cols) % rows, col: safe % cols }
}

/** 还差哪些碎片（0..total-1 里不在 placed 中的） */
export function remainingPieces(
  placed: readonly number[],
  total: number = PUZZLE_PIECES
): number[] {
  const done = new Set(placed)
  const rest: number[] = []
  for (let i = 0; i < total; i += 1) if (!done.has(i)) rest.push(i)
  return rest
}

/** 拼完了吗 */
export function isPuzzleComplete(placed: readonly number[], total: number = PUZZLE_PIECES): boolean {
  return placed.length >= total
}

/** 能不能放这一块：必须是合法编号、且还没归位 */
export function canPlacePiece(
  placed: readonly number[],
  piece: number,
  total: number = PUZZLE_PIECES
): boolean {
  return Number.isInteger(piece) && piece >= 0 && piece < total && !placed.includes(piece)
}

/** 归位一块：返回新数组，非法输入原样返回 */
export function placePiece(
  placed: readonly number[],
  piece: number,
  total: number = PUZZLE_PIECES
): number[] {
  if (!canPlacePiece(placed, piece, total)) return placed.slice()
  return [...placed, piece].sort((a, b) => a - b)
}

/**
 * 确定性洗牌：同一张图在任何设备上算出的碎片顺序都一样，
 * 所以「碎片区」的顺序不用落库，也不会两端不一致。
 * FNV-1a 取种子 + LCG 驱动 Fisher-Yates。
 */
export function seededOrder<T>(items: readonly T[], seed: string): T[] {
  const out = items.slice()
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  let state = h >>> 0
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

/**
 * 用 CSS background-position 切图：同一个 div 铺满整张图，
 * 只露出第 index 块那一格。返回百分比，可直接拼进 style。
 */
export function pieceBackground(
  index: number,
  cols: number = PUZZLE_COLS,
  rows: number = PUZZLE_ROWS
): { x: number; y: number } {
  const { row, col } = pieceGrid(index, cols, rows)
  return {
    x: cols > 1 ? (col / (cols - 1)) * 100 : 0,
    y: rows > 1 ? (row / (rows - 1)) * 100 : 0,
  }
}
