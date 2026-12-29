import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SCRATCH_ODDS,
  SCRATCH_ODDS_BY_LUCK,
  SCRATCH_PLAYS,
  SCRATCH_PLAY_RULES,
  SCRATCH_POOL,
  SCRATCH_SUM_TARGET_MAX,
  SCRATCH_SUM_TARGET_MIN,
  SCRATCH_SYMBOLS,
  drawScratchCells,
  oddsOf,
  playOf,
  ruleOf,
  type ScratchPlay,
} from './scratchThemes'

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

describe('刮刮乐玩法', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(SCRATCH_PLAYS.map((p) => p.id))('%s 中奖票的格子符合规则', (play: ScratchPlay) => {
    // roll 落在 1% 大奖区间内，所有随机取值都稳定，便于断言
    vi.spyOn(Math, 'random').mockReturnValue(0.005)
    const draw = drawScratchCells(null, play)
    const wins = draw.cells.filter((c) => c.win)

    expect(draw.play).toBe(play)
    expect(draw.rule).toBe(SCRATCH_PLAY_RULES[play])
    expect(draw.tier).toBe('big')
    expect(draw.cells).toHaveLength(9)
    expect(wins.length).toBeGreaterThan(0)

    if (play === 'match-number') {
      expect(wins).toHaveLength(1)
      expect(wins[0].n).toBe(draw.lucky)
      expect(draw.cells.filter((c) => !c.win).every((c) => c.n !== draw.lucky)).toBe(true)
    } else if (play === 'symbol-one') {
      expect(wins).toHaveLength(1)
      expect(SCRATCH_SYMBOLS).toContain(draw.targetSymbol)
      expect(wins[0].symbol).toBe(draw.targetSymbol)
    } else if (play === 'symbol-three') {
      expect(wins).toHaveLength(3)
      expect(SCRATCH_SYMBOLS).toContain(draw.targetSymbol)
      expect(wins.every((c) => c.symbol === draw.targetSymbol)).toBe(true)
    } else if (play === 'compare') {
      expect(wins).toHaveLength(1)
      expect(wins[0].n).toBeGreaterThan(draw.lucky)
      expect(draw.cells.filter((c) => !c.win).every((c) => c.n <= draw.lucky)).toBe(true)
    } else {
      expect(wins.reduce((sum, c) => sum + c.n, 0)).toBe(draw.lucky)
      // 所有数字都严格小于目标和，且只有这一组三数能凑出目标和
      expect(draw.cells.every((c) => c.n < draw.lucky)).toBe(true)
    }
  })

  it('未中奖票没有任何中奖格', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.9)
    for (const p of SCRATCH_PLAYS) {
      const draw = drawScratchCells(null, p.id)
      expect(draw.tier).toBe('none')
      expect(draw.cells.some((c) => c.win)).toBe(false)
    }
  })

  it('随机玩法只会落到已配置的玩法上', () => {
    const draw = drawScratchCells(null, 'random')
    expect(SCRATCH_PLAYS.some((p) => p.id === draw.play)).toBe(true)
  })

  it('老票与异常玩法值都回落到数字碰碰规则', () => {
    expect(playOf({})).toBe('match-number')
    expect(playOf({ play: 'bogus' as unknown as ScratchPlay })).toBe('match-number')
    expect(playOf({ play: 'sum' })).toBe('sum')
    expect(ruleOf({})).toBe(SCRATCH_PLAY_RULES['match-number'])
    expect(ruleOf({ play: 'symbol-three' })).toBe(SCRATCH_PLAY_RULES['symbol-three'])
    expect(ruleOf({ play: 'sum', rule: '自定义规则和' })).toBe('自定义规则和')
  })

  it('相加凑数的每个数字都严格小于目标和，且目标和不会小于任何已刮开的数字', () => {
    for (let i = 0; i < 300; i++) {
      const draw = drawScratchCells(null, 'sum')
      expect(draw.lucky).toBeGreaterThanOrEqual(SCRATCH_SUM_TARGET_MIN)
      expect(draw.lucky).toBeLessThanOrEqual(SCRATCH_SUM_TARGET_MAX)
      expect(draw.cells.every((c) => c.n >= 1 && c.n < draw.lucky)).toBe(true)
      if (draw.tier === 'none') {
        expect(draw.cells.some((c) => c.win)).toBe(false)
        expect(draw.cells.every((c) => c.n > Math.floor(draw.lucky / 2))).toBe(true)
      } else {
        expect(draw.cells.filter((c) => c.win).reduce((s, c) => s + c.n, 0)).toBe(draw.lucky)
      }
    }
  })

  it('随机批量出票时格子始终符合所选玩法规则', () => {
    for (const p of SCRATCH_PLAYS) {
      for (let i = 0; i < 80; i++) {
        const draw = drawScratchCells(null, p.id)
        const wins = draw.cells.filter((c) => c.win)
        expect(draw.play).toBe(p.id)
        expect(draw.rule).toBe(SCRATCH_PLAY_RULES[p.id])

        if (draw.tier === 'none') {
          expect(wins).toHaveLength(0)
        } else {
          expect(wins.length).toBeGreaterThan(0)
        }

        if (p.id === 'match-number') {
          expect(wins).toHaveLength(draw.tier === 'none' ? 0 : 1)
          expect(wins.every((c) => c.n === draw.lucky)).toBe(true)
          expect(draw.cells.filter((c) => !c.win).every((c) => c.n !== draw.lucky)).toBe(true)
        } else if (p.id === 'symbol-one') {
          expect(wins).toHaveLength(draw.tier === 'none' ? 0 : 1)
          expect(wins.every((c) => c.symbol === draw.targetSymbol)).toBe(true)
          expect(draw.cells.filter((c) => !c.win).every((c) => c.symbol !== draw.targetSymbol)).toBe(true)
        } else if (p.id === 'symbol-three') {
          const counts = new Map<string, number>()
          draw.cells.forEach((c) => counts.set(c.symbol!, (counts.get(c.symbol!) ?? 0) + 1))
          expect(counts.get(draw.targetSymbol!)).toBe(draw.tier === 'none' ? 2 : 3)
          // 绝不能出现「三个非指定图符相同却没中奖」的票面
          for (const [symbol, count] of counts) {
            if (symbol !== draw.targetSymbol) expect(count).toBeLessThan(3)
          }
          expect(wins.every((c) => c.symbol === draw.targetSymbol)).toBe(true)
        } else if (p.id === 'compare') {
          expect(wins).toHaveLength(draw.tier === 'none' ? 0 : 1)
          expect(wins.every((c) => c.n > draw.lucky)).toBe(true)
          expect(draw.cells.filter((c) => !c.win).every((c) => c.n <= draw.lucky)).toBe(true)
        } else {
          expect(draw.tier === 'none' || wins.reduce((sum, c) => sum + c.n, 0) === draw.lucky).toBe(true)
          // 任意 3 格凑出目标和的组合，必须正好是那 3 个中奖格
          for (let a = 0; a < 9; a++) {
            for (let b = a + 1; b < 9; b++) {
              for (let c = b + 1; c < 9; c++) {
                const sum = draw.cells[a].n + draw.cells[b].n + draw.cells[c].n
                if (sum === draw.lucky) {
                  expect(draw.cells[a].win && draw.cells[b].win && draw.cells[c].win).toBe(true)
                }
              }
            }
          }
        }
      }
    }
  })
})
