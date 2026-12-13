import { describe, expect, it } from 'vitest'
import { SCRATCH_ODDS, SCRATCH_ODDS_BY_LUCK, SCRATCH_POOL, oddsOf } from './scratchThemes'

const winRate = (o: { big: number; small: number }) => o.big + o.small

describe('刮刮乐概率与奖池', () => {
  it('默认与具名概率之和都等于 1', () => {
    expect(SCRATCH_ODDS.big + SCRATCH_ODDS.small + SCRATCH_ODDS.none).toBeCloseTo(1)
    for (const odds of Object.values(SCRATCH_ODDS_BY_LUCK)) {
      expect(odds.big + odds.small + odds.none).toBeCloseTo(1)
    }
  })

  it('默认概率严格为大奖 1% / 小奖 30% / 谢谢参与 69%', () => {
    expect(SCRATCH_ODDS).toEqual({ big: 0.01, small: 0.3, none: 0.69 })
    // 大奖概率对所有档位固定 1%，档位差异只体现在小奖上
    for (const odds of Object.values(SCRATCH_ODDS_BY_LUCK)) {
      expect(odds.big).toBe(SCRATCH_ODDS.big)
    }
  })

  it('高档位中奖率高于低档位', () => {
    expect(winRate(oddsOf('high'))).toBeGreaterThan(winRate(oddsOf('low')))
  })

  it('未知档位（含旧会话）回退默认概率', () => {
    expect(oddsOf('随便什么昵称')).toEqual(SCRATCH_ODDS)
    expect(oddsOf()).toEqual(SCRATCH_ODDS)
  })

  it('奖项金额 20.00~1000.00、精确到分、互不重复', () => {
    const amounts = [...SCRATCH_POOL.big, ...SCRATCH_POOL.small].map((text) => {
      const m = /^红包 (\d+\.\d{2}) ¥$/.exec(text)
      expect(m, `金额格式不合法：${text}`).not.toBeNull()
      return Number(m![1])
    })
    expect(Math.min(...amounts)).toBe(20)
    expect(Math.max(...amounts)).toBe(1000)
    expect(new Set(amounts).size).toBe(amounts.length)
  })
})
