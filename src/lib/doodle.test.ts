import { describe, expect, it } from 'vitest'
import {
  DOODLE_MAX_POINTS_PER_STROKE,
  DOODLE_MAX_STROKES,
  appendPoint,
  appendStroke,
  doodleRounds,
  doodleSide,
  isMyTurn,
  normalizeStroke,
  toCanvasPoint,
  turnStrokesOf,
  type DoodleStroke,
} from './doodle'

const stroke = (patch: Partial<DoodleStroke> = {}): DoodleStroke => ({
  p: [0, 0, 100, 100],
  c: 0,
  w: 0,
  m: 'a',
  ...patch,
})

describe('接力画画', () => {
  it('归一化坐标夹到 0..999，非数值按 0', () => {
    expect(toCanvasPoint(0.5, 1)).toEqual([500, 999])
    expect(toCanvasPoint(-1, 2)).toEqual([0, 999])
    expect(toCanvasPoint(Number.NaN, 0.25)).toEqual([0, 250])
  })

  it('相邻太近的点被丢弃，手抖不会灌满数据', () => {
    let points = appendPoint([], 100, 100)
    expect(points).toEqual([100, 100])
    points = appendPoint(points, 101, 101)
    expect(points).toEqual([100, 100])
    points = appendPoint(points, 120, 120)
    expect(points).toEqual([100, 100, 120, 120])
  })

  it('单笔点数有上限，超出后不再追加', () => {
    let points: number[] = []
    for (let i = 0; i < DOODLE_MAX_POINTS_PER_STROKE + 50; i += 1) {
      points = appendPoint(points, i * 4, i * 4)
    }
    expect(points.length).toBe(DOODLE_MAX_POINTS_PER_STROKE * 2)
  })

  it('整局最多 48 笔，满了返回原数组', () => {
    const full = Array.from({ length: DOODLE_MAX_STROKES }, () => stroke())
    expect(appendStroke(full, stroke())).toHaveLength(DOODLE_MAX_STROKES)
    expect(appendStroke([], stroke())).toHaveLength(1)
  })

  it('少于两个点的笔不记录（点了没拖动）', () => {
    expect(appendStroke([], stroke({ p: [10, 10] }))).toHaveLength(0)
  })

  it('颜色与线宽下标越界会被夹住', () => {
    const s = normalizeStroke(stroke({ c: 99, w: -3 }))
    expect(s.c).toBe(5)
    expect(s.w).toBe(0)
  })

  it('a/b 侧判定与轮次', () => {
    expect(doodleSide('m1', 'm2', 'm1')).toBe('a')
    expect(doodleSide('m2', 'm1', 'm1')).toBe('b')
    expect(doodleSide('m1', 'm2', null)).toBe('b')
    expect(isMyTurn('u1', 'u1')).toBe(true)
    expect(isMyTurn('u1', 'u2')).toBe(false)
    expect(doodleRounds([stroke(), stroke(), stroke(), stroke()])).toBe(2)
  })

  it('本轮笔数 = 末尾连续同侧的笔画（落笔即存后换设备也一致）', () => {
    // a 画 2 笔：本轮还剩 1 笔
    expect(turnStrokesOf([stroke({ m: 'a' }), stroke({ m: 'a' })], 'a')).toBe(2)
    expect(turnStrokesOf([stroke({ m: 'a' }), stroke({ m: 'a' })], 'b')).toBe(0)
    // a3 笔 → b3 笔 → a1 笔：a 本轮 1 笔，b 本轮 0 笔
    const turns = [
      stroke({ m: 'a' }),
      stroke({ m: 'a' }),
      stroke({ m: 'a' }),
      stroke({ m: 'b' }),
      stroke({ m: 'b' }),
      stroke({ m: 'b' }),
      stroke({ m: 'a' }),
    ]
    expect(turnStrokesOf(turns, 'a')).toBe(1)
    expect(turnStrokesOf(turns, 'b')).toBe(0)
    expect(turnStrokesOf([], 'a')).toBe(0)
    // b 交棒没画（0 笔）再轮回 a：a 的本轮从新笔开始算
    const passThrough = [stroke({ m: 'a' }), stroke({ m: 'b' }), stroke({ m: 'b' }), stroke({ m: 'b' })]
    expect(turnStrokesOf(passThrough, 'b')).toBe(3)
  })
})
