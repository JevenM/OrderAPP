import { describe, expect, it } from 'vitest'
import {
  canRedeem,
  dailyPoints,
  formatPoints,
  nextPointOrderStatus,
  normalizeCost,
  pointsSummary,
} from './points'

describe('爱的积分', () => {
  it('每项按单价计分并封顶，一天最多 50 分', () => {
    const { items, total } = dailyPoints({ eat: 3, order: 2, message: 5, checkin: 1 })
    expect(total).toBe(15 + 16 + 10 + 3)
    expect(items.map((i) => i.points)).toEqual([15, 16, 10, 3])
  })

  it('超出封顶按封顶算，负数与小数按 0 / 向下取整', () => {
    const { items } = dailyPoints({ eat: 99, order: -2, message: 4.9, checkin: Number.NaN })
    expect(items[0].points).toBe(15)
    expect(items[1].points).toBe(0)
    expect(items[2].points).toBe(8)
    expect(items[3].points).toBe(0)
  })

  it('空数据是 0 分', () => {
    expect(dailyPoints({}).total).toBe(0)
  })

  it('摘要只保留有分的项', () => {
    const { items } = dailyPoints({ eat: 3, order: 0, message: 5, checkin: 0 })
    expect(pointsSummary(items)).toBe('三餐打卡3·甜蜜留言5')
    expect(pointsSummary(dailyPoints({}).items)).toBe('今天还没有可以结算的')
  })

  it('兑换校验：余额够且价格是正整数', () => {
    expect(canRedeem(80, 60)).toBe(true)
    expect(canRedeem(59, 60)).toBe(false)
    expect(canRedeem(100, 0)).toBe(false)
    expect(canRedeem(100, 12.5)).toBe(false)
  })

  it('自定义价格限制在 1..9999', () => {
    expect(normalizeCost(' 60 ')).toBe(60)
    expect(normalizeCost('0')).toBeNull()
    expect(normalizeCost('10000')).toBeNull()
    expect(normalizeCost('abc')).toBeNull()
  })

  it('大额积分压缩显示', () => {
    expect(formatPoints(0)).toBe('0')
    expect(formatPoints(999)).toBe('999')
    expect(formatPoints(12_000)).toBe('1.2 万')
  })

  it('接单 / 兑现只能由非下单人操作', () => {
    expect(nextPointOrderStatus('pending', false)).toBe('accepted')
    expect(nextPointOrderStatus('pending', true)).toBeNull()
    expect(nextPointOrderStatus('accepted', false)).toBe('done')
    expect(nextPointOrderStatus('done', false)).toBeNull()
    expect(nextPointOrderStatus('rejected', false)).toBeNull()
  })
})
