import { supabase } from '../supabase'
import { couplePair, fail, isMissingTable, withTimeout } from './core'
import { DOODLE_MAX_STROKES, normalizeStroke, type DoodleStroke } from '../doodle'
import { PUZZLE_COLS, PUZZLE_ROWS, placePiece } from '../puzzle'

/**
 * 接力画画 / 拼图接力的读写。
 *
 * 两张表都是「一对情侣一行」，写操作用 rev 乐观锁：
 * 提交时带 rev，撞车（对方刚好交棒）更新 0 行，由调用方重拉再试，
 * 这样绝不会把对方刚放下的那一步吞掉。
 */

/* ------------------------------ 接力画画 ------------------------------ */

export type DoodleRow = {
  member_a: string
  member_b: string
  strokes: DoodleStroke[]
  turn_owner: string
  rev: number
  started_at: string
  updated_at: string
}

function doodleRow(raw: Record<string, unknown>): DoodleRow {
  const list = Array.isArray(raw.strokes) ? (raw.strokes as unknown[]) : []
  const strokes = list
    .map((s) => normalizeStroke(s as DoodleStroke))
    .filter((s) => s.p.length >= 4)
    .slice(0, DOODLE_MAX_STROKES)
  return {
    member_a: String(raw.member_a ?? ''),
    member_b: String(raw.member_b ?? ''),
    strokes,
    turn_owner: String(raw.turn_owner ?? ''),
    rev: Number(raw.rev ?? 0),
    started_at: String(raw.started_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  }
}

export async function getCoupleDoodle(userA: string, userB: string): Promise<DoodleRow | null> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return null
  const { data, error } = await supabase
    .from('couple_doodles')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载画布')
  }
  return data ? doodleRow(data as Record<string, unknown>) : null
}

/** 还没有画布就建一块，第一笔轮到「我」 */
export async function ensureCoupleDoodle(
  userA: string,
  userB: string,
  me: string | null
): Promise<DoodleRow | null> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return null
  const existing = await getCoupleDoodle(a, b)
  if (existing) return existing

  const { error } = await withTimeout(
    supabase.from('couple_doodles').insert({
      member_a: a,
      member_b: b,
      strokes: [],
      turn_owner: me ?? a,
      rev: 0,
    }),
    15_000,
    '新建画布'
  )
  if (error && error.code !== '23505') {
    if (isMissingTable(error)) return null
    fail(error, '新建画布')
  }
  // 并发时对方先建好了：直接重读，不算错误
  return getCoupleDoodle(a, b)
}

/** 交棒：把本轮未提交的笔合并进去，并轮到对方。返回 false 表示撞车需重拉 */
export async function submitDoodleTurn(input: {
  row: DoodleRow
  strokes: readonly DoodleStroke[]
  nextTurnOwner: string
}): Promise<boolean> {
  const merged = [...input.row.strokes, ...input.strokes].slice(0, DOODLE_MAX_STROKES)
  const { data, error } = await withTimeout(
    supabase
      .from('couple_doodles')
      .update({
        strokes: merged,
        turn_owner: input.nextTurnOwner,
        rev: input.row.rev + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', input.row.member_a)
      .eq('member_b', input.row.member_b)
      .eq('rev', input.row.rev)
      .select('rev'),
    15_000,
    '交棒'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '交棒')
  }
  return Boolean(data?.length)
}

/**
 * 落笔即存：把整幅画的最新笔画写回数据库，轮主不变。
 * 之前笔画只在「交棒」时才落库，本地草稿换设备就丢 —— 换设备打开画布是空的。
 * 现在每画完一笔立刻保存，交棒只负责把轮主交给对方；
 * 撤销也走这里（把数组去掉最后一笔再存）。返回 false 表示撞车需重拉。
 */
export async function saveDoodleStrokes(input: { row: DoodleRow; strokes: DoodleStroke[] }): Promise<boolean> {
  const strokes = input.strokes.slice(0, DOODLE_MAX_STROKES)
  const { data, error } = await withTimeout(
    supabase
      .from('couple_doodles')
      .update({
        strokes,
        rev: input.row.rev + 1,
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', input.row.member_a)
      .eq('member_b', input.row.member_b)
      .eq('rev', input.row.rev)
      .select('rev'),
    15_000,
    '保存笔画'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '保存笔画')
  }
  return Boolean(data?.length)
}

/** 重新开始：清空笔画，轮到自己 */
export async function resetCoupleDoodle(row: DoodleRow, me: string | null): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase
      .from('couple_doodles')
      .update({
        strokes: [],
        turn_owner: me ?? row.member_a,
        rev: row.rev + 1,
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', row.member_a)
      .eq('member_b', row.member_b)
      .eq('rev', row.rev)
      .select('rev'),
    15_000,
    '重开画布'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '重开画布')
  }
  return Boolean(data?.length)
}

/* ------------------------------ 拼图接力 ------------------------------ */

export type PuzzleRow = {
  member_a: string
  member_b: string
  photo_url: string
  cols: number
  rows: number
  placed: number[]
  turn_owner: string
  rev: number
  completed_at: string | null
  created_at: string
  updated_at: string
}

function puzzleRow(raw: Record<string, unknown>): PuzzleRow {
  const total = PUZZLE_COLS * PUZZLE_ROWS
  const rawPlaced = Array.isArray(raw.placed) ? (raw.placed as unknown[]) : []
  const placed = rawPlaced
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < total)
  return {
    member_a: String(raw.member_a ?? ''),
    member_b: String(raw.member_b ?? ''),
    photo_url: String(raw.photo_url ?? ''),
    cols: Number(raw.cols ?? PUZZLE_COLS),
    rows: Number(raw.rows ?? PUZZLE_ROWS),
    placed: Array.from(new Set(placed)).sort((x, y) => x - y),
    turn_owner: String(raw.turn_owner ?? ''),
    rev: Number(raw.rev ?? 0),
    completed_at: raw.completed_at ? String(raw.completed_at) : null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  }
}

export async function getCouplePuzzle(userA: string, userB: string): Promise<PuzzleRow | null> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return null
  const { data, error } = await supabase
    .from('couple_puzzles')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载拼图')
  }
  return data ? puzzleRow(data as Record<string, unknown>) : null
}

/** 开一局新拼图（会覆盖上一局）；返回 null 表示撞车或表未建 */
export async function startCouplePuzzle(input: {
  userA: string
  userB: string
  me: string | null
  photoUrl: string
  cols?: number
  rows?: number
}): Promise<PuzzleRow | null> {
  const [a, b] = couplePair(input.userA, input.userB)
  if (!a || !b || a === b || !input.photoUrl) return null
  const cols = Math.min(5, Math.max(2, Math.round(input.cols ?? PUZZLE_COLS)))
  const rows = Math.min(6, Math.max(2, Math.round(input.rows ?? PUZZLE_ROWS)))

  const existing = await getCouplePuzzle(a, b)
  if (existing) {
    const { data, error } = await withTimeout(
      supabase
        .from('couple_puzzles')
        .update({
          photo_url: input.photoUrl,
          cols,
          rows,
          placed: [],
          turn_owner: input.me ?? a,
          rev: existing.rev + 1,
          completed_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('member_a', a)
        .eq('member_b', b)
        .eq('rev', existing.rev)
        .select('rev'),
      15_000,
      '开始拼图'
    )
    if (error && !isMissingTable(error)) fail(error, '开始拼图')
    return data?.length ? getCouplePuzzle(a, b) : null
  }

  const { error } = await withTimeout(
    supabase.from('couple_puzzles').insert({
      member_a: a,
      member_b: b,
      photo_url: input.photoUrl,
      cols,
      rows,
      placed: [],
      turn_owner: input.me ?? a,
      rev: 0,
    }),
    15_000,
    '开始拼图'
  )
  if (error && error.code !== '23505') {
    if (isMissingTable(error)) return null
    fail(error, '开始拼图')
  }
  return getCouplePuzzle(a, b)
}

/** 归位一块：返回 false 表示撞车 / 这块已经被放过 */
export async function submitPuzzlePiece(input: {
  row: PuzzleRow
  piece: number
  nextTurnOwner: string
}): Promise<boolean> {
  const total = input.row.cols * input.row.rows
  const placed = placePiece(input.row.placed, input.piece, total)
  if (placed.length === input.row.placed.length) return false

  const complete = placed.length >= total
  const { data, error } = await withTimeout(
    supabase
      .from('couple_puzzles')
      .update({
        placed,
        turn_owner: input.nextTurnOwner,
        rev: input.row.rev + 1,
        completed_at: complete ? new Date().toISOString() : input.row.completed_at,
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', input.row.member_a)
      .eq('member_b', input.row.member_b)
      .eq('rev', input.row.rev)
      .select('rev'),
    15_000,
    '拼一块'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '拼一块')
  }
  return Boolean(data?.length)
}

/** 重摆同一张图（保留图片，清空进度） */
export async function resetCouplePuzzle(row: PuzzleRow, me: string | null): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase
      .from('couple_puzzles')
      .update({
        placed: [],
        turn_owner: me ?? row.member_a,
        rev: row.rev + 1,
        completed_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', row.member_a)
      .eq('member_b', row.member_b)
      .eq('rev', row.rev)
      .select('rev'),
    15_000,
    '重摆拼图'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '重摆拼图')
  }
  return Boolean(data?.length)
}
