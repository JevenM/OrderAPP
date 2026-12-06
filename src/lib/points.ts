/**
 * 爱的积分：规则与计算。
 *
 * 积分是「两个人的共同账户」，不是各人各算 —— 一起赚、一起花，才像小卖部。
 * 结算策略刻意做得很省：每天只结算一次，把当天的三餐 / 完成订单 / 留言 / 目标打卡
 * 折成一个总分记账，不逐条写流水（一天几十行太浪费）。
 */

export type PointKind = 'eat' | 'order' | 'message' | 'checkin'

export type PointRule = {
  kind: PointKind
  label: string
  /** 计数单位，用于「3 顿」这样的文案 */
  unit: string
  /** 每单位多少分 */
  per: number
  /** 单项单日封顶，防止刷分 */
  cap: number
}

export const POINT_RULES: PointRule[] = [
  { kind: 'eat', label: '三餐打卡', unit: '顿', per: 5, cap: 15 },
  { kind: 'order', label: '做好一单', unit: '单', per: 8, cap: 16 },
  { kind: 'message', label: '甜蜜留言', unit: '条', per: 2, cap: 10 },
  { kind: 'checkin', label: '目标打卡', unit: '次', per: 3, cap: 9 },
]

export type DailyStats = Record<PointKind, number>

export type DailyPointItem = {
  kind: PointKind
  label: string
  count: number
  points: number
}

/**
 * 把当天统计折成分数与明细。count 会被截到整数、负数按 0 算；
 * 每项不超过 cap，所以一天最多 50 分（15+16+10+9）。
 */
export function dailyPoints(stats: Partial<DailyStats>): { items: DailyPointItem[]; total: number } {
  const items = POINT_RULES.map((rule) => {
    const raw = stats[rule.kind] ?? 0
    const count = Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0
    const points = Math.min(rule.cap, count * rule.per)
    return { kind: rule.kind, label: rule.label, count, points }
  })
  return { items, total: items.reduce((n, item) => n + item.points, 0) }
}

/** 一行摘要，写进流水 reason：「三餐3·做好一单2·留言5」只保留有分的项 */
export function pointsSummary(items: readonly DailyPointItem[]): string {
  const parts = items.filter((i) => i.points > 0).map((i) => `${i.label.replace('做好一单', '订单')}${i.count}`)
  return parts.join('·') || '今天还没有可以结算的'
}

export type RewardTemplate = { emoji: string; title: string; cost: number }

/** 内置货架：可以按自己的习惯改，改动只影响新下单的订单（历史单存的是快照） */
export const REWARD_TEMPLATES: RewardTemplate[] = [
  { emoji: '🫂', title: '拥抱 10 分钟', cost: 40 },
  { emoji: '🍽️', title: '免洗碗一次', cost: 60 },
  { emoji: '🍜', title: '点一道菜', cost: 80 },
  { emoji: '😴', title: '睡懒觉券', cost: 100 },
  { emoji: '🎬', title: '电影由我挑', cost: 120 },
  { emoji: '💬', title: '夸我 3 分钟', cost: 30 },
]

/** 余额够不够、价格合不合法 */
export function canRedeem(balance: number, cost: number): boolean {
  return Number.isFinite(cost) && cost > 0 && Math.floor(cost) === cost && balance >= cost
}

/** 自定义商品的价格校验：1..9999 的整数 */
export function normalizeCost(input: string): number | null {
  const n = Number(input.trim())
  if (!Number.isFinite(n) || n <= 0 || n > 9999) return null
  return Math.round(n)
}

/** 积分展示：超过 9999 用「万」压缩，避免长数字挤坏卡片 */
export function formatPoints(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const v = Math.max(0, Math.round(n))
  if (v >= 10_000) return `${(v / 10_000).toFixed(1).replace(/\.0$/, '')} 万`
  return String(v)
}

export type PointOrderStatus = 'pending' | 'accepted' | 'done' | 'rejected'

export const POINT_ORDER_STATUS_TEXT: Record<PointOrderStatus, string> = {
  pending: '等 TA 接单',
  accepted: 'TA 接了，等兑现',
  done: '已兑现',
  rejected: '已退回',
}

/**
 * 谁能对这张单做下一步：
 * 只能由「不是下单人」的那一方接单/兑现；拒绝也必须是对方，
 * 下单人自己只能取消（按 rejected 处理并退款）。
 */
export function nextPointOrderStatus(
  status: PointOrderStatus,
  actorIsCreator: boolean
): 'accepted' | 'done' | 'rejected' | null {
  if (status === 'pending') return actorIsCreator ? null : 'accepted'
  if (status === 'accepted') return actorIsCreator ? null : 'done'
  return null
}
