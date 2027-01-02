import { describe, expect, it } from 'vitest'
import { isNoticeVisible, mealReportKindOf, type NoticeFlagCheck } from './noticeVisibility'

const allOpen: NoticeFlagCheck = () => true
const closed = (...keys: string[]): NoticeFlagCheck => (key) => !keys.includes(key)

const notice = (type: string, post_id: string | null) => ({ type, post_id })

describe('铃铛通知按模块开关过滤', () => {
  it('解析三餐报告 post_id 的周期类型', () => {
    expect(mealReportKindOf('meal-report:month:2026-12:a:b')).toBe('month')
    expect(mealReportKindOf('meal-report:half:2026-H2:a:b')).toBe('half')
    expect(mealReportKindOf('meal-report:year:2026:a:b')).toBe('year')
    expect(mealReportKindOf('meal-report:legacy')).toBeNull()
    expect(mealReportKindOf(null)).toBeNull()
  })

  it('关闭三餐总结报告后所有周期报告都隐藏，未关闭时显示', () => {
    const month = notice('meal-report', 'meal-report:month:2026-12:a:b')
    expect(isNoticeVisible(month, allOpen)).toBe(true)
    expect(isNoticeVisible(month, closed('mealReport'))).toBe(false)
  })

  it('关闭年度回顾只隐藏年报，月报 / 半年报仍可见', () => {
    const month = notice('meal-report', 'meal-report:month:2026-12:a:b')
    const half = notice('meal-report', 'meal-report:half:2026-H2:a:b')
    const year = notice('meal-report', 'meal-report:year:2026:a:b')
    const hideReview = closed('review')
    expect(isNoticeVisible(month, hideReview)).toBe(true)
    expect(isNoticeVisible(half, hideReview)).toBe(true)
    expect(isNoticeVisible(year, hideReview)).toBe(false)
    expect(isNoticeVisible(year, closed('mealReport', 'review'))).toBe(false)
  })

  it('无法识别的老格式与其它类型通知不受影响', () => {
    expect(isNoticeVisible(notice('meal-report', 'meal-report:legacy'), closed('mealReport', 'review'))).toBe(true)
    expect(isNoticeVisible(notice('chat', 'chat:1'), closed('mealReport', 'review'))).toBe(true)
    expect(isNoticeVisible(notice('love-unlocked', null), closed('mealReport', 'review'))).toBe(true)
  })
})
