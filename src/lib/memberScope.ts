/**
 * 「成员范围」查询口径的统一翻译（纯函数，便于单测）。
 *
 * 背景：meals / posts / orders 没有情侣对字段，归属只能看 member_id；
 * 而管理员（role = 'me'）没有 `members` 记录，他写下的三餐 / 订单 / 动态 member_id 为空。
 * 于是「取我和对方的数据」在不同功能里出现过三种错法：
 *   ① 只查 member_id = 我 → 看不到对方（打卡卡片、饭圈、统计都少一半）；
 *   ② 只查 in (a, b) → 管理员那一半永远查不到；
 *   ③ 管理员自己查时不带条件 → 把成员的记录混进「我的三餐」里，保存还会覆盖掉对方那一行。
 *
 * `scopeMemberIds` 把 ['成员', '__admin__' | null] 统一翻译成 PostgREST 条件，
 * 所有按人取数的入口都走它，口径就只有一份了。
 */

/** 客户端里代表「管理员本人」的哨兵：他的记录 member_id 为空 */
export const ADMIN_MEMBER = '__admin__'

export type MemberKey = string | null | undefined

/** 只用到三个方法，测试里可以传一个最小的假 builder */
export interface MemberScopeQuery {
  in: (column: string, values: string[]) => unknown
  is: (column: string, value: null) => unknown
  or: (filters: string) => unknown
}

/**
 * 给查询加上「成员范围」。
 *
 * - 真实成员 id → `member_id in (...)`
 * - `'__admin__'` / null → `member_id is null`
 * - 两者都有 → `or(member_id.is.null, member_id.in.(...))`
 * - 全空 → 原样返回，不加任何条件（调用方自行保证语义）
 */
export function scopeMemberIds<T>(query: T, ids: MemberKey[]): T {
  const real: string[] = []
  let withNull = false
  for (const id of ids) {
    if (!id || id === ADMIN_MEMBER) withNull = true
    else if (!real.includes(id)) real.push(id)
  }
  const q = query as unknown as MemberScopeQuery
  if (!withNull) return (real.length ? (q.in('member_id', real) as T) : query)
  // 只有管理员这一半时用最省的 is null，别为了统一去拼 or()
  if (!real.length) return q.is('member_id', null) as T
  return q.or(`member_id.is.null,member_id.in.(${real.join(',')})`) as T
}
