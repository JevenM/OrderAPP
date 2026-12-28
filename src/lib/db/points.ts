import { supabase } from '../supabase'
import { ADMIN_MEMBER, couplePair, fail, isMissingTable, scopeMemberIds, withTimeout } from './core'
import { todayStr } from '../date'
import {
  canRedeem,
  dailyPoints,
  pointsSummary,
  type DailyStats,
  type PointOrderStatus,
} from '../points'

/**
 * 爱的积分：钱包 / 流水 / 兑换单。
 *
 * 省资源的两个关键点：
 * 1) 每天只结算一次（`couple_points.settled_on`），当天已经结过就直接返回；
 * 2) 一天的得分只写一条 `daily` 汇总流水，(pair, kind, day) 唯一索引保证并发也不会重复加钱。
 */

export type PointWallet = {
  member_a: string
  member_b: string
  balance: number
  total_earned: number
  settled_on: string | null
  /** 空串表示这一行还不存在（表未建或尚未初始化） */
  updated_at: string
}

export type PointLogRow = {
  id: string
  kind: 'daily' | 'spend' | 'refund'
  delta: number
  reason: string
  day: string
  created_at: string
}

export type PointOrderRow = {
  id: string
  title: string
  emoji: string
  cost: number
  status: PointOrderStatus
  note: string
  created_by: string | null
  created_at: string
  updated_at: string
}

function emptyWallet(a: string, b: string): PointWallet {
  return { member_a: a, member_b: b, balance: 0, total_earned: 0, settled_on: null, updated_at: '' }
}

function walletRow(raw: Record<string, unknown>): PointWallet {
  return {
    member_a: String(raw.member_a ?? ''),
    member_b: String(raw.member_b ?? ''),
    // numeric 在 PostgREST 里是字符串，必须显式转
    balance: Number(raw.balance ?? 0),
    total_earned: Number(raw.total_earned ?? 0),
    settled_on: raw.settled_on ? String(raw.settled_on) : null,
    updated_at: String(raw.updated_at ?? ''),
  }
}

function logRow(raw: Record<string, unknown>): PointLogRow {
  const kind = raw.kind === 'spend' || raw.kind === 'refund' ? raw.kind : 'daily'
  return {
    id: String(raw.id ?? ''),
    kind,
    delta: Number(raw.delta ?? 0),
    reason: String(raw.reason ?? ''),
    day: String(raw.day ?? ''),
    created_at: String(raw.created_at ?? ''),
  }
}

function orderRow(raw: Record<string, unknown>): PointOrderRow {
  const status = raw.status
  return {
    id: String(raw.id ?? ''),
    title: String(raw.title ?? ''),
    emoji: String(raw.emoji ?? '🎁'),
    cost: Number(raw.cost ?? 0),
    status: status === 'accepted' || status === 'done' || status === 'rejected' ? status : 'pending',
    note: String(raw.note ?? ''),
    created_by: raw.created_by ? String(raw.created_by) : null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  }
}

export async function getPointWallet(userA: string, userB: string): Promise<PointWallet> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return emptyWallet('', '')
  const { data, error } = await supabase
    .from('couple_points')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return emptyWallet(a, b)
    fail(error, '加载积分')
  }
  return data ? walletRow(data as Record<string, unknown>) : emptyWallet(a, b)
}

/** 钱包不存在就建一个 0 分的；返回 updated_at 为空表示表还没建 */
export async function ensurePointWallet(userA: string, userB: string): Promise<PointWallet> {
  const wallet = await getPointWallet(userA, userB)
  if (wallet.updated_at) return wallet
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return wallet
  const { error } = await withTimeout(
    supabase.from('couple_points').insert({ member_a: a, member_b: b }),
    15_000,
    '初始化积分'
  )
  if (error && error.code !== '23505') {
    if (isMissingTable(error)) return emptyWallet(a, b)
    fail(error, '初始化积分')
  }
  return getPointWallet(a, b)
}

export async function listPointLogs(userA: string, userB: string, limit = 12): Promise<PointLogRow[]> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return []
  const { data, error } = await supabase
    .from('couple_point_logs')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载积分流水')
  }
  return ((data ?? []) as Record<string, unknown>[]).map(logRow)
}

export async function listPointOrders(userA: string, userB: string, limit = 30): Promise<PointOrderRow[]> {
  const [a, b] = couplePair(userA, userB)
  if (!a || !b || a === b) return []
  const { data, error } = await supabase
    .from('couple_point_orders')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载兑换单')
  }
  return ((data ?? []) as Record<string, unknown>[]).map(orderRow)
}

/** 统计当天能结算的行为：三餐 / 完成订单 / 留言 / 目标打卡 */
export async function countTodayActivity(
  userA: string,
  userB: string
): Promise<{ today: string; stats: DailyStats }> {
  const [a, b] = couplePair(userA, userB)
  const today = todayStr()
  const empty: DailyStats = { eat: 0, order: 0, message: 0, checkin: 0 }
  if (!a || !b || a === b) return { today, stats: empty }

  const dayStart = new Date(`${today}T00:00:00`).toISOString()
  /** 两边都是真实成员时，才去查「情侣对」维度的表（留言 / 共建目标） */
  const bothMembers = a !== ADMIN_MEMBER && b !== ADMIN_MEMBER
  const countOf = (res: { count: number | null; error: unknown }): number => {
    if (res.error && !isMissingTable(res.error)) console.warn('统计积分用行为失败', res.error)
    return res.count ?? 0
  }

  const [eat, order, message, checkin] = await Promise.all([
    // 管理员那一半没有成员记录（member_id 为空），三餐 / 订单用统一范围取；
    // 留言与打卡是「情侣对」表，管理员没有成员 id 时这两项直接记 0，别拼出非法 uuid 条件把请求打挂。
    scopeMemberIds(
      supabase.from('meals').select('id', { count: 'exact', head: true }).eq('day', today),
      [a, b]
    ),
    scopeMemberIds(
      supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'done')
        .gte('updated_at', dayStart),
      [a, b]
    ),
    bothMembers
      ? supabase
          .from('couple_messages')
          .select('id', { count: 'exact', head: true })
          .or(`and(sender_id.eq.${a},receiver_id.eq.${b}),and(sender_id.eq.${b},receiver_id.eq.${a})`)
          .gte('created_at', dayStart)
      : Promise.resolve({ count: 0, error: null }),
    bothMembers
      ? supabase
          .from('couple_goals')
          .select('id', { count: 'exact', head: true })
          .eq('member_a', a)
          .eq('member_b', b)
          .contains('checkins', [today])
      : Promise.resolve({ count: 0, error: null }),
  ])

  return {
    today,
    stats: {
      eat: countOf(eat),
      order: countOf(order),
      message: countOf(message),
      checkin: countOf(checkin),
    },
  }
}

/**
 * 每日结算：一天只跑一次。返回 settled 表示这次是否真的结算了，
 * earned 是这次进账的分数（0 表示今天无事可记，或已经结算过）。
 */
export async function settleDailyPoints(
  userA: string,
  userB: string,
  me: string | null
): Promise<{ wallet: PointWallet; settled: boolean; earned: number; items: ReturnType<typeof dailyPoints>['items'] }> {
  const [a, b] = couplePair(userA, userB)
  const wallet = await ensurePointWallet(a, b)
  const today = todayStr()
  if (!wallet.updated_at) {
    // 表还没建：不报错，页面提示执行迁移即可
    return { wallet, settled: false, earned: 0, items: [] }
  }

  const { stats } = await countTodayActivity(a, b)
  const { items, total } = dailyPoints(stats)
  if (wallet.settled_on === today) return { wallet, settled: false, earned: 0, items }

  if (total > 0) {
    const { data, error } = await withTimeout(
      supabase
        .from('couple_point_logs')
        .insert({
          member_a: a,
          member_b: b,
          kind: 'daily',
          delta: total,
          reason: pointsSummary(items),
          day: today,
          created_by: me,
        })
        .select('id'),
      15_000,
      '结算积分'
    )
    if (error && error.code !== '23505' && !isMissingTable(error)) fail(error, '结算积分')
    // 并发时唯一索引会拦下（或对方刚结算完），这时不重复加钱
    if (!data?.length) return { wallet: await getPointWallet(a, b), settled: false, earned: 0, items }
  }

  const { error: updateError } = await withTimeout(
    supabase
      .from('couple_points')
      .update({
        balance: wallet.balance + total,
        total_earned: wallet.total_earned + total,
        settled_on: today,
        updated_at: new Date().toISOString(),
      })
      .eq('member_a', a)
      .eq('member_b', b)
      .eq('updated_at', wallet.updated_at),
    15_000,
    '更新积分余额'
  )
  if (updateError && !isMissingTable(updateError)) fail(updateError, '更新积分余额')

  return { wallet: await getPointWallet(a, b), settled: true, earned: total, items }
}

/**
 * 用积分兑换一个小奖励：先扣分再建单，建单失败会把分退回去。
 * 扣分用 updated_at 乐观锁，余额不足或撞车都会返回 ok=false 而不是把余额扣成负数。
 */
export async function redeemPointOrder(input: {
  userA: string
  userB: string
  me: string | null
  title: string
  emoji: string
  cost: number
  note?: string
}): Promise<{ ok: boolean; wallet: PointWallet; message?: string }> {
  const [a, b] = couplePair(input.userA, input.userB)
  const wallet = await ensurePointWallet(a, b)
  const cost = Math.round(input.cost)
  const title = input.title.trim().slice(0, 40)
  if (!a || !b || a === b) return { ok: false, wallet, message: '还没有绑定另一半' }
  if (!wallet.updated_at) {
    if (import.meta.env.DEV) console.error('[积分] couple_points 表不可用，请检查 0054 迁移')
    return { ok: false, wallet, message: '小卖部还没准备好，请稍后再试' }
  }
  if (!title) return { ok: false, wallet, message: '先写一个想兑换的名字' }
  if (!canRedeem(wallet.balance, cost)) return { ok: false, wallet, message: `积分还不够，还差 ${cost - wallet.balance} 分` }

  const now = new Date().toISOString()
  const { data: paid, error: payError } = await withTimeout(
    supabase
      .from('couple_points')
      .update({ balance: wallet.balance - cost, updated_at: now })
      .eq('member_a', a)
      .eq('member_b', b)
      .eq('updated_at', wallet.updated_at)
      .select('member_a'),
    15_000,
    '扣积分'
  )
  if (payError) {
    if (isMissingTable(payError)) return { ok: false, wallet, message: '积分表还没建好' }
    fail(payError, '扣积分')
  }
  if (!paid?.length) return { ok: false, wallet: await getPointWallet(a, b), message: '对方刚也在用积分，刷新后再试' }

  const { error: orderError } = await withTimeout(
    supabase.from('couple_point_orders').insert({
      member_a: a,
      member_b: b,
      title,
      emoji: input.emoji || '🎁',
      cost,
      note: (input.note ?? '').slice(0, 80),
      created_by: input.me,
    }),
    15_000,
    '创建兑换单'
  )
  if (orderError) {
    if (!isMissingTable(orderError)) {
      // 建单失败就把分退回去，别让积分凭空消失
      const latest = await getPointWallet(a, b)
      await supabase
        .from('couple_points')
        .update({ balance: latest.balance + cost, updated_at: new Date().toISOString() })
        .eq('member_a', a)
        .eq('member_b', b)
      fail(orderError, '创建兑换单')
    }
    return { ok: false, wallet: await getPointWallet(a, b), message: '兑换单保存失败' }
  }

  await supabase.from('couple_point_logs').insert({
    member_a: a,
    member_b: b,
    kind: 'spend',
    delta: -cost,
    reason: `兑换：${title}`,
    day: todayStr(),
    created_by: input.me,
  })

  return { ok: true, wallet: await getPointWallet(a, b) }
}

/** 兑换单状态流转（接单 / 完成）；带 from 条件，避免重复点两次 */
export async function setPointOrderStatus(
  id: string,
  from: PointOrderStatus,
  to: PointOrderStatus
): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase
      .from('couple_point_orders')
      .update({ status: to, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', from)
      .select('id'),
    15_000,
    '更新兑换单'
  )
  if (error) {
    if (isMissingTable(error)) return false
    fail(error, '更新兑换单')
  }
  return Boolean(data?.length)
}

/** 拒绝兑换：状态置为 rejected 并把积分解冻退回 */
export async function rejectPointOrder(
  userA: string,
  userB: string,
  order: PointOrderRow,
  me: string | null
): Promise<boolean> {
  if (order.status !== 'pending') return false
  const ok = await setPointOrderStatus(order.id, 'pending', 'rejected')
  if (!ok) return false

  const [a, b] = couplePair(userA, userB)
  const wallet = await ensurePointWallet(a, b)
  if (wallet.updated_at) {
    await supabase
      .from('couple_points')
      .update({ balance: wallet.balance + order.cost, updated_at: new Date().toISOString() })
      .eq('member_a', a)
      .eq('member_b', b)
      .eq('updated_at', wallet.updated_at)
  }
  await supabase.from('couple_point_logs').insert({
    member_a: a,
    member_b: b,
    kind: 'refund',
    delta: order.cost,
    reason: `退回：${order.title}`,
    day: todayStr(),
    created_by: me,
  })
  return true
}
