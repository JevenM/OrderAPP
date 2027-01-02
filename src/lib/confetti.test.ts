import { describe, expect, it } from 'vitest'
import { makeConfettiBits } from './confetti'

describe('庆祝彩带粒子参数', () => {
  it('默认 16 条，emoji 来自池内，位置与尺寸在合理区间', () => {
    const bits = makeConfettiBits()
    expect(bits).toHaveLength(16)
    const pool = new Set(['💖', '✨', '🌸', '🎉', '💝', '💕'])
    for (const b of bits) {
      expect(pool.has(b.emoji)).toBe(true)
      const left = Number.parseFloat(b.left)
      expect(left).toBeGreaterThanOrEqual(4)
      expect(left).toBeLessThanOrEqual(94)
      expect(Number.parseFloat(b.delay)).toBeGreaterThanOrEqual(0)
      expect(Number.parseFloat(b.size)).toBeGreaterThanOrEqual(16)
    }
  })

  it('支持自定义条数', () => {
    expect(makeConfettiBits(5)).toHaveLength(5)
  })
})
