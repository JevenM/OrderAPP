/**
 * 接力画画：纯计算。
 *
 * 只存矢量笔画，不存图片：一局的体积 = 笔画数 × 每笔点数 × 2 个整数，
 * 上限 48 笔、每笔 200 点，整局 jsonb 也就几十 KB，不占 Storage。
 * 坐标量化到 0..999（千分比），与画布实际像素无关，换设备也不会变形。
 */

/** 坐标上限：0..999 的千分比 */
export const DOODLE_COORD_MAX = 999
/** 一局最多 48 笔（16 轮 × 3 笔），与数据库 check 约束保持一致 */
export const DOODLE_MAX_STROKES = 48
/** 每人每轮最多画 3 笔 */
export const DOODLE_STROKES_PER_TURN = 3
/** 单笔最多 200 个点：按 4‰ 的步长抽稀，正常涂鸦足够，超大笔会自动截断 */
export const DOODLE_MAX_POINTS_PER_STROKE = 200
/** 相邻两点最小间距（千分比）：过滤掉手抖产生的密集点 */
export const DOODLE_MIN_STEP = 4

export type DoodleSide = 'a' | 'b'

export type DoodleStroke = {
  /** 展平的点序列 [x0,y0,x1,y1,...]，整数 0..999 */
  p: number[]
  /** 颜色下标，对应 DOODLE_COLORS */
  c: number
  /** 线宽档位下标，对应 DOODLE_WIDTHS */
  w: number
  /** 出自哪一侧（a = 排序后较小的 member） */
  m: DoodleSide
}

export const DOODLE_COLORS = ['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#0f172a']
export const DOODLE_WIDTHS = [3, 6, 12]

/** 归一化坐标（0..1）→ 千分比整数，越界一律夹到边界 */
export function toCanvasPoint(x: number, y: number, max = DOODLE_COORD_MAX): [number, number] {
  const clamp = (v: number) => {
    const n = Math.round(v * max)
    return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0
  }
  return [clamp(x), clamp(y)]
}

/**
 * 往一笔里追加一个点：离上一点太近就丢弃（手抖），
 * 点数到上限后直接停止追加，避免一笔把整局体积吃掉。
 */
export function appendPoint(points: number[], x: number, y: number): number[] {
  if (points.length >= DOODLE_MAX_POINTS_PER_STROKE * 2) return points
  const len = points.length
  if (len >= 2) {
    const dx = x - points[len - 2]
    const dy = y - points[len - 1]
    if (dx * dx + dy * dy < DOODLE_MIN_STEP * DOODLE_MIN_STEP) return points
  }
  return [...points, x, y]
}

/** 追加一笔；超过整局上限返回原数组（调用方据此提示「画满了」） */
export function appendStroke(strokes: readonly DoodleStroke[], stroke: DoodleStroke): DoodleStroke[] {
  if (strokes.length >= DOODLE_MAX_STROKES) return strokes.slice()
  if (stroke.p.length < 4) return strokes.slice()
  return [...strokes, normalizeStroke(stroke)]
}

/** 归一化：颜色/线宽夹到合法下标，点数取偶数 */
export function normalizeStroke(stroke: DoodleStroke): DoodleStroke {
  const points = stroke.p.slice(0, DOODLE_MAX_POINTS_PER_STROKE * 2)
  if (points.length % 2 !== 0) points.pop()
  return {
    p: points.map((n) => (Number.isFinite(n) ? Math.min(DOODLE_COORD_MAX, Math.max(0, Math.round(n))) : 0)),
    c: Math.min(DOODLE_COLORS.length - 1, Math.max(0, Math.round(stroke.c))),
    w: Math.min(DOODLE_WIDTHS.length - 1, Math.max(0, Math.round(stroke.w))),
    m: stroke.m === 'b' ? 'b' : 'a',
  }
}

/** 我在这对情侣里是 a 还是 b（pair 已按字面量升序） */
export function doodleSide(memberA: string, memberB: string, me: string | null): DoodleSide {
  if (!me || me === memberB) return 'b'
  return me === memberA ? 'a' : 'b'
}

/** 是否轮到我画 */
export function isMyTurn(turnOwner: string | null, me: string | null): boolean {
  return Boolean(turnOwner && me && turnOwner === me)
}

/** 已经画了几轮（向下取整，交棒一次算一轮） */
export function doodleRounds(strokes: readonly DoodleStroke[]): number {
  return Math.ceil(strokes.length / DOODLE_STROKES_PER_TURN)
}

/** 本局是否已经画满 */
export function doodleFull(strokes: readonly DoodleStroke[]): boolean {
  return strokes.length >= DOODLE_MAX_STROKES
}

/**
 * 当前轮次里「我这一侧」已经画了几笔：从末尾数连续同侧的笔画。
 * 轮次严格交替（a→b→a…），同一轮的笔画一定都连在数组末尾，
 * 所以这个算法在任何设备上算出来都一致 —— 落笔即存之后，
 * 「本轮还能画几笔」不再依赖本地草稿，换设备也不会重置额度。
 */
export function turnStrokesOf(strokes: readonly DoodleStroke[], side: DoodleSide): number {
  let count = 0
  for (let i = strokes.length - 1; i >= 0; i--) {
    if (strokes[i].m !== side) break
    count++
  }
  return count
}
