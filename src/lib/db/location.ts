import { supabase } from '../supabase'
import { LOGIN_POINT_SAME_PLACE_METERS, type LoginLocationRow } from '../loginLocation'
import { resolveJoinDecision, type PairLocationSettings } from '../locationVisibility'
import { distanceMeters } from '../geo'
import { couplePair, fail, isMissingTable, withTimeout } from './core'

export type { LoginLocationRow, PairLocationSettings }

/**
 * 位置轨迹与同在会话：两张表都带排序后的 member_a/member_b，情侣侧查询必须双列限定。
 * 管理员 listAll* 属预期全站视角。
 */

/** 读取一对情侣的位置配置（含同在会话状态）；迁移未执行时静默返回 null */
export async function getPairLocationSettings(userA: string, userB: string): Promise<PairLocationSettings | null> {
  if (!userA || !userB) return null
  const [a, b] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_location_visibility')
    .select('*')
    .eq('member_a', a)
    .eq('member_b', b)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '读取位置设置')
  }
  return (data ?? null) as PairLocationSettings | null
}

/** 成员本人所属的全部情侣对配置；RLS 只放行自己所在对，多好友时用来挑出真正授权的对 */
export async function listMyPairLocationSettings(memberId: string): Promise<PairLocationSettings[]> {
  if (!memberId) return []
  const { data, error } = await supabase
    .from('couple_location_visibility')
    .select('*')
    .or(`member_a.eq.${memberId},member_b.eq.${memberId}`)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '读取位置设置')
  }
  return (data ?? []) as PairLocationSettings[]
}

/** 每对情侣一行配置；管理员开关与同在会话共用，缺失时按全关闭空闲态创建 */
async function ensurePairLocationSettings(userA: string, userB: string): Promise<boolean> {
  const existing = await getPairLocationSettings(userA, userB)
  if (existing) return true
  const [a, b] = couplePair(userA, userB)
  const { error } = await withTimeout(
    supabase.from('couple_location_visibility').upsert(
      { member_a: a, member_b: b, a_sees_b: false, b_sees_a: false, together_state: 'idle' },
      { onConflict: 'member_a,member_b', ignoreDuplicates: true }
    ),
    15_000,
    '初始化位置设置'
  )
  if (error && error.code !== '23505' && !isMissingTable(error)) fail(error, '初始化位置设置')
  return !isMissingTable(error)
}

/** 只改 together_* 列，避免覆盖管理员刚保存的可见开关 */
async function patchTogetherSession(
  userA: string,
  userB: string,
  patch: Partial<Pick<PairLocationSettings, 'together_state' | 'together_requester' | 'together_expires_at'>>
): Promise<void> {
  const ready = await ensurePairLocationSettings(userA, userB)
  if (!ready) return
  const [a, b] = couplePair(userA, userB)
  const now = new Date().toISOString()
  const { error } = await withTimeout(
    supabase
      .from('couple_location_visibility')
      .update({ ...patch, together_updated_at: now, updated_at: now })
      .eq('member_a', a)
      .eq('member_b', b),
    15_000,
    '更新同在状态'
  )
  if (error && !isMissingTable(error)) fail(error, '更新同在状态')
}

/** A 点红心：进入 pending；只有 requester 主动取消或超时才回到 idle */
export async function setTogetherRequest(userA: string, userB: string, requester: string, ttlMs: number): Promise<void> {
  await patchTogetherSession(userA, userB, {
    together_state: 'pending',
    together_requester: requester,
    together_expires_at: new Date(Date.now() + ttlMs).toISOString(),
  })
}

/** 对方点红心接受：进入 accepted，此后才允许显示距离 */
export async function acceptTogetherRequest(userA: string, userB: string, ttlMs: number): Promise<void> {
  await patchTogetherSession(userA, userB, {
    together_state: 'accepted',
    together_expires_at: new Date(Date.now() + ttlMs).toISOString(),
  })
}

/**
 * 点红心的统一入口：以数据库当前状态决定「发起」还是「接受」。
 * 本地 settings 可能因推送延迟还是 idle，但库里已经是对方的 pending，
 * 这时必须落 accepted，不能再写一次 pending 把 requester 覆盖成自己。
 */
export async function joinTogetherSession(
  userA: string,
  userB: string,
  requester: string,
  requestTtlMs: number,
  sessionTtlMs: number
): Promise<'pending' | 'accepted'> {
  const current = await getPairLocationSettings(userA, userB)
  const decision = resolveJoinDecision(current, Date.now())
  if (decision === 'accepted') {
    await acceptTogetherRequest(userA, userB, sessionTtlMs)
  } else {
    await setTogetherRequest(userA, userB, requester, requestTtlMs)
  }
  return decision
}

/** 任一方结束 / 会话过期：回到 idle，requester 与过期时间一起清空 */
export async function clearTogetherSession(userA: string, userB: string): Promise<void> {
  await patchTogetherSession(userA, userB, {
    together_state: 'idle',
    together_requester: null,
    together_expires_at: null,
  })
}

/** 管理端：按情侣对写单向可见开关，绝不碰 together_* 列 */
export async function savePairLocationVisibility(
  userA: string,
  userB: string,
  patch: { a_sees_b?: boolean; b_sees_a?: boolean }
): Promise<void> {
  const ready = await ensurePairLocationSettings(userA, userB)
  if (!ready || (!('a_sees_b' in patch) && !('b_sees_a' in patch))) return
  const [a, b] = couplePair(userA, userB)
  const { error } = await withTimeout(
    supabase
      .from('couple_location_visibility')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('member_a', a)
      .eq('member_b', b),
    15_000,
    '保存位置可见设置'
  )
  if (error && !isMissingTable(error)) fail(error, '保存位置可见设置')
}

/** 管理端全站列表（不按对过滤是预期行为） */
export async function listAllPairLocationSettings(): Promise<PairLocationSettings[]> {
  const { data, error } = await supabase.from('couple_location_visibility').select('*').order('member_a')
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '读取全部位置设置')
  }
  return (data ?? []) as PairLocationSettings[]
}

export interface LoginLocationInput {
  ownerId: string
  userA: string
  userB: string
  localDate: string
  latitude: number
  longitude: number
  accuracy: number
  clientAt: string
  eventKey: string
}

/**
 * 记一次位置采集（登录态下每小时一次）。
 *
 * 同一天已经在同一处（≤50m）出现过就不再新增行，只把那一行的时间与精度刷到最新：
 * 在同一处停留多个小时，表里也只留一行，不会堆出一串几乎重合的坐标。
 * 坐标保留首次位置，避免 50m 内的漂移让点来回挪。
 * 并发重复提交仍由 event_key 唯一索引兜底。
 */
export async function insertLoginLocation(input: LoginLocationInput): Promise<void> {
  if (!input.ownerId || !input.userA || !input.userB) return
  const [a, b] = couplePair(input.userA, input.userB)

  const { data: sameDay, error: readError } = await supabase
    .from('couple_login_locations')
    .select('id,latitude,longitude')
    .eq('member_a', a)
    .eq('member_b', b)
    .eq('owner_id', input.ownerId)
    .eq('local_date', input.localDate)
  if (readError) {
    if (isMissingTable(readError)) return
    fail(readError, '读取当天登录位置')
  }

  const nearest = (sameDay ?? []).reduce<{ id: string; distance: number } | null>((best, row) => {
    const distance = distanceMeters(row, input)
    return !best || distance < best.distance ? { id: row.id, distance } : best
  }, null)

  if (nearest && nearest.distance <= LOGIN_POINT_SAME_PLACE_METERS) {
    const { error } = await withTimeout(
      supabase
        .from('couple_login_locations')
        .update({ accuracy: input.accuracy, client_at: input.clientAt, captured_at: new Date().toISOString() })
        .eq('id', nearest.id),
      15_000,
      '更新登录位置'
    )
    if (error && !isMissingTable(error)) fail(error, '更新登录位置')
    return
  }

  const { error } = await supabase.from('couple_login_locations').upsert(
    {
      member_a: a,
      member_b: b,
      owner_id: input.ownerId,
      local_date: input.localDate,
      latitude: input.latitude,
      longitude: input.longitude,
      accuracy: input.accuracy,
      client_at: input.clientAt,
      event_key: input.eventKey,
    },
    { onConflict: 'member_a,member_b,event_key', ignoreDuplicates: true }
  )
  if (error && !isMissingTable(error)) fail(error, '保存登录位置')
}

/**
 * 轨迹页只查当前对 + 指定 owner；localDate 为 null 表示不限日期（至今全部）。
 * 单日一次最多 500 点，全部档分页拉取并设上限，避免一次把整个库读进内存。
 */
export async function listLoginLocations(
  pair: readonly [string, string],
  ownerId: string,
  localDate: string | null
): Promise<LoginLocationRow[]> {
  const [a, b] = couplePair(pair[0], pair[1])
  const PAGE = 500
  const MAX_ROWS = 3000
  const result: LoginLocationRow[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let query = supabase
      .from('couple_login_locations')
      .select('*')
      .eq('member_a', a)
      .eq('member_b', b)
      .eq('owner_id', ownerId)
      .order('captured_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (localDate) query = query.eq('local_date', localDate)
    const { data, error } = await query
    if (error) {
      if (isMissingTable(error)) return []
      fail(error, '读取位置轨迹')
    }
    const rows = (data ?? []) as LoginLocationRow[]
    result.push(...rows)
    if (rows.length < PAGE) break
  }
  return result
}

/** 请求被查看方（owner）的设备立即采一次位置：服务端校验 viewer 已被授权看 owner，30s 内合并 */
export async function requestPartnerLocationCapture(viewerId: string, ownerId: string): Promise<boolean> {
  if (!viewerId || !ownerId || viewerId === ownerId) return false
  const { data, error } = await supabase.rpc('request_pair_location_capture', {
    p_viewer: viewerId,
    p_owner: ownerId,
  })
  if (error) {
    if (isMissingTable(error)) return false
    console.warn('按需位置采集请求失败', error.message)
    return false
  }
  return Boolean(data)
}
