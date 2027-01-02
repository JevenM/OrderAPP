import { ADMIN_NAME, configured, supabase } from '../supabase'
import { getProbeState, waitForSubscribe } from '../realtime'
import { deduped, invalidateDedupe } from '../net'
import { compressImage } from '../image'
import { toDayStr } from '../date'
import type {
  Dish,
  DishRequestStatus,
  DishRequest,
  FriendProfile,
  FriendRelation,
  FriendRequestItem,
  FriendSearchResult,
  Friendship,
  Gender,
  Meal,
  MealSlot,
  MealStatus,
  Member,
  OrderStatus,
  OrderWithItems,
  Post,
  PostAuthor,
  PostComment,
  PostLike,
  PostWithMeta,
} from '../types'
import type { WeddingStep } from '../weddingSteps'
import type { WarmthInput } from '../warmth'
import type { RankItemRow, RankOrderRow, RankRatingRow } from '../dishRank'
export type { LoginLocationRow } from '../loginLocation'
export type { PairLocationSettings, TogetherState } from '../locationVisibility'

import { normalizeCheckins, type GoalKind, type GoalStatus } from '../goals'
import { ADMIN_MEMBER, scopeMemberIds, type MemberKey } from '../memberScope'
import {
  longestStreak,
  type TimeCapsule,
  type WeddingTopic,
  type YearReview,
} from '../keepsake'

export function fail(e: { message?: string } | null, tag: string): never {
  // 统一入口：supabase 返回的英文错误（尤其网络类）在这里翻成可排查的中文，
  // 全库 100+ 处 if (error) fail(error, tag) 无需逐个改就能受益。
  throw netHint(tag, e)
}


/** 写入被行级权限拦下时：用户只看到友好提示，开发态额外给出排查线索 */
function writeDeniedHint(tag: string): Error {
  if (import.meta.env.DEV) {
    console.error(`[${tag}] 没有写入任何行，检查登录态与 Supabase RLS 写入策略`)
    return new Error(`${tag}失败：没有写入任何数据，检查 Supabase 表权限（RLS）是否开放写入`)
  }
  return new Error(`${tag}失败，暂时没能保存，请稍后再试`)
}

/** 给请求加超时，避免网络不通时一直卡在「保存中…」看不到反馈 */
export function withTimeout<T>(p: PromiseLike<T>, ms: number, tag: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error(`${tag}超时：网络似乎不太顺畅，请检查网络后重试`)),
      ms
    )
    Promise.resolve(p).then(
      (v) => {
        window.clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        window.clearTimeout(timer)
        reject(e)
      }
    )
  })
}

/**
 * 网络层错误翻译成人话。
 * supabase-js 在连不上时只会抛 "TypeError: Failed to fetch"，用户完全看不懂，
 * 这里按情况给出能动手排查的提示。
 */
function netHint(tag: string, e: unknown): Error {
  const raw = e instanceof Error ? e.message : String(e ?? '')

  if (!configured) {
    if (import.meta.env.DEV) {
      console.error('[Supabase] 未配置环境变量', raw)
      return new Error(
        `${tag}失败：还没有连上 Supabase。本地请复制 .env.example 为 .env，填好 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 后重启 npm run dev；` +
          `部署好的站点要到仓库 Settings → Secrets 里配上同名变量并重新构建（Vite 的环境变量只在构建时注入）。`
      )
    }
    return new Error(`${tag}失败：服务暂时不可用，请稍后再试`)
  }
  if (!navigator.onLine) return new Error(`${tag}失败：设备当前离线，连上网再试一次`)

  if (/429|too many requests|rate limit|exceeded.*limit|limit.*exceeded/i.test(raw)) {
    return new Error(
      `${tag}失败：请求过于频繁被限流（${raw}）。可能开了多个页面在后台轮询，关闭多余标签页、等一分钟再试；` +
        `若持续出现，去 Supabase 控制台看看项目是否被暂停。`
    )
  }

  if (/failed to fetch|networkerror|load failed|network request failed|ERR_/i.test(raw)) {
    return new Error(
      `${tag}失败：连不上 Supabase（${raw}）。常见原因：① Supabase 项目被暂停/删除，去控制台 Restore；` +
        `② VITE_SUPABASE_URL 填错或少了 https://；③ 部署站点没配环境变量或改完之后没有重新构建；④ VPN / 代理 / 浏览器插件拦截了请求。`
    )
  }
  // 普通错误保留原始 message（多为业务/校验提示），但补上中文 tag，方便定位是哪一步失败
  return new Error(`${tag}失败：${raw || '未知错误'}`)
}

/* ------------------------------ 菜单 ------------------------------ */

export async function listDishes(): Promise<Dish[]> {
  const { data, error } = await supabase
    .from('dishes')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) fail(error, '加载菜单')
  return (data ?? []) as Dish[]
}

export interface TogetherLocationRow {
  member_id: string
  latitude: number
  longitude: number
  accuracy: number
  updated_at: string
  expires_at: string
}

export async function upsertTogetherLocation(input: Omit<TogetherLocationRow, 'updated_at' | 'expires_at'>): Promise<void> {
  const now = new Date()
  const { error } = await supabase.from('together_locations').upsert({
    ...input,
    updated_at: now.toISOString(),
    expires_at: new Date(now.getTime() + 120_000).toISOString(),
  })
  if (error) fail(error, '同步同在位置')
}

export async function listTogetherLocations(memberIds: string[]): Promise<TogetherLocationRow[]> {
  if (!memberIds.length) return []
  const { data, error } = await supabase.from('together_locations').select('*').in('member_id', memberIds)
  if (error) fail(error, '读取同在位置')
  return (data ?? []) as TogetherLocationRow[]
}

export async function clearTogetherLocation(memberId: string): Promise<void> {
  if (!memberId) return
  const { error } = await supabase.from('together_locations').delete().eq('member_id', memberId)
  if (error) fail(error, '关闭位置共享')
}


export async function saveDish(dish: Partial<Dish> & { name: string }): Promise<void> {
  const price = Number(dish.price ?? 0)
  const payload = {
    name: dish.name.trim(),
    category: dish.category ?? '家常菜',
    emoji: dish.emoji?.trim() || '🍽️',
    description: dish.description ?? '',
    price: Number.isFinite(price) ? price : 0,
    available: dish.available ?? true,
    sort_order: Number.isFinite(dish.sort_order) ? (dish.sort_order ?? 0) : 0,
  }

  // 带上 .select() 才能知道到底改到了几行：RLS 限制时 Supabase 不会报错，只会静悄悄返回 0 行
  if (dish.id) {
    const { data, error } = await withTimeout(
      supabase.from('dishes').update(payload).eq('id', dish.id).select('id'),
      15_000,
      '保存菜品'
    )
    if (error) fail(error, '保存菜品')
    if (!data?.length) throw writeDeniedHint('保存菜品')
    return
  }

  const { data, error } = await withTimeout(
    supabase.from('dishes').insert(payload).select('id'),
    15_000,
    '保存菜品'
  )
  if (error) fail(error, '保存菜品')
  if (!data?.length) throw writeDeniedHint('保存菜品')
}

export async function removeDish(id: string): Promise<void> {
  const { error } = await withTimeout(supabase.from('dishes').delete().eq('id', id), 15_000, '删除菜品')
  if (error) fail(error, '删除菜品')
}

/* ---------------------- 新菜申请（她 → 我审核 → 进菜单） ---------------------- */

export async function listDishRequests(status?: DishRequestStatus): Promise<DishRequest[]> {
  let query = supabase.from('dish_requests').select('*')
  if (status) query = query.eq('status', status)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(50)
  if (error) fail(error, '加载新菜申请')
  return (data ?? []) as DishRequest[]
}

/** 她申请一道菜单里没有的菜；同一道菜有待审核申请时不重复推送 */
export async function createDishRequest(name: string, memberId: string | null): Promise<boolean> {
  const clean = name.trim()
  if (!clean) return false

  const { data: dup, error: e0 } = await supabase
    .from('dish_requests')
    .select('id')
    .eq('name', clean)
    .eq('status', 'pending')
    .maybeSingle()
  if (e0) fail(e0, '提交新菜申请')
  if (dup) return false

  const { error } = await supabase.from('dish_requests').insert({ name: clean, member_id: memberId })
  if (error) fail(error, '提交新菜申请')
  return true
}

/** 我审核：通过（收进菜单）/ 婉拒 */
export async function resolveDishRequest(id: string, status: 'approved' | 'rejected'): Promise<void> {
  const { error } = await supabase
    .from('dish_requests')
    .update({ status, handled_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) fail(error, '处理新菜申请')
}

/* ------------------------------ 成员（多个她） ------------------------------ */

/** 生成随机邀请码（去掉了容易看错的 0/o/1/l） */
export function randomCode(len = 6): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789'
  let s = ''
  for (let i = 0; i < len; i += 1) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

/**
 * 成员清单（不含邀请码）。
 * 成员 store、设置 store、在线状态会在同一时刻各读一次，这里做短时去重：
 * 同一波只真正发 1 次请求；写完成员后会主动失效（见 invalidateDedupe）。
 */
export function listMembers(): Promise<Member[]> {
  return deduped('members:list', 8_000, async () => {
    const { data, error } = await withTimeout(
      supabase
        .from('members')
        // 只用得到这几列：不取 code（邀请码属于登录凭据，普通页面用不到），响应体也更小
        .select('id, name, my_name, avatar_url, gender, scratch_luck, created_at')
        .order('created_at', { ascending: true }),
      15_000,
      '加载成员'
    )
    if (error) fail(error, '加载成员')
    return (data ?? []) as Member[]
  })
}

/**
 * 管理页专用：带邀请码的成员清单。
 * 单独开一个函数，是为了让「切换视角 / 在线状态」这类高频读取不再把邀请码带到每个请求里。
 */
export async function listMembersWithCodes(): Promise<Member[]> {
  const { data, error } = await withTimeout(
    supabase.from('members').select('*').order('created_at', { ascending: true }),
    15_000,
    '加载成员'
  )
  if (error) fail(error, '加载成员')
  return (data ?? []) as Member[]
}

/** 新增成员：邀请码只在真正用到它时单独查一行，避免登录页之外的请求携带凭据 */
export async function getMemberCode(id: string): Promise<string> {
  const { data, error } = await supabase.from('members').select('code').eq('id', id).maybeSingle()
  if (error) fail(error, '读取邀请码')
  return ((data?.code as string) ?? '').trim()
}

/**
 * 校验邀请码。登录第一步，网络不通时要给得出排查方向（见 netHint），
 * 另外加 15s 超时，避免弱网下一直转圈没有任何反馈。
 */
export type LoginVerifyResult = {
  ok: boolean
  role?: 'me' | 'her'
  member_id?: string
  member_name?: string
  member_avatar?: string
  /** 0053 之后返回；空串表示未设置 */
  member_gender?: string
  /** 0056 之后返回：high/low 档位，空串或缺失为默认档 */
  member_scratch_luck?: string
}

/** 服务端口令校验；迁移 0035 未执行时返回 null，让开发环境保留旧流程兜底。 */
export async function verifyLogin(code: string): Promise<LoginVerifyResult | null> {
  const { data, error } = await supabase.rpc('login_verify', { p_input: code.trim() })
  if (error) {
    if (/function .*login_verify|does not exist|404|PGRST202/i.test(error.message ?? '')) return null
    fail(error, '校验登录口令')
  }
  return (data ?? { ok: false }) as LoginVerifyResult
}

export async function findMemberByCode(code: string): Promise<Member | null> {
  try {
    const { data, error } = await withTimeout(
      supabase.from('members').select('*').eq('code', code).maybeSingle(),
      15_000,
      '校验邀请码'
    )
    if (error) fail(error, '校验邀请码')
    return (data as Member | null) ?? null
  } catch (e) {
    throw netHint('校验邀请码', e)
  }
}

export async function findMemberByName(name: string): Promise<Member | null> {
  const { data, error } = await withTimeout(
    supabase.from('members').select('*').eq('name', name.trim()).maybeSingle(),
    15_000,
    '查询成员'
  )
  if (error) fail(error, '查询成员')
  return (data as Member | null) ?? null
}

/** 成员表有任何写入 → 让清单缓存立刻失效，避免「改完看不到变化」 */
function invalidateMembers() {
  invalidateDedupe('members:')
}

export async function createMember(name: string, code: string): Promise<Member> {
  const { data, error } = await supabase.from('members').insert({ name, code }).select().single()
  if (error || !data) fail(error, '新增成员')
  invalidateMembers()
  return data as Member
}

export async function updateMember(
  id: string,
  patch: {
    name?: string
    code?: string
    my_name?: string | null
    avatar_url?: string | null
    gender?: Gender | null
    scratch_luck?: 'high' | 'low' | null
  }
): Promise<void> {
  const { error } = await supabase.from('members').update(patch).eq('id', id)
  if (error) fail(error, '修改成员')
  invalidateMembers()
}

/* ------------------------------ 头像 ------------------------------ */

/** 客户端图片上传大小上限：放宽到 50MB，并由前端高压缩算法自动压至 20KB 左右 */
const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024

const AVATAR_BUCKET = 'avatars'
/** 头像压到 60KB：既要比 20KB 的三餐图清楚一些，又不能让免费额度吃紧 */
const AVATAR_TARGET_BYTES = 60 * 1024

/**
 * 上传头像（压缩后存到 avatars bucket，返回公开地址）
 * 没跑 0010_avatars.sql（bucket / 权限没建）时给出明确的 SQL 文件名。
 */
export async function uploadAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('头像上传失败：请选择图片文件')
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new Error('头像上传失败：图片超过 50MB，换一张小一点的吧')

  let upload: File = file
  try {
    const c = await compressImage(file, AVATAR_TARGET_BYTES)
    upload = c.file
  } catch (e) {
    throw new Error(`头像处理失败：${(e as Error).message}`)
  }

  const bucket = supabase.storage.from(AVATAR_BUCKET)
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
  const { error } = await withTimeout(
    bucket.upload(path, upload, { cacheControl: '3600', contentType: 'image/jpeg' }),
    20_000,
    '头像上传'
  )

  if (error) {
    const msg = error.message ?? ''
    if (/bucket.*not.*found|not found|does not exist/i.test(msg)) {
      if (import.meta.env.DEV) console.error('[头像] 缺少 bucket', AVATAR_BUCKET, msg)
      throw new Error('头像上传失败：图片服务还没准备好，请稍后再试')
    }
    if (/row-level security|policy|permission|unauthorized|403/i.test(msg)) {
      if (import.meta.env.DEV) console.error('[头像] storage 写入权限不足', msg)
      throw new Error('头像上传失败：暂时没有上传权限，请稍后再试')
    }
    throw new Error(import.meta.env.DEV ? `头像上传失败：${msg}` : '头像上传失败，请稍后再试')
  }

  return bucket.getPublicUrl(path).data.publicUrl
}

/** 给某个成员设置头像（传 null 表示删掉头像，回到默认表情） */
export async function setMemberAvatar(id: string, url: string | null): Promise<void> {
  await updateMember(id, { avatar_url: url })
}

/** 某个成员眼里的「我」叫什么：单独设过就用她的，没设过返回空串（由调用方回落到全局昵称） */
export async function getMemberMyName(memberId: string | null): Promise<string> {
  if (!memberId) return ''
  const { data, error } = await supabase.from('members').select('my_name').eq('id', memberId).maybeSingle()
  if (error || !data) return ''
  return ((data.my_name as string | null) ?? '').trim()
}

export async function removeMember(id: string): Promise<void> {
  const { error } = await supabase.from('members').delete().eq('id', id)
  if (error) fail(error, '删除成员')
  invalidateMembers()
}

/* ------------------------------ 好友 ------------------------------ */

/**
 * 好友可见性总规则（管理员 是唯一例外）：
 * - 管理员 默认和所有账户都是好友：能看到所有人的动态 / 点赞 / 评论，也不用发申请；
 * - 其他账户之间完全隔离：不是好友就什么都看不到，也不能点赞评论；
 * - 加好友靠邀请码：搜到对方 → 发申请 → 对方接受后才算好友。
 * 一对人只存一行（谁发的申请记在 requester_id），备注各存各的，互不可见。
 */

/** 我所有的关系行（含待接受申请） */
export async function listFriendships(memberId: string): Promise<Friendship[]> {
  const { data, error } = await withTimeout(
    supabase
      .from('friendships')
      .select('*')
      .or(`requester_id.eq.${memberId},addressee_id.eq.${memberId}`)
      .order('updated_at', { ascending: false }),
    15_000,
    '加载好友'
  )
  if (error) fail(error, '加载好友')
  return (data ?? []) as Friendship[]
}

/** 管理员查看所有成员之间的好友关系。 */
export async function listAllFriendships(): Promise<Friendship[]> {
  const { data, error } = await withTimeout(
    supabase.from('friendships').select('*').order('updated_at', { ascending: false }),
    15_000,
    '加载好友关系'
  )
  if (error) fail(error, '加载好友关系')
  return (data ?? []) as Friendship[]
}

/** 管理员直接把两个成员设为好友；已有申请则直接通过。 */
export async function adminSetFriendship(memberAId: string, memberBId: string): Promise<void> {
  if (memberAId === memberBId) throw new Error('不能把同一个人设置成自己的好友')
  const existing = (await listFriendships(memberAId)).find(
    (f) => f.requester_id === memberBId || f.addressee_id === memberBId
  )
  if (existing?.status === 'accepted') return
  if (existing) {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', existing.id)
    if (error) fail(error, '设置好友关系')
    return
  }
  const { error } = await supabase.from('friendships').insert({
    requester_id: memberAId,
    addressee_id: memberBId,
    status: 'accepted',
  })
  if (error) fail(error, '设置好友关系')
}

/** 管理员解除两个成员之间的好友关系。 */
export async function adminRemoveFriendship(memberAId: string, memberBId: string): Promise<void> {
  const existing = (await listFriendships(memberAId)).find(
    (f) => f.requester_id === memberBId || f.addressee_id === memberBId
  )
  if (!existing) return
  const { error } = await supabase.from('friendships').delete().eq('id', existing.id)
  if (error) fail(error, '解除好友关系')
}

async function membersById(ids: string[]): Promise<Map<string, Member>> {
  if (!ids.length) return new Map()
  const { data } = await supabase.from('members').select('*').in('id', ids)
  return new Map(((data ?? []) as Member[]).map((m) => [m.id, m]))
}

/** 一行关系里「对方」是谁 */
function otherIdOf(f: Friendship, myId: string): string {
  return f.requester_id === myId ? f.addressee_id : f.requester_id
}

/** 一行关系里「我给对方的备注」 */
function noteOf(f: Friendship, myId: string): string {
  return ((f.requester_id === myId ? f.requester_note : f.addressee_note) ?? '').trim()
}

/** 好友列表（只要 accepted 的） */
export async function listFriends(memberId: string): Promise<FriendProfile[]> {
  const rows = (await listFriendships(memberId)).filter((r) => r.status === 'accepted')
  if (!rows.length) return []

  const byId = await membersById(rows.map((r) => otherIdOf(r, memberId)))
  return rows.map((r) => {
    const id = otherIdOf(r, memberId)
    const m = byId.get(id)
    const name = m?.name ?? '她'
    const note = noteOf(r, memberId)
    return {
      memberId: id,
      name,
      avatarUrl: m?.avatar_url ?? '',
      note,
      shownName: note || name,
      friendshipId: r.id,
      since: r.updated_at,
    }
  })
}

/** 待处理的申请：incoming 别人申请我 / outgoing 我申请的 */
export async function listFriendRequests(
  memberId: string
): Promise<{ incoming: FriendRequestItem[]; outgoing: FriendRequestItem[] }> {
  const rows = (await listFriendships(memberId)).filter((r) => r.status === 'pending')
  if (!rows.length) return { incoming: [], outgoing: [] }

  const byId = await membersById(rows.map((r) => otherIdOf(r, memberId)))
  const toItem = (r: Friendship): FriendRequestItem => {
    const id = otherIdOf(r, memberId)
    const m = byId.get(id)
    return {
      friendshipId: r.id,
      memberId: id,
      name: m?.name ?? '她',
      avatarUrl: m?.avatar_url ?? '',
      createdAt: r.created_at,
    }
  }

  return {
    incoming: rows.filter((r) => r.addressee_id === memberId).map(toItem),
    outgoing: rows.filter((r) => r.requester_id === memberId).map(toItem),
  }
}

/**
 * 按昵称搜人加好友。返回对方资料和「我现在和 TA 是什么关系」；
 * 查无此人返回 null（调用方负责提示「没找到这个昵称」）。
 */
export async function searchFriendByName(
  myId: string,
  searchName: string,
  adminDisplayName?: string
): Promise<FriendSearchResult | null> {
  const normalized = searchName.trim()
  if (!normalized) return null

  // 管理员的名字可以匹配全局昵称、专属昵称或默认配置
  if (
    normalized === ADMIN_NAME ||
    (adminDisplayName && normalized === adminDisplayName)
  ) {
    const base = {
      memberId: '__admin__',
      name: adminDisplayName || ADMIN_NAME,
      avatarUrl: '',
    }
    return { ...base, relation: 'accepted' as FriendRelation, friendshipId: null }
  }

  const target = await findMemberByName(normalized)
  if (!target) return null

  const base = {
    memberId: target.id,
    name: target.name,
    avatarUrl: target.avatar_url ?? '',
  }

  if (target.id === myId) return { ...base, relation: 'self' as FriendRelation, friendshipId: null }

  const f = (await listFriendships(myId)).find((r) => r.requester_id === target.id || r.addressee_id === target.id)
  const relation: FriendRelation = !f
    ? 'none'
    : f.status === 'accepted'
      ? 'accepted'
      : f.addressee_id === myId
        ? 'incoming'
        : 'outgoing'

  return { ...base, relation, friendshipId: f?.id ?? null }
}

/** 发好友申请（重复申请会给出人话提示） */
export async function sendFriendRequest(myId: string, targetId: string): Promise<void> {
  if (myId === targetId) throw new Error('不能添加自己为好友哦～')
  const f = (await listFriendships(myId)).find((r) => r.requester_id === targetId || r.addressee_id === targetId)
  if (f?.status === 'accepted') throw new Error('你们已经是好友啦')
  if (f) {
    throw new Error(
      f.addressee_id === myId ? '对方已经向你发过申请了，在上面点「接受」就好 🤝' : '申请已经发出去了，等对方接受一下吧'
    )
  }
  const { error } = await supabase
    .from('friendships')
    .insert({ requester_id: myId, addressee_id: targetId, status: 'pending' })
  if (error) fail(error, '发送好友申请')
}

/** 接受申请：变成好友，从此互相可见、可互动 */
export async function acceptFriendRequest(friendshipId: string): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted', updated_at: new Date().toISOString() })
    .eq('id', friendshipId)
    .select('id')
  if (error) fail(error, '接受好友申请')
}

/** 拒绝申请 / 撤回申请 / 删除好友：都是删掉这一行关系（删了还能重新申请） */
export async function dropFriendship(friendshipId: string): Promise<void> {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId)
  if (error) fail(error, '处理好友关系')
}

/** 给好友写备注：只有自己能看到，显示时优先于对方昵称，对方完全无感 */
export async function setFriendNote(myId: string, friendId: string, note: string): Promise<void> {
  const f = (await listFriendships(myId)).find((r) => r.requester_id === friendId || r.addressee_id === friendId)
  if (!f) throw new Error('你们已经不是好友了，刷新一下再看看')
  const col = f.requester_id === myId ? 'requester_note' : 'addressee_note'
  const { error } = await supabase
    .from('friendships')
    .update({ [col]: note.trim() || null, updated_at: new Date().toISOString() })
    .eq('id', f.id)
  if (error) fail(error, '保存备注')
}

/* --------------------------- 互动空间甜蜜聊天 --------------------------- */

function coupleChannelName(userA: string, userB: string): string {
  const [first, second] = userA < userB ? [userA, userB] : [userB, userA]
  return `couple-chat-${first}-${second}`
}

export type CoupleWish = {
  id: string
  owner_id: string
  member_a: string
  member_b: string
  text: string
  /** 历史遗留字段：心愿池不再区分难度，数据库默认值兜底 */
  level?: '轻松' | '认真' | '挑战'
  owner_name: string
  created_at: string
}

export function couplePair(userA: string, userB: string): [string, string] {
  return userA < userB ? [userA, userB] : [userB, userA]
}

/**
 * 管理员没有 members 记录，他的三餐 / 订单 / 动态的 member_id 都是空。
 * 客户端里用 '__admin__' 这个哨兵代表「管理员本人」，取数时翻译成 `member_id is null`。
 * 翻译逻辑本身在 lib/memberScope（纯函数 + 单测），这里只做转出，保持旧的导入路径可用。
 */
export { ADMIN_MEMBER, scopeMemberIds }
export type { MemberKey }

/** 心愿列表需要的列（不含 created_at 之外的冗余字段） */
const WISH_COLUMNS = 'id, owner_id, member_a, member_b, text, owner_name, created_at'

export async function listCoupleWishes(userA: string, userB: string): Promise<CoupleWish[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_wishes')
    .select(WISH_COLUMNS)
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('created_at', { ascending: true })
    // 心愿池超过 300 条属于极端情况，截断可避免列表越用越慢
    .limit(300)
  if (error) fail(error, '加载心愿')
  return (data ?? []) as CoupleWish[]
}

/** 只取数量：入口卡片显示「N 个心愿」时不必把心愿正文全部下载 */
export async function countCoupleWishes(userA: string, userB: string): Promise<number> {
  if (!userA || !userB || userA === userB) return 0
  const [memberA, memberB] = couplePair(userA, userB)
  const { count, error } = await supabase
    .from('couple_wishes')
    .select('id', { count: 'exact', head: true })
    .eq('member_a', memberA)
    .eq('member_b', memberB)
  if (error) fail(error, '统计心愿')
  return count ?? 0
}

export async function createCoupleWish(input: {
  ownerId: string
  userA: string
  userB: string
  text: string
  ownerName: string
}): Promise<CoupleWish> {
  const [memberA, memberB] = couplePair(input.userA, input.userB)
  const { data, error } = await supabase
    .from('couple_wishes')
    .insert({
      owner_id: input.ownerId,
      member_a: memberA,
      member_b: memberB,
      text: input.text.trim(),
      owner_name: input.ownerName,
    })
    .select()
    .single()
  if (error || !data) fail(error, '保存心愿')
  return data as CoupleWish
}

export async function listAllCoupleWishes(): Promise<CoupleWish[]> {
  const { data, error } = await supabase.from('couple_wishes').select('*').order('created_at', { ascending: false })
  if (error) fail(error, '加载全部秘密心愿')
  return (data ?? []) as CoupleWish[]
}

export async function updateCoupleWish(id: string, text: string): Promise<void> {
  const value = text.trim()
  if (!value) throw new Error('心愿内容不能为空')
  const { error } = await supabase.from('couple_wishes').update({ text: value }).eq('id', id)
  if (error) fail(error, '修改秘密心愿')
}

export type CoupleEventPayload =
  | { type: 'chat'; data: { id: string; sender_id: string; receiver_id: string; content: string; created_at: string } }
  | { type: 'wish_add'; data: { id: string; text: string; level: '轻松' | '认真' | '挑战'; owner: string } }
  | { type: 'wish_draw'; data: { id: string; text: string; level: '轻松' | '认真' | '挑战'; owner: string; drawer: string } }
  | { type: 'choice_submit'; data: { questionId: string; senderId: string; choice: string } }
  | { type: 'question_change'; data: { question: { id: string; title: string; a: string; b: string; kind: '轻松版' | '走心版' | '自定义' } } }

export function subscribeCoupleEvents(
  userA: string,
  userB: string,
  onEvent: (event: CoupleEventPayload) => void
): () => void {
  if (!userA || !userB || userA === userB) return () => {}
  // 实时通道被网络拦截时直接跳过（聊天/愿望的兜底由 REST 轮询负责，不空耗 socket）
  if (getProbeState() === 'broken') return () => {}
  const channelName = coupleChannelName(userA, userB)
  const channel = supabase.channel(channelName)
  channel
    .on('broadcast', { event: 'couple_event' }, (payload) => {
      if (payload.payload) onEvent(payload.payload as CoupleEventPayload)
    })
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}

export async function broadcastCoupleEvent(
  userA: string,
  userB: string,
  event: CoupleEventPayload
): Promise<void> {
  if (!userA || !userB || userA === userB) return
  // 通道不通时跳过广播（数据本身已落库，对方靠轮询兜底），并避免创建悬空 channel
  if (getProbeState() === 'broken') return
  const channelName = coupleChannelName(userA, userB)
  const channel = supabase.channel(channelName)
  try {
    if (!(await waitForSubscribe(channel))) return
    await channel.send({
      type: 'broadcast',
      event: 'couple_event',
      payload: event,
    })
  } finally {
    // 无论订阅超时、发送失败还是成功，都必须关闭临时频道，避免悬空 channel 累积
    void supabase.removeChannel(channel)
  }
}

export function subscribeCoupleMessages(
  userA: string,
  userB: string,
  onMessage: (msg: { id: string; sender_id: string; receiver_id: string; content: string; created_at: string }) => void
): () => void {
  if (!userA || !userB || userA === userB) return () => {}
  if (getProbeState() === 'broken') return () => {}
  const channelName = coupleChannelName(userA, userB)
  const channel = supabase.channel(channelName)
  channel
    .on('broadcast', { event: 'new_message' }, (payload) => {
      if (payload.payload) onMessage(payload.payload)
    })
    .subscribe()

  return () => {
    void supabase.removeChannel(channel)
  }
}

export type CoupleChatMessage = {
  id: string
  sender_id: string
  receiver_id: string
  content: string
  created_at: string
}

export async function broadcastCoupleMessage(
  senderId: string,
  receiverId: string,
  content: string
): Promise<CoupleChatMessage> {
  const clean = content.trim()
  if (!clean) throw new Error('消息内容不能为空')

  // 持久化入库（id 由数据库生成 uuid）：对方任何时候进来都能拉到历史留言
  try {
    const { data, error } = await supabase
      .from('couple_messages')
      .insert({ sender_id: senderId, receiver_id: receiverId, content: clean })
      .select()
      .single()
    if (!error && data) return data as CoupleChatMessage
  } catch {
    // 表不存在等情况走下面的降级通道
  }

  // 降级：本地生成消息并走临时广播，至少保证在线双方实时可见
  const fallback: CoupleChatMessage = {
    id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `msg-${Date.now()}`,
    sender_id: senderId,
    receiver_id: receiverId,
    content: clean,
    created_at: new Date().toISOString(),
  }
  if (getProbeState() !== 'broken') {
    const channelName = coupleChannelName(senderId, receiverId)
    const channel = supabase.channel(channelName)
    try {
      if (await waitForSubscribe(channel)) {
        await channel.send({ type: 'broadcast', event: 'new_message', payload: fallback })
      }
    } catch {
      // 广播失败不影响已入库的消息：对方靠轮询仍能拉到
    } finally {
      void supabase.removeChannel(channel)
    }
  }
  return fallback
}

/**
 * 最近 100 条甜蜜留言，**按时间倒序返回（最新的在最前面）**。
 * 两个要点：
 * 1. 必须按时间倒序取「最新」100 条 —— 之前是正序 + limit(100)，
 *    留言超过 100 条后就永远只能拿到最早的那 100 条（新留言看不到）。
 * 2. 结果不再翻回正序 —— 留言板改成倒序展示，最新的在最上面。
 */
export interface CoupleMessageRow {
  id: string
  sender_id: string
  receiver_id: string
  content: string
  created_at: string
}

export async function listCoupleMessages(userA: string, userB: string): Promise<CoupleMessageRow[]> {
  if (!userA || !userB || userA === userB) return []
  try {
    const { data, error } = await supabase
      .from('couple_messages')
      .select('id, sender_id, receiver_id, content, created_at')
      .or(`and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`)
      .order('created_at', { ascending: false })
      .limit(100)
    if (!error && data) return data as CoupleMessageRow[]
  } catch {
    // 降级返回空
  }
  return []
}

/** 留言条数（入口卡片用，不下载留言内容） */
export async function countCoupleMessages(userA: string, userB: string): Promise<number> {
  if (!userA || !userB || userA === userB) return 0
  const { count, error } = await supabase
    .from('couple_messages')
    .select('id', { count: 'exact', head: true })
    .or(`and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`)
  if (error) fail(error, '统计留言')
  return count ?? 0
}

/* ------------------------ 互动空间双人同步（心愿 / 抉择） ------------------------ */

export type CoupleQuizQuestion = {
  id: string
  title: string
  a: string
  b: string
  kind: '轻松版' | '走心版' | '深度版' | '自定义'
}

export async function listCoupleQuizBank(seedQuestions: CoupleQuizQuestion[] = []): Promise<CoupleQuizBankRow[]> {
  const { data: state, error: stateError } = await supabase.from('couple_quiz_bank_state').select('seeded_at').eq('id', true).maybeSingle()
  if (stateError) fail(stateError, '读取抉择题库初始化状态')
  if (!state && seedQuestions.length) {
    const { data: existing, error: countError } = await supabase.from('couple_quiz_questions').select('id').limit(1)
    if (countError) fail(countError, '检查抉择题库')
    if (!existing?.length) await importCoupleQuizBank(seedQuestions)
    const { error: seedError } = await supabase.from('couple_quiz_bank_state').upsert({ id: true }, { onConflict: 'id', ignoreDuplicates: true })
    if (seedError) fail(seedError, '初始化抉择题库')
  }
  const { data, error } = await supabase.from('couple_quiz_questions').select('*').order('sort_order').order('created_at')
  if (error) fail(error, '加载抉择题库')
  return (data ?? []).map((row) => ({
    ...row,
    a: row.option_a,
    b: row.option_b,
  })) as CoupleQuizBankRow[]
}

export async function importCoupleQuizBank(questions: CoupleQuizQuestion[]): Promise<void> {
  const rows = questions.map((question, index) => ({
    id: question.id,
    title: question.title.trim(),
    option_a: question.a.trim(),
    option_b: question.b.trim(),
    kind: question.kind,
    sort_order: index,
  }))
  for (let index = 0; index < rows.length; index += 100) {
    const { error } = await supabase.from('couple_quiz_questions').upsert(rows.slice(index, index + 100), { onConflict: 'id', ignoreDuplicates: true })
    if (error) fail(error, '导入现有抉择题库')
  }
}

export async function saveCoupleQuizBankQuestion(question: Pick<CoupleQuizQuestion, 'title' | 'a' | 'b' | 'kind'> & { id?: string; sort_order?: number }): Promise<void> {
  const payload = {
    title: question.title.trim(),
    option_a: question.a.trim(),
    option_b: question.b.trim(),
    kind: question.kind,
    ...(question.sort_order !== undefined ? { sort_order: question.sort_order } : {}),
    updated_at: new Date().toISOString(),
  }
  const query = question.id
    ? supabase.from('couple_quiz_questions').update(payload).eq('id', question.id)
    : supabase.from('couple_quiz_questions').insert(payload)
  const { error } = await query
  if (error) fail(error, question.id ? '更新抉择题目' : '新增抉择题目')
}

export async function setCoupleQuizBankQuestionEnabled(id: string, enabled: boolean): Promise<void> {
  const { error } = await supabase.from('couple_quiz_questions').update({ enabled, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) fail(error, '更新题目状态')
}

export async function deleteCoupleQuizBankQuestion(id: string): Promise<void> {
  const { error } = await supabase.from('couple_quiz_questions').delete().eq('id', id)
  if (error) fail(error, '删除抉择题目')
}

export async function listCoupleQuizPairQuestions(userA: string, userB: string): Promise<CoupleQuizPairQuestionRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_quiz_pair_questions').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) fail(error, '加载情侣题目配置')
  return data ? [data as CoupleQuizPairQuestionRow] : []
}

export async function saveCoupleQuizPairQuestions(userA: string, userB: string, questionIds: string[]): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请选择有效的情侣成员')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_quiz_pair_questions').upsert({
    member_a: memberA,
    member_b: memberB,
    question_ids: [...new Set(questionIds)],
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '保存情侣题目配置')
}

/** 每对好友一行的同步抉择会话：换题覆盖、双方提交齐了自动 revealed */
export interface CoupleQuizRow {
  member_a: string
  member_b: string
  question: CoupleQuizQuestion | null
  choice_a: string | null
  choice_b: string | null
  status: 'answering' | 'revealed'
  history_id: string | null
  updated_at: string
}

export interface CoupleQuizBankRow extends CoupleQuizQuestion {
  option_a: string
  option_b: string
  enabled: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export interface CoupleQuizPairQuestionRow {
  member_a: string
  member_b: string
  question_ids: string[]
  updated_at: string
}

export interface CoupleQuizHistoryRow {
  id: string
  member_a: string
  member_b: string
  question_id: string
  question_title: string
  question_kind: string
  option_a: string
  option_b: string
  choice_a: string | null
  choice_b: string | null
  status: 'answering' | 'revealed'
  matched: boolean | null
  started_at: string
  choice_a_at: string | null
  choice_b_at: string | null
  revealed_at: string | null
  created_at: string
}

export type CoupleEventType = 'wish_add' | 'wish_draw' | 'love_unlock' | 'quiz_note'

/** 好友对共享的追加式互动日志：对端离线也不丢，回来后可回放 */
export interface CoupleEventRow {
  id: string
  member_a: string
  member_b: string
  sender_id: string
  type: string
  payload: Record<string, unknown>
  created_at: string
}

/** 回放最近 N 条互动事件（按时间正序返回） */
export async function listCoupleEvents(userA: string, userB: string, limit = 50): Promise<CoupleEventRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_events')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载互动动态')
  return ((data ?? []) as CoupleEventRow[]).reverse()
}

/** 追加一条互动事件（心愿新增、抽签结果等），实时推送给对端 */
export async function appendCoupleEvent(
  userA: string,
  userB: string,
  senderId: string,
  type: CoupleEventType,
  payload: Record<string, unknown>
): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_events').insert({
    member_a: memberA,
    member_b: memberB,
    sender_id: senderId,
    type,
    payload,
  })
  if (error) fail(error, '同步互动动态')
}

/** 读取当前同步抉择会话；还没开过题时返回 null */
export async function fetchCoupleQuiz(userA: string, userB: string): Promise<CoupleQuizRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_quiz')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) fail(error, '加载同步抉择')
  return (data as CoupleQuizRow | null) ?? null
}

/** 出题 / 换题：创建历史快照，再更新双方共享的当前会话 */
export async function resetCoupleQuiz(userA: string, userB: string, question: CoupleQuizQuestion): Promise<string | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data: history, error: historyError } = await supabase
    .from('couple_quiz_history')
    .insert({
      member_a: memberA,
      member_b: memberB,
      question_id: question.id,
      question_title: question.title,
      question_kind: question.kind,
      option_a: question.a,
      option_b: question.b,
    })
    .select('id')
    .single()
  if (historyError) fail(historyError, '保存答题历史')
  const { error } = await supabase
    .from('couple_quiz')
    .upsert(
      {
        member_a: memberA,
        member_b: memberB,
        question,
        choice_a: null,
        choice_b: null,
        status: 'answering',
        history_id: history.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'member_a,member_b' }
    )
  if (error) fail(error, '同步题目')
  return history.id as string
}

/** 提交自己的选择，并同步更新对应历史；双方都选好后状态自动变为 revealed */
export async function saveCoupleQuizChoice(
  userA: string,
  userB: string,
  memberId: string,
  choice: string
): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const col = memberId === memberA ? 'choice_a' : 'choice_b'
  const atCol = col === 'choice_a' ? 'choice_a_at' : 'choice_b_at'
  const current = await fetchCoupleQuiz(userA, userB)
  if (!current?.question) throw new Error('还没有进行中的题目')
  let historyId = current.history_id
  if (!historyId) {
    const { data: history, error: historyError } = await supabase
      .from('couple_quiz_history')
      .insert({
        member_a: memberA,
        member_b: memberB,
        question_id: current.question.id,
        question_title: current.question.title,
        question_kind: current.question.kind,
        option_a: current.question.a,
        option_b: current.question.b,
        choice_a: current.choice_a,
        choice_b: current.choice_b,
        status: current.status,
      })
      .select('id')
      .single()
    if (historyError || !history) fail(historyError ?? new Error('未返回历史记录编号'), '补存答题历史')
    historyId = history.id as string
    const { error: linkError } = await supabase
      .from('couple_quiz')
      .update({ history_id: historyId })
      .eq('member_a', memberA)
      .eq('member_b', memberB)
    if (linkError) fail(linkError, '关联答题历史')
  }
  const existingChoice = col === 'choice_a' ? current.choice_a : current.choice_b
  if (existingChoice) throw new Error('你已经提交过答案，请等待对方回答后揭晓')
  const nextA = col === 'choice_a' ? choice : current.choice_a
  const nextB = col === 'choice_b' ? choice : current.choice_b
  const nextStatus = nextA && nextB ? 'revealed' : 'answering'
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('couple_quiz')
    .update({ [col]: choice, status: nextStatus, updated_at: now })
    .eq('member_a', memberA)
    .eq('member_b', memberB)
  if (error) fail(error, '提交选择')
  if (current.history_id) {
    const { error: historyError } = await supabase
      .from('couple_quiz_history')
      .update({
        [col]: choice,
        [atCol]: now,
        status: nextStatus,
        matched: nextStatus === 'revealed' ? nextA === nextB : null,
        ...(nextStatus === 'revealed' ? { revealed_at: now } : {}),
      })
      .eq('id', current.history_id)
    if (historyError) fail(historyError, '更新答题历史')
  }
  if (nextStatus === 'revealed' && current.status !== 'revealed') {
    const recipient = memberId === memberA ? memberB : memberA
    await notifyCoupleQuizReveal(recipient, historyId, current.question.title)
  }
}

export async function fetchCoupleQuizHistory(id: string): Promise<CoupleQuizHistoryRow | null> {
  if (!id) return null
  const { data, error } = await supabase.from('couple_quiz_history').select('*').eq('id', id).maybeSingle()
  if (error) fail(error, '加载答题历史')
  return (data as CoupleQuizHistoryRow | null) ?? null
}

/**
 * 做过的题目 id 清单（「不再重复出题」与进度条用）。
 * 只取 question_id 一列：以前为了算进度把整条答题记录（含双方答案、题面）全下载，
 * 做了几百题后一次请求就是几百 KB。
 */
export async function listCoupleQuizUsedIds(userA: string, userB: string): Promise<string[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_quiz_history')
    .select('question_id')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    // 全量取是刻意的：用于「跨所有已做题去重 + 进度分母」，改服务端分页会让跨页去重失效。
    // 已优化为只取单列且两人量级有限，5000 是安全上限而非分页入口。
    .limit(5000)
  if (error) fail(error, '加载已做题目')
  return [...new Set((data ?? []) as { question_id: string }[])]
    .map((row) => row.question_id)
    .filter(Boolean)
}

/** 答过的真心话题面（入口卡片算进度用，不下发答案内容） */
/** 答题记录条数（入口卡片用，不下载题目与答案） */
export async function countCoupleQuizHistory(userA: string, userB: string): Promise<number> {
  if (!userA || !userB || userA === userB) return 0
  const [memberA, memberB] = couplePair(userA, userB)
  const { count, error } = await supabase
    .from('couple_quiz_history')
    .select('id', { count: 'exact', head: true })
    .eq('member_a', memberA)
    .eq('member_b', memberB)
  if (error) fail(error, '统计同步抉择进度')
  return count ?? 0
}

export async function listCoupleTruthPrompts(userA: string, userB: string): Promise<string[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_truth_dare')
    .select('prompt')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .limit(500)
  if (error) fail(error, '加载真心话进度')
  return [...new Set(((data ?? []) as { prompt: string }[]).map((row) => row.prompt).filter(Boolean))]
}

/** 互动入口卡片上的四项计数（心愿/留言/抉择/真心话）。短时缓存，避免停留入口页反复轮询时重复打网络。 */
export interface GridCounts {
  wishes: number
  messages: number
  quizDone: number
  truthDone: number
}

export function loadGridCounts(userA: string, userB: string): Promise<GridCounts> {
  if (!userA || !userB || userA === userB) return Promise.resolve({ wishes: 0, messages: 0, quizDone: 0, truthDone: 0 })
  return deduped(`gridCounts:${userA}:${userB}`, 5_000, async () => {
    const [wishes, messages, quizDone, truthPrompts] = await Promise.all([
      countCoupleWishes(userA, userB),
      countCoupleMessages(userA, userB),
      countCoupleQuizHistory(userA, userB),
      listCoupleTruthPrompts(userA, userB),
    ])
    return { wishes, messages, quizDone, truthDone: truthPrompts.length }
  })
}

/** 心愿/留言/答题写操作后调用，让入口计数缓存立即失效 */
export function invalidateGridCounts(userA: string, userB: string): void {
  invalidateDedupe(`gridCounts:${userA}:${userB}`)
}

export interface CoupleTruthPromptRow {
  id: string
  member_a: string
  member_b: string
  prompt: string
  created_by: string
  created_at: string
}

export async function listCoupleTruthPromptBank(userA: string, userB: string): Promise<CoupleTruthPromptRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_truth_prompts')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) fail(error, '加载自定义真心话题库')
  return (data ?? []) as CoupleTruthPromptRow[]
}

export async function addCoupleTruthPrompt(userA: string, userB: string, createdBy: string, prompt: string): Promise<CoupleTruthPromptRow> {
  const clean = prompt.trim().slice(0, 300)
  if (!clean) throw new Error('题目不能为空')
  const [memberA, memberB] = couplePair(userA, userB)
  /* 题目按「情侣对 + 题目内容」唯一。已存在时必须保留原出题人：
     出题人决定了谁能抽到这道题，被后加的人覆盖会把归属翻转，对方就抽不到了。 */
  const { data: exists, error: existError } = await supabase
    .from('couple_truth_prompts')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('prompt', clean)
    .maybeSingle()
  if (existError) fail(existError, '保存自定义真心话题目')
  if (exists) return exists as CoupleTruthPromptRow
  const { data, error } = await supabase
    .from('couple_truth_prompts')
    .insert({ member_a: memberA, member_b: memberB, created_by: createdBy, prompt: clean })
    .select()
    .single()
  if (error || !data) fail(error, '保存自定义真心话题目')
  return data as CoupleTruthPromptRow
}

export async function deleteCoupleTruthPrompt(id: string): Promise<void> {
  const { error } = await supabase.from('couple_truth_prompts').delete().eq('id', id)
  if (error) fail(error, '删除自定义真心话题目')
}

/** 大冒险自定义题库：字段与抽取口径和真心话题库保持一致 */
export interface CoupleDarePromptRow {
  id: string
  member_a: string
  member_b: string
  prompt: string
  created_by: string
  created_at: string
}

export async function listCoupleDarePromptBank(userA: string, userB: string): Promise<CoupleDarePromptRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_dare_prompts')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('created_at', { ascending: false })
    .limit(300)
  if (error) fail(error, '加载自定义大冒险题库')
  return (data ?? []) as CoupleDarePromptRow[]
}

export async function addCoupleDarePrompt(userA: string, userB: string, createdBy: string, prompt: string): Promise<CoupleDarePromptRow> {
  const clean = prompt.trim().slice(0, 300)
  if (!clean) throw new Error('题目不能为空')
  const [memberA, memberB] = couplePair(userA, userB)
  /* 已存在时保留原出题人：归属决定了谁能抽到这道题，被覆盖会让对方抽不到 */
  const { data: exists, error: existError } = await supabase
    .from('couple_dare_prompts')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('prompt', clean)
    .maybeSingle()
  if (existError) fail(existError, '保存自定义大冒险题目')
  if (exists) return exists as CoupleDarePromptRow
  const { data, error } = await supabase
    .from('couple_dare_prompts')
    .insert({ member_a: memberA, member_b: memberB, created_by: createdBy, prompt: clean })
    .select()
    .single()
  if (error || !data) fail(error, '保存自定义大冒险题目')
  return data as CoupleDarePromptRow
}

export async function deleteCoupleDarePrompt(id: string): Promise<void> {
  const { error } = await supabase.from('couple_dare_prompts').delete().eq('id', id)
  if (error) fail(error, '删除自定义大冒险题目')
}

export async function listCoupleQuizHistory(userA: string, userB: string, limit = 200): Promise<CoupleQuizHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_quiz_history').select('*')
    .eq('member_a', memberA).eq('member_b', memberB).order('created_at', { ascending: false }).limit(limit)
  if (error) fail(error, '加载答题历史')
  return (data ?? []) as CoupleQuizHistoryRow[]
}

export async function listAllCoupleQuizHistory(limit = 1000): Promise<CoupleQuizHistoryRow[]> {
  const { data, error } = await supabase.from('couple_quiz_history').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error) fail(error, '加载全部答题历史')
  return (data ?? []) as CoupleQuizHistoryRow[]
}

/* ------------------------ 真心话大冒险（记录 + 双方共享） ------------------------ */

export type CoupleTruthDareType = 'truth' | 'dare'

export interface CoupleTruthDareRow {
  id: string
  member_a: string
  member_b: string
  sender_id: string
  sender_name: string
  type: CoupleTruthDareType
  prompt: string
  answer: string | null
  answered_at: string | null
  created_at: string
}

/** 真心话答案提交后通知对方（铃铛 + 弹提醒），对方即刻知晓 */
async function notifyCoupleTruthAnswer(recipient: string, prompt: string): Promise<void> {
  try {
    await insertFeedNotices([recipient], {
      sender_name: '',
      type: 'truth',
      post_id: null,
      title: '真心话有新回答',
      body: `「${clip(prompt, 20)}」的答案已提交，去互动空间看看吧`,
    })
  } catch (error) {
    console.warn('写入真心话通知失败', error)
  }
}

/**
 * 扫雷轮到对方时的铃铛提醒（行动方点完格子、轮到对方时落一条）。
 * 通知落库后即使对方离线，回来登录也能在铃铛看到未读。
 */
export async function notifyMinesTurn(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'mines',
    post_id: null,
    title: '💣 轮到你拆雷了',
    body: `${senderName} 刚点完一格，快去互动空间 → 情侣扫雷吧～`,
  })
}

/** 扫雷新局已生成且先手是对方：落一条铃铛提醒（对方离线也能看到） */
export async function notifyMinesNew(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'mines',
    post_id: null,
    title: '💣 扫雷新一局开好啦',
    body: `${senderName} 生成了新雷区，先手已定，快去看看吧～`,
  })
}

/** 飞行棋轮到对方掷骰：行动方走完后落一条铃铛提醒（对方离线也能看到） */
export async function notifyBoardTurn(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'board',
    post_id: null,
    title: '🎲 轮到你掷骰了',
    body: `${senderName} 走完啦，快去互动空间 → 情侣飞行棋吧～`,
  })
}

/** 飞行棋新棋盘已生成且先手是对方：落一条铃铛提醒（对方离线也能看到） */
export async function notifyBoardNew(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'board',
    post_id: null,
    title: '🎯 飞行棋新棋盘开好啦',
    body: `${senderName} 生成了新棋盘，先手已定，快去看看吧～`,
  })
}

/** 摆方五福棋轮到对方：行动方走完后落一条铃铛提醒（对方离线也能看到） */
export async function notifyWufuTurn(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'wufu',
    post_id: null,
    title: '♟️ 轮到你下摆方了',
    body: `${senderName} 行动完啦，快去互动空间 → 摆方五福棋吧～`,
  })
}

/** 摆方新棋局已开且先手是对方：落一条铃铛提醒（对方离线也能看到） */
export async function notifyWufuNew(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'wufu',
    post_id: null,
    title: '♟️ 摆方新棋局开好啦',
    body: `${senderName} 摆好了新棋局，先手已定，快去看看吧～`,
  })
}

/** 留言板新留言：发送方落一条铃铛提醒给对方（对方离线也能看到） */
export async function notifyCoupleChatMessage(recipient: string, senderName: string, content: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'chat',
    post_id: null,
    title: '💬 留言板有新留言',
    body: `${senderName}：${clip(content, 24)}`,
  })
}

/** 催对方完成三餐打卡：自己已打完三餐、对方还没打完时，落一条铃铛提醒 */
export async function notifyCoupleMealNudge(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'love',
    post_id: null,
    title: '催你打卡啦',
    body: `${senderName} 已完成今日三餐打卡，就差你啦～`,
  })
}

/**
 * 双方三餐打卡齐、专属情话解锁：给两人的铃铛各落一条提醒。
 * 使用情侣 + 日期组成的稳定业务键，避免双方客户端同时检测到解锁时重复写入。
 */
export async function notifyLoveUnlocked(recipients: [string, string], senderName: string, day: string): Promise<void> {
  const unique = [...new Set(recipients.filter(Boolean))]
  if (unique.length < 2) return
  const pair = [...unique].sort().join(':')
  await insertFeedNotices(unique, {
    sender_name: senderName,
    type: 'love-unlocked',
    post_id: `love-unlocked:${day}:${pair}`,
    title: '今日专属情话已解锁',
    body: `你们俩今日三餐打卡都齐啦，快去看看吧～`,
  }, true)
}

/**
 * 三餐周期报告生成后自动推送给自己（顶栏铃铛）。
 * post_id 用「周期 + 情侣对」拼稳定业务键，配合 dedupeByPostId 在服务端去重：
 * 双方客户端、多台设备同时检测到周期结束也不会重复写入。
 */
export async function notifyMealReport(
  recipients: string[],
  senderName: string,
  periodKey: string,
  title: string,
  body: string
): Promise<void> {
  const unique = [...new Set(recipients.filter(Boolean))]
  if (!unique.length) return
  const pair = [...unique].sort().join(':')
  await insertFeedNotices(unique, {
    sender_name: senderName,
    type: 'meal-report',
    post_id: `meal-report:${periodKey}:${pair}`,
    title,
    body,
  }, true)
}

/**
 * 时光胶囊开封铃铛提醒（到约定日才写，写信本身不打扰对方）：
 * 服务端 RPC 按模块开关过滤并用唯一索引原子去重，多端同时打开也不重复。
 */
export async function notifyCapsuleOpen(
  recipients: string[],
  capsuleId: string,
  title: string,
  body: string
): Promise<void> {
  const unique = [...new Set(recipients.filter(Boolean))]
  if (!unique.length || !capsuleId) return
  const { error } = await supabase.rpc('insert_capsule_open_notice', {
    p_recipients: unique,
    p_post_id: capsuleId,
    p_title: title,
    p_body: body,
  })
  if (error) console.warn('时光胶囊铃铛提醒写入失败', error.message)
}

/**
 * 记录一次真心话 / 大冒险。
 * 真心话带 answer（必填由调用方保证），默认给对方落一条铃铛通知；
 * 大冒险只记录题目，不发通知（棋盘里抽到的传 notify: false 免打扰）。
 */
export async function createCoupleTruthDare(input: {
  userA: string
  userB: string
  senderId: string
  senderName: string
  type: CoupleTruthDareType
  prompt: string
  answer?: string
  notify?: boolean
}): Promise<CoupleTruthDareRow> {
  const [memberA, memberB] = couplePair(input.userA, input.userB)
  const answer = (input.answer ?? '').trim() || null
  const { data, error } = await supabase
    .from('couple_truth_dare')
    .insert({
      member_a: memberA,
      member_b: memberB,
      sender_id: input.senderId,
      sender_name: input.senderName,
      type: input.type,
      prompt: input.prompt.trim(),
      answer,
      answered_at: answer ? new Date().toISOString() : null,
    })
    .select()
    .single()
  if (error || !data) fail(error, '保存真心话大冒险记录')
  if (input.notify !== false && input.type === 'truth' && answer) {
    const recipient = input.senderId === memberA ? memberB : memberA
    await notifyCoupleTruthAnswer(recipient, input.prompt)
  }
  return data as CoupleTruthDareRow
}

export async function listCoupleTruthDare(userA: string, userB: string, limit = 100): Promise<CoupleTruthDareRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_truth_dare')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载真心话大冒险记录')
  return (data ?? []) as CoupleTruthDareRow[]
}

/** 管理员查看所有情侣的真心话大冒险记录 */
export async function listAllCoupleTruthDare(limit = 1000): Promise<CoupleTruthDareRow[]> {
  const { data, error } = await supabase
    .from('couple_truth_dare')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载全部真心话大冒险记录')
  return (data ?? []) as CoupleTruthDareRow[]
}

/** 管理员批量删除真心话大冒险记录 */
export async function deleteCoupleTruthDare(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_truth_dare').delete().in('id', ids)
  if (error) fail(error, '删除真心话大冒险记录')
}

/* ------------------------ 情侣联网飞行棋（双方轮流） ------------------------ */

export type CoupleBoardCellKind =
  | 'start'
  | 'end'
  | 'task'
  | 'forward'
  | 'back'
  | 'pause'
  | 'reroll'
  | 'truth'
  | 'dare'
  | 'goal'
  | 'penalty'
  | 'bonus'
  | 'release'

export interface CoupleBoardCell {
  kind: CoupleBoardCellKind
  text: string
  /** forward / back 的格数 */
  value?: number
}

export interface CoupleBoardLogItem {
  at: string
  text: string
}

export interface CoupleBoardState {
  size: number
  stepMin: number
  stepMax: number
  cells: CoupleBoardCell[]
  /** 双方位置：下标 0 = member_a（红棋），1 = member_b（蓝棋） */
  positions: [number, number]
  /** 当前该谁掷骰：0 = member_a，1 = member_b */
  turn: 0 | 1
  /** 各自被暂停的回合数 */
  paused: [number, number]
  /** 双方是否处于惩罚状态（踩到惩罚格后，直到踩到解锁格才解除）；旧棋局可能没有该字段 */
  penalty?: [boolean, boolean]
  dice: number | null
  log: CoupleBoardLogItem[]
  winner: 0 | 1 | null
  /** 踩到真心话格时待作答的题目（答完才清除） */
  pending: { type: 'truth'; prompt: string; player: 0 | 1 } | null
  /** 整局暂停（双方任一人可开启/解除）：暂停时双方可以去做别的，回来接着玩 */
  gamePaused?: boolean
}

export interface CoupleBoardGameRow {
  member_a: string
  member_b: string
  state: CoupleBoardState
  updated_at: string
}

export async function fetchCoupleBoardGame(userA: string, userB: string): Promise<CoupleBoardGameRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_board_games')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) fail(error, '加载飞行棋棋局')
  return (data as CoupleBoardGameRow | null) ?? null
}

/** 生成 / 更新共享棋局：双方实时同步，后写覆盖先写（回合校验由调用方负责） */
export async function upsertCoupleBoardGame(userA: string, userB: string, state: CoupleBoardState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再开始联网飞行棋')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_board_games')
    .upsert(
      { member_a: memberA, member_b: memberB, state, updated_at: new Date().toISOString() },
      { onConflict: 'member_a,member_b' }
    )
  if (error) fail(error, '同步飞行棋棋局')
}

/** 销毁共享棋局（结束本局）：数据库不再保留该局数据，之后可重新设置棋盘 */
export async function deleteCoupleBoardGame(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_board_games').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '结束飞行棋棋局')
}

export interface CoupleBoardGameHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleBoardState
  winner: 0 | 1
  finished_at: string
}

/** 一局结束时把整份棋局快照（棋盘、过程日志、最终位置、胜负）存进历史 */
export async function createCoupleBoardGameHistory(userA: string, userB: string, state: CoupleBoardState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('棋局归属异常，无法保存对局历史')
  if (state.winner === null) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_board_game_history')
    .insert({ member_a: memberA, member_b: memberB, state, winner: state.winner })
  if (error) fail(error, '保存飞行棋对局历史')
}

export async function listCoupleBoardGameHistory(
  userA: string,
  userB: string,
  limit = 20
): Promise<CoupleBoardGameHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_board_game_history')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载飞行棋对局历史')
  return (data ?? []) as CoupleBoardGameHistoryRow[]
}

/* ------------------------------ 情侣扫雷 ------------------------------ */

/** 扫雷格子状态：0 未开 1 已开（含踩雷） 2 标记疑似地雷 */
export const MINES_CELL = { closed: 0, opened: 1, flagged: 2 } as const

/** 踩雷触发的互动任务记录 */
export interface CoupleMinesHit {
  player: 0 | 1
  index: number
  task: string
  at: string
}

export interface CoupleMinesState {
  rows: number
  cols: number
  /** 地雷总数（开局设定） */
  mineTotal: number
  /** 地雷所在的格子下标（行 × cols + 列）；首次点开时才生成，保证第一步安全 */
  mines: number[]
  /** 每格状态，见 MINES_CELL */
  cells: number[]
  /** 轮到谁点：0 = member_a（❤️），1 = member_b（💙）；标记不消耗回合 */
  turn: 0 | 1
  log: CoupleBoardLogItem[]
  /** 踩雷记录：谁、哪格、触发的任务 */
  hits: CoupleMinesHit[]
  /** 通关时随机解锁的奖励文案 */
  reward: string | null
  /** 所有非地雷格子全部点开 = 通关 */
  cleared: boolean
}

export interface CoupleMinesRow {
  member_a: string
  member_b: string
  state: CoupleMinesState
  updated_at: string
}

export async function fetchCoupleMines(userA: string, userB: string): Promise<CoupleMinesRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_mines')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) fail(error, '加载情侣扫雷棋局')
  return (data as CoupleMinesRow | null) ?? null
}

/** 生成 / 更新共享扫雷：双方实时同步，后写覆盖先写（回合校验由调用方负责） */
export async function upsertCoupleMines(userA: string, userB: string, state: CoupleMinesState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再开始情侣扫雷')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_mines')
    .upsert(
      { member_a: memberA, member_b: memberB, state, updated_at: new Date().toISOString() },
      { onConflict: 'member_a,member_b' }
    )
  if (error) fail(error, '同步情侣扫雷棋局')
}

/** 销毁共享扫雷（结束本局）：数据库不再保留该局数据 */
export async function deleteCoupleMines(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_mines').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '结束情侣扫雷棋局')
}

export interface CoupleMinesHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleMinesState
  cleared: boolean
  finished_at: string
}

/** 表还没建好（迁移未执行）时静默跳过，不当成硬错误刷屏 */
export function isMissingTable(error: unknown): boolean {
  // PostgREST 的错误可能是 Error 实例，也可能是纯对象（code/message/details），
  // 两种都要认，否则 "Could not find the table ..." 会被当成真错误抛上去。
  const code = (error as { code?: string } | null)?.code
  if (code === 'PGRST205' || code === '42P01') return true
  const msg =
    error instanceof Error ? error.message : ((error as { message?: string } | null)?.message ?? String(error ?? ''))
  return /Could not find the table|relation .* does not exist/i.test(msg || '')
}

/** 一局通关时把整份棋局快照（棋盘、踩雷任务、奖励、结果）存进历史 */
export async function createCoupleMinesHistory(userA: string, userB: string, state: CoupleMinesState): Promise<void> {
  if (!userA || !userB || userA === userB) return
  if (!state.cleared) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_mines_history')
    .insert({ member_a: memberA, member_b: memberB, state, cleared: state.cleared })
  if (error && !isMissingTable(error)) fail(error, '保存情侣扫雷对局历史')
}

export async function listCoupleMinesHistory(
  userA: string,
  userB: string,
  limit = 20
): Promise<CoupleMinesHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_mines_history')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载情侣扫雷对局历史')
  }
  return (data ?? []) as CoupleMinesHistoryRow[]
}

/* ------------------------------ 情侣摆方（五福棋） ------------------------------ */

/**
 * 摆方（五福棋 / 五棍棋）棋局状态：
 * 25 个落子点（5×5，行优先），board 取值 0=空 / 1=member_a（❤️）/ 2=member_b（💙）。
 * 三阶段流转：place 摆子（先手 13 子、后手 12 子，落子成项立刻提对方子）→
 * forceRemove 逼子（摆满 25 点但全程没吃子时，后手先移出对方一子）→
 * walk 走子（棋子沿线走一格，再次成项照样提子）。
 * 胜负：一方只剩 2 子，或轮到行动的一方无路可走。
 */
export interface CoupleWufuState {
  board: number[]
  phase: 'place' | 'forceRemove' | 'walk'
  /** 先手方（摆 13 子、开局掷骰决定）：0 = member_a，1 = member_b */
  firstMover: 0 | 1
  /** 当前该谁行动（提子未完成时保持行动方不变） */
  turn: 0 | 1
  /** 已摆子数（摆子阶段 0～25） */
  placed: number
  /** 摆子阶段是否出现过提子（决定摆满后走「逼子」还是直接进入走子） */
  capturedInPlace: boolean
  /** 成项后待提子数：行动方点选对方棋子提走，提完才换人 */
  pendingCaptures: number
  log: { at: string; text: string }[]
  winner: 0 | 1 | null
  /** 整局暂停：暂停时前端停止网络访问（省流量），继续时恢复轮询/实时订阅 */
  paused?: boolean
}

export interface CoupleWufuRow {
  member_a: string
  member_b: string
  state: CoupleWufuState
  updated_at: string
}

export async function fetchCoupleWufu(userA: string, userB: string): Promise<CoupleWufuRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_wufu')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) fail(error, '加载摆方棋局')
  return (data as CoupleWufuRow | null) ?? null
}

/** 生成 / 更新共享摆方棋局：双方实时同步，后写覆盖先写（回合校验由调用方负责） */
export async function upsertCoupleWufu(userA: string, userB: string, state: CoupleWufuState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再开始摆方五福棋')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_wufu')
    .upsert(
      { member_a: memberA, member_b: memberB, state, updated_at: new Date().toISOString() },
      { onConflict: 'member_a,member_b' }
    )
  if (error) fail(error, '同步摆方棋局')
}

/** 销毁共享摆方棋局（结束本局）：数据库不再保留该局数据 */
export async function deleteCoupleWufu(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_wufu').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '结束摆方棋局')
}

/* ------------------------------ 情侣摆方对局历史 ------------------------------ */

export interface CoupleWufuHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleWufuState
  winner: 0 | 1
  finished_at: string
}

/** 摆方一局结束（正常分出胜负 / 投降认输）时，把整份棋局快照存档，供回看 */
export async function createCoupleWufuHistory(userA: string, userB: string, state: CoupleWufuState): Promise<void> {
  if (!userA || !userB || userA === userB) return
  if (state.winner === null) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase
    .from('couple_wufu_history')
    .insert({ member_a: memberA, member_b: memberB, state, winner: state.winner })
  if (error && !isMissingTable(error)) fail(error, '保存摆方对局历史')
}

export async function listCoupleWufuHistory(userA: string, userB: string, limit = 20): Promise<CoupleWufuHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_wufu_history')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载摆方对局历史')
  }
  return (data ?? []) as CoupleWufuHistoryRow[]
}

/** 管理员查看全部摆方对局历史（表未建时静默返回空） */
export async function listAllCoupleWufuHistory(limit = 200): Promise<CoupleWufuHistoryRow[]> {
  const { data, error } = await supabase
    .from('couple_wufu_history')
    .select('*')
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部摆方历史')
  return (data ?? []) as CoupleWufuHistoryRow[]
}

/** 管理员批量删除摆方对局历史 */
export async function deleteCoupleWufuHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_wufu_history').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除摆方历史')
}

/* ------------------------------ 情侣五子棋 ------------------------------ */

export interface CoupleGomokuState {
  board: number[]
  turn: 0 | 1
  winner: 0 | 1 | null
  paused?: boolean
  /** 棋局版本号，每次落子 / 暂停都要 +1：用来丢弃乱序到达的旧棋局，避免旧数据覆盖新数据 */
  rev?: number
  log: { at: string; text: string }[]
}

export interface CoupleGomokuRow {
  member_a: string
  member_b: string
  state: CoupleGomokuState
  updated_at: string
}

export interface CoupleGomokuHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleGomokuState
  winner: 0 | 1
  finished_at: string
}

export async function fetchCoupleGomoku(userA: string, userB: string): Promise<CoupleGomokuRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_gomoku').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) fail(error, '加载五子棋棋局')
  return (data as CoupleGomokuRow | null) ?? null
}

export async function upsertCoupleGomoku(userA: string, userB: string, state: CoupleGomokuState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再开始五子棋')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_gomoku').upsert(
    { member_a: memberA, member_b: memberB, state, updated_at: new Date().toISOString() },
    { onConflict: 'member_a,member_b' }
  )
  if (error) fail(error, '同步五子棋棋局')
}

export async function deleteCoupleGomoku(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_gomoku').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '结束五子棋棋局')
}

export async function createCoupleGomokuHistory(userA: string, userB: string, state: CoupleGomokuState): Promise<void> {
  if (!userA || !userB || userA === userB || state.winner === null) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_gomoku_history').insert({ member_a: memberA, member_b: memberB, state, winner: state.winner })
  if (error && !isMissingTable(error)) fail(error, '保存五子棋对局历史')
}

export async function listCoupleGomokuHistory(userA: string, userB: string, limit = 20): Promise<CoupleGomokuHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_gomoku_history').select('*').eq('member_a', memberA).eq('member_b', memberB).order('finished_at', { ascending: false }).limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载五子棋对局历史')
  }
  return (data ?? []) as CoupleGomokuHistoryRow[]
}

export async function listAllCoupleGomokuHistory(limit = 200): Promise<CoupleGomokuHistoryRow[]> {
  const { data, error } = await supabase.from('couple_gomoku_history').select('*').order('finished_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部五子棋历史')
  return (data ?? []) as CoupleGomokuHistoryRow[]
}

export async function deleteCoupleGomokuHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_gomoku_history').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除五子棋历史')
}

export async function notifyGomokuTurn(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], { sender_name: senderName, type: 'gomoku', post_id: null, title: '⚫ 轮到你下五子棋了', body: `${senderName} 落子完毕，快去互动空间 → 五子棋吧～` })
}

export async function notifyGomokuNew(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], { sender_name: senderName, type: 'gomoku', post_id: null, title: '⚫ 五子棋新棋局开好啦', body: `${senderName} 创建了五子棋棋局，快去互动空间看看吧～` })
}

/**
 * 轮次提醒（接力画画 / 拼图接力）：轮到对方时落一条铃铛通知。
 * 与对局类（board/mines/wufu/gomoku/dice）不同：不跳过在线用户 ——
 * 这两个玩法大多在「两人不同时在线」时推进，在线也可能停在饭圈或三餐页，
 * 按在线分流会漏掉提醒，对方就一直卡在「等 TA」。
 * 防刷屏：同类型已有未读通知时只更新标题/正文/时间，不新插一行。
 */
async function bumpTurnNotice(
  recipient: string,
  notice: { type: FeedNoticeType; sender_name: string; title: string; body: string }
): Promise<void> {
  const target = recipient === ADMIN_MEMBER ? ME_KEY : recipient
  if (!target) return
  try {
    // 对方收件箱的 SELECT 被 RLS 挡住，改走 SECURITY DEFINER 的受控查重 RPC
    const { data: existingId, error: lookupError } = await supabase.rpc('app_feed_notice_find', {
      p_recipient: target,
      p_type: notice.type,
      p_post_id: null,
      p_unread_only: true,
    })
    if (lookupError) throw lookupError
    if (existingId) {
      await supabase
        .from('feed_notifications')
        .update({ ...notice, created_at: new Date().toISOString() })
        .eq('id', existingId)
      return
    }
    await insertFeedNotices([target], { ...notice, post_id: null })
  } catch (error) {
    console.warn('写入轮次提醒失败', error)
  }
}

/** 接力画画交棒：提醒对方来画 */
export async function notifyDoodleTurn(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await bumpTurnNotice(recipient, {
    type: 'doodle',
    sender_name: senderName,
    title: '🎨 轮到你画画了',
    body: `${senderName} 交棒了，快去互动空间 → 接力画画接着画三笔～`,
  })
}

/** 拼图接力归位一块：提醒对方放下一块（进度直接写进通知，不用点进去猜） */
export async function notifyPuzzleTurn(
  recipient: string,
  senderName: string,
  placed: number,
  total: number
): Promise<void> {
  if (!recipient) return
  await bumpTurnNotice(recipient, {
    type: 'puzzle',
    sender_name: senderName,
    title: '🧩 轮到你拼图了',
    body: `${senderName} 放上了一块（${placed}/${total}），快去互动空间 → 拼图接力点下一块～`,
  })
}

/** 拼图完成：提醒对方来看成品 */
export async function notifyPuzzleDone(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await bumpTurnNotice(recipient, {
    type: 'puzzle',
    sender_name: senderName,
    title: '🎉 拼图拼完整啦',
    body: `${senderName} 放上了最后一块，快去互动空间看看我们的成品～`,
  })
}

/* ------------------------------ 情侣坦克大战（同种子竞速） ------------------------------ */

export interface TankProgress {
  score: number
  /** 剩余敌人数 */
  left: number
  lives: number
  baseAlive: boolean
  done: boolean
  win: boolean
  at: string
}

export interface CoupleTankState {
  phase: 'waiting' | 'playing' | 'over'
  /** 双方同打的种子地图 */
  seed: number
  /** 版本号：丢弃乱序到达的旧快照 */
  rev: number
  ready: [boolean, boolean]
  winner: 'a' | 'b' | 'draw' | null
  prog: [TankProgress | null, TankProgress | null]
}

export interface CoupleTankRow {
  member_a: string
  member_b: string
  state: CoupleTankState
  updated_at: string
}

export interface CoupleTankHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleTankState
  winner: string
  finished_at: string
}

export async function fetchCoupleTank(userA: string, userB: string): Promise<CoupleTankRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_tank').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) fail(error, '加载坦克大战对局')
  return (data as CoupleTankRow | null) ?? null
}

export async function upsertCoupleTank(userA: string, userB: string, state: CoupleTankState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再开始坦克大战')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_tank').upsert(
    { member_a: memberA, member_b: memberB, state, updated_at: new Date().toISOString() },
    { onConflict: 'member_a,member_b' }
  )
  if (error) fail(error, '同步坦克大战对局')
}

export async function deleteCoupleTank(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_tank').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '结束坦克大战对局')
}

export async function createCoupleTankHistory(userA: string, userB: string, state: CoupleTankState): Promise<void> {
  if (!userA || !userB || userA === userB || !state.winner) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_tank_history').insert({
    member_a: memberA,
    member_b: memberB,
    state,
    winner: state.winner,
  })
  if (error && !isMissingTable(error)) fail(error, '保存坦克大战战绩')
}

export async function listCoupleTankHistory(userA: string, userB: string, limit = 20): Promise<CoupleTankHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_tank_history')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载坦克大战战绩')
  }
  return (data ?? []) as CoupleTankHistoryRow[]
}

/** 坦克大战开局通知：对方离线也能在铃铛看到 */
export async function notifyTankNew(recipient: string, senderName: string, seed: number): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'tank',
    post_id: null,
    title: '💥 坦克大战开战啦',
    body: `${senderName} 开了一局种子 ${seed} 的坦克大战，快去互动空间应战吧～`,
  })
}

/* ------------------------------ 贪食蛇情侣排行榜 ------------------------------ */

export interface CoupleSnakeBestRow {
  member_a: string
  member_b: string
  best_a: number
  best_b: number
  updated_at: string
}

/** 情侣蛇榜：双方各自的历史最高分（同跑 0046 模式，表缺失时静默返回 null） */
export async function fetchCoupleSnakeBest(userA: string, userB: string): Promise<CoupleSnakeBestRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_snake_best')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载情侣蛇榜')
  }
  return (data as CoupleSnakeBestRow | null) ?? null
}

/** 提交自己的贪食蛇最高分：只在超过已有成绩时写入（update 前先读，成绩落后不覆盖对方可见数据） */
export async function submitCoupleSnakeBest(userA: string, userB: string, memberId: string, score: number): Promise<void> {
  if (!userA || !userB || userA === userB || !memberId || !Number.isFinite(score)) return
  const [memberA, memberB] = couplePair(userA, userB)
  const isA = memberId === memberA
  const current = await fetchCoupleSnakeBest(userA, userB)
  const prev = current ? (isA ? current.best_a : current.best_b) : 0
  if (score <= prev) return
  const { error } = await supabase
    .from('couple_snake_best')
    .upsert(
      {
        member_a: memberA,
        member_b: memberB,
        ...(isA ? { best_a: score, best_b: current?.best_b ?? 0 } : { best_b: score, best_a: current?.best_a ?? 0 }),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'member_a,member_b' }
    )
  if (error && !isMissingTable(error)) fail(error, '提交情侣蛇榜成绩')
}

/* ------------------------------ 情侣骰子比大小 ------------------------------ */

export type DiceBetChoice = 'small' | 'big' | null

export interface CoupleDiceState {
  banker: 0 | 1
  dices: [number, number, number] | null
  bets: [DiceBetChoice, DiceBetChoice]
  chips: [number, number]
  round: number
  rolling: boolean
  lastResult: {
    dices: [number, number, number]
    sum: number
    isTriple: boolean
    outcome: 'small' | 'big' | 'triple'
    winnerDesc: string
  } | null
  log: Array<{ at: string; text: string }>
}

export interface CoupleDiceRow {
  member_a: string
  member_b: string
  state: CoupleDiceState
  updated_at: string
}

export interface CoupleDiceHistoryRow {
  id: string
  member_a: string
  member_b: string
  state: CoupleDiceState
  finished_at: string
}

export async function fetchCoupleDice(userA: string, userB: string): Promise<CoupleDiceRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_dice_games').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载骰子比大小对局')
  }
  return (data as CoupleDiceRow | null) ?? null
}

export async function upsertCoupleDice(userA: string, userB: string, state: CoupleDiceState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再玩骰子')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_dice_games').upsert({
    member_a: memberA,
    member_b: memberB,
    state,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '同步骰子对局')
}

export async function deleteCoupleDice(userA: string, userB: string): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_dice_games').delete().eq('member_a', memberA).eq('member_b', memberB)
  if (error) fail(error, '重置骰子对局')
}

export async function createCoupleDiceHistory(userA: string, userB: string, state: CoupleDiceState): Promise<void> {
  if (!userA || !userB || userA === userB) return
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_dice_history').insert({
    member_a: memberA,
    member_b: memberB,
    state,
  })
  if (error && !isMissingTable(error)) fail(error, '保存骰子对局历史')
}

export async function listCoupleDiceHistory(userA: string, userB: string, limit = 20): Promise<CoupleDiceHistoryRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_dice_history').select('*').eq('member_a', memberA).eq('member_b', memberB).order('finished_at', { ascending: false }).limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载骰子对局历史')
  }
  return (data ?? []) as CoupleDiceHistoryRow[]
}

export async function listAllCoupleDiceHistory(limit = 200): Promise<CoupleDiceHistoryRow[]> {
  const { data, error } = await supabase.from('couple_dice_history').select('*').order('finished_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部骰子对局历史')
  return (data ?? []) as CoupleDiceHistoryRow[]
}

export async function deleteCoupleDiceHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_dice_history').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除骰子历史')
}

export async function notifyDiceRoll(recipient: string, senderName: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'dice',
    post_id: null,
    title: '🎲 骰子比大小开骰啦',
    body: `${senderName} 开骰揭晓了结果，快去互动空间看看筹码输赢吧～`,
  })
}

/* ------------------------------ 情侣重要日倒计时 ------------------------------ */

export interface CoupleCountdownItem {
  id: string
  title: string
  /** 目标日期 YYYY-MM-DD */
  date: string
  emoji?: string
  created_by?: string
}

export interface CoupleCountdownState {
  items: CoupleCountdownItem[]
}

export interface CoupleCountdownRow {
  member_a: string
  member_b: string
  state: CoupleCountdownState
  updated_at: string
}

export async function fetchCoupleCountdown(userA: string, userB: string): Promise<CoupleCountdownRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_countdown').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载重要日倒计时')
  }
  return (data as CoupleCountdownRow | null) ?? null
}

export async function upsertCoupleCountdown(userA: string, userB: string, state: CoupleCountdownState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再使用倒计时')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_countdown').upsert({
    member_a: memberA,
    member_b: memberB,
    state,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '同步重要日倒计时')
}

/**
 * 重要日当天的铃铛提醒：给情侣双方各写一条消息。
 * post_id 用「条目 id + 日期」做去重键（insertFeedNotices 的 dedupeByPostId），
 * 谁先进页面触发检查都只提醒一次，同一天不会重复弹。
 */
export async function notifyCountdownToday(
  userA: string,
  userB: string,
  item: { id: string; title: string; date: string }
): Promise<void> {
  if (!userA || !userB || userA === userB) return
  if (!item.id || !item.date) return
  await insertFeedNotices(
    [userA, userB],
    {
      sender_name: '⏳ 重要日提醒',
      type: 'countdown',
      post_id: `countdown-${item.id}-${item.date}`,
      title: `⏳ 今天是「${item.title}」`,
      body: '这个重要的日子到了，记得一起好好过～',
    },
    true
  )
}

/* ------------------------------ 情侣刮刮乐 ------------------------------ */

export interface CoupleScratchCard {
  id: string
  prize: string
  created_by: string
  created_at: string
  revealed_at: string | null
  revealed_by: string | null
  /** 票面主题 id（老数据没有，回落到第一套主题） */
  theme?: string
  /** 彩票编号（老数据没有，用卡 id 派生一个稳定编号） */
  ticket_no?: string
  /** 奖项档位：big 大奖 / small 小奖 / none 谢谢参与（老数据按文案推断） */
  tier?: 'big' | 'small' | 'none'
  /** 多格玩法的目标号码 / 目标分数 / 目标和；老卡没有，走单格涂层模式 */
  lucky?: number
  /** 玩法类型：老卡没有，按数字碰碰渲染 */
  play?: 'match-number' | 'symbol-one' | 'symbol-three' | 'compare' | 'sum'
  /** 票面规则文案；老卡没有，按数字碰碰的固定文案兜底 */
  rule?: string
  /** 图符玩法印在票面上的目标图符 */
  targetSymbol?: string
  /** 多格玩法：每个涂层格下的内容；出票时就定死 */
  cells?: { n: number; prize: string; win: boolean; symbol?: string }[]
}

/**
 * 刮刮乐状态：每人一张独立的卡（cards 的 key 为抽卡人 member id），
 * 自己只能刮自己的卡，刮开结果双方都可见；log 只记「谁刮的 + 结果」。
 */
export interface CoupleScratchState {
  cards: Record<string, CoupleScratchCard>
  log: Array<{ at: string; text: string }>
}

export interface CoupleScratchRow {
  member_a: string
  member_b: string
  state: CoupleScratchState
  updated_at: string
}

export async function fetchCoupleScratch(userA: string, userB: string): Promise<CoupleScratchRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_scratch').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载刮刮乐')
  }
  return (data as CoupleScratchRow | null) ?? null
}

export async function upsertCoupleScratch(userA: string, userB: string, state: CoupleScratchState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再玩刮刮乐')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_scratch').upsert({
    member_a: memberA,
    member_b: memberB,
    state,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '同步刮刮乐')
}

/** 对方刮开了一张刮刮乐：落一条铃铛提醒，点击直达刮刮乐模块 */
export async function notifyScratchRevealed(recipient: string, senderName: string, prize: string): Promise<void> {
  if (!recipient) return
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'scratch',
    post_id: null,
    title: '刮刮乐被刮开啦',
    body: `${senderName} 刮开了卡片，刮中了「${prize}」，快去看看～`,
  })
}

/* ------------------------------ 离线小游戏成绩榜 ------------------------------ */

/** 离线小游戏：星尘 2048 / 动物世界消消乐 / 合成大西瓜 */
export type CoupleGameKey = 'star2048' | 'animalmatch' | 'bigwatermelon'

export interface CoupleGameScoreRow {
  id: string
  member_a: string
  member_b: string
  game: CoupleGameKey
  player_id: string
  score: number
  /** 这一局的关键信息，如「6×6 · 128 步」「第 2 关 · 通关」 */
  detail: string
  created_at: string
}

/** 小游戏每日进度行（couple_game_progress）：防沉迷局数 / 关卡解锁 / 大西瓜盘面 */
export interface CoupleGameProgressRow {
  id: string
  member_a: string
  member_b: string
  game: string
  progress_day: string
  owner_id: string
  progress: Record<string, unknown>
  updated_at: string
}

/** 2048 detail 开头的难度（如「6×6 · 128 步」→「6×6」），解析不出返回 null */
export const game2048SizeOf = (detail: string): string | null => {
  const m = /^(\d+)×(\d+)/.exec(detail ?? '')
  return m ? `${m[1]}×${m[2]}` : null
}

/**
 * 取一对情侣某个游戏的前 N 名：按分数降序，同分先打出的人排前面。
 * 传 sinceIso 时只取该时间（如今天 0 点）之后的记录。
 * 表还没建时返回空数组 —— 排行榜缺数据不该把游戏本身搞崩。
 */
export async function listCoupleGameScores(
  userA: string,
  userB: string,
  game: CoupleGameKey,
  limit = 10,
  sinceIso?: string
): Promise<CoupleGameScoreRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  let query = supabase
    .from('couple_game_scores')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('game', game)
  if (sinceIso) query = query.gte('created_at', sinceIso)
  const { data, error } = await query
    .order('score', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载游戏排行榜')
  }
  return (data ?? []) as CoupleGameScoreRow[]
}

/**
 * 每局结束上传成绩：
 * - 2048：当天的每一局都要能进「今日前 10」，直接插入，随后把同难度当天超出 10 条的旧记录清掉
 *   （按难度分组保留，4×4 / 6×6 互不影响）；
 * - 其它游戏：每人每天只保留一条最高分（同天有更高分就不再写入）。
 */
export async function addCoupleGameScore(input: {
  userA: string
  userB: string
  game: CoupleGameKey
  playerId: string
  score: number
  detail: string
}): Promise<void> {
  const { userA, userB, game, playerId, score, detail } = input
  if (!userA || !userB || userA === userB) return
  if (!Number.isFinite(score) || score <= 0) return
  const [memberA, memberB] = couplePair(userA, userB)
  const rounded = Math.round(score)
  const is2048 = game === 'star2048'
  const sizeKey = is2048 ? game2048SizeOf(detail) : null

  // 「今天」按用户本地时区算：本地零点转 UTC ISO 做范围查询，东八区不会差一天
  const now = new Date()
  const dayStartIso = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()

  if (is2048) {
    const { error } = await supabase.from('couple_game_scores').insert({
      member_a: memberA,
      member_b: memberB,
      game,
      player_id: playerId,
      score: rounded,
      detail: detail.slice(0, 60),
    })
    if (error) {
      if (isMissingTable(error)) return
      fail(error, '上传游戏成绩')
    }
    // 同难度当天只留前 10：第 11 名开外的旧成绩清掉，表不会无限膨胀
    if (sizeKey) {
      let cleanQuery = supabase
        .from('couple_game_scores')
        .select('id, score')
        .eq('member_a', memberA)
        .eq('member_b', memberB)
        .eq('game', game)
        .eq('player_id', playerId)
        .gte('created_at', dayStartIso)
      cleanQuery = cleanQuery.like('detail', `${sizeKey} %`)
      const { data: mineToday, error: cleanError } = await cleanQuery
        .order('score', { ascending: false })
        .order('created_at', { ascending: true })
      if (!cleanError && mineToday && mineToday.length > 10) {
        const { error: delError } = await supabase
          .from('couple_game_scores')
          .delete()
          .in('id', mineToday.slice(10).map((r) => r.id))
        if (delError && !isMissingTable(delError)) fail(delError, '清理今日旧成绩')
      }
    }
    return
  }

  // 其它游戏：查今天该玩家的记录，已有不低于本局的就不写入
  const { data: todayRows, error: queryError } = await supabase
    .from('couple_game_scores')
    .select('id, score, detail')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('game', game)
    .eq('player_id', playerId)
    .gte('created_at', dayStartIso)
    .order('score', { ascending: false })
    .limit(50)
  if (queryError && !isMissingTable(queryError)) fail(queryError, '查询今日游戏成绩')
  const todayBest = todayRows?.[0]?.score ?? 0
  // 今天已经有不低于本局的成绩：不上传，榜单保持每人每天一条
  if (todayBest >= rounded) return

  // 本局更高：把今天该玩家的旧记录清空，再插入这一条最高分
  if (todayRows?.length) {
    const { error: delError } = await supabase
      .from('couple_game_scores')
      .delete()
      .in('id', todayRows.map((r) => r.id))
    if (delError && !isMissingTable(delError)) fail(delError, '清理今日旧成绩')
  }

  const { error } = await supabase.from('couple_game_scores').insert({
    member_a: memberA,
    member_b: memberB,
    game,
    player_id: playerId,
    score: rounded,
    detail: detail.slice(0, 60),
  })
  if (error) {
    if (isMissingTable(error)) return
    fail(error, '上传游戏成绩')
  }
}

/**
 * 2048 排行榜专用数据：每难度「共同历史最高分」一条 + 今天全部成绩（按分数降序，客户端取前 10）。
 * 历史纪录按 detail 前缀（如「4×4 ·」）逐难度查最高，不受其它难度海量记录挤占；表没建时返回空。
 */
export async function listCoupleGame2048Board(
  userA: string,
  userB: string
): Promise<{ records: CoupleGameScoreRow[]; today: CoupleGameScoreRow[] }> {
  if (!userA || !userB || userA === userB) return { records: [], today: [] }
  const [memberA, memberB] = couplePair(userA, userB)
  const base = () =>
    supabase
      .from('couple_game_scores')
      .select('*')
      .eq('member_a', memberA)
      .eq('member_b', memberB)
      .eq('game', 'star2048')
  // 自定义网格覆盖 3~8。原来按尺寸逐个查最高（7 次往返），现在一次拉取按分数降序的
  // 历史记录，在内存里按尺寸前缀取每组第一条（即最高分），往返从 7 次降到 2 次。
  const SIZES = ['3×3', '4×4', '5×5', '6×6', '7×7', '8×8']
  const sizeSet = new Set(SIZES)
  const detailSizeOf = (detail: string) => detail.split(' ')[0]
  const now = new Date()
  const dayStartIso = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()

  const [{ data: historyData, error: historyError }, todayRes] = await Promise.all([
    base().order('score', { ascending: false }).limit(500),
    base().gte('created_at', dayStartIso).order('score', { ascending: false }).limit(200),
  ])
  if (historyError && !isMissingTable(historyError)) fail(historyError, '加载 2048 纪录')

  // 已按分数降序：每组第一次出现的就是该尺寸最高分
  const seen = new Set<string>()
  const records: CoupleGameScoreRow[] = []
  for (const row of (historyData ?? []) as CoupleGameScoreRow[]) {
    const size = detailSizeOf(row.detail ?? '')
    if (!sizeSet.has(size) || seen.has(size)) continue
    seen.add(size)
    records.push(row)
    if (seen.size === SIZES.length) break
  }

  const { data: todayData, error: todayError } = todayRes as {
    data: CoupleGameScoreRow[] | null
    error: { code?: string; message?: string } | null
  }
  if (todayError && !isMissingTable(todayError)) fail(todayError, '加载 2048 今日成绩')
  return { records, today: todayData ?? [] }
}

/* --------------------------- 小游戏每日进度 --------------------------- */

/**
 * 小游戏进度（每用户每天一行）：2048 的防沉迷局数、消消乐的关卡解锁、大西瓜的盘面都存这里。
 * 存远端是为了退出登录 / 清缓存 / 换设备后进度不丢；localStorage 只做离线缓存。
 */
export async function getCoupleGameProgress(
  userId: string,
  friendId: string,
  game: string,
  day: string
): Promise<Record<string, unknown> | null> {
  if (!userId || !friendId || userId === friendId) return null
  const [memberA, memberB] = couplePair(userId, friendId)
  const { data, error } = await supabase
    .from('couple_game_progress')
    .select('progress')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('game', game)
    .eq('progress_day', day)
    .eq('owner_id', userId)
    // 不用 maybeSingle：历史上竞态插入可能留下重复行，多行会让 maybeSingle 直接报错，
    // 进度就永远恢复不了（2048 防沉迷局数「晚上变 0」的帮凶之一）；取最新一条
    .order('updated_at', { ascending: false })
    .limit(1)
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载游戏进度')
  }
  return ((data?.[0] as { progress: Record<string, unknown> } | undefined)?.progress ?? null)
}

/** 保存小游戏进度：按「情侣对 + 游戏 + 日期 + 用户」幂等覆盖，重复写也无副作用 */
export async function saveCoupleGameProgress(input: {
  userId: string
  friendId: string
  game: string
  day: string
  progress: Record<string, unknown>
}): Promise<void> {
  const { userId, friendId, game, day, progress } = input
  if (!userId || !friendId || userId === friendId) return
  const [memberA, memberB] = couplePair(userId, friendId)
  const key = { member_a: memberA, member_b: memberB, game, progress_day: day, owner_id: userId }
  const payload = { ...key, progress, updated_at: new Date().toISOString() }
  // 之前用 upsert + onConflict(五列)，要求表上真有这五列的唯一约束——约束不存在时
  // 整条写入直接报错（2048 防沉迷局数就从来没存上过）；改成先查后写，两种表结构都可靠
  const { data: existing, error: selError } = await supabase
    .from('couple_game_progress')
    .select('id')
    .match(key)
    .order('updated_at', { ascending: false })
    .limit(1)
  if (selError) {
    if (isMissingTable(selError)) return
    fail(selError, '查询游戏进度')
  }
  const rowId = (existing?.[0] as { id: string } | undefined)?.id
  if (rowId) {
    const { error } = await supabase.from('couple_game_progress').update(payload).eq('id', rowId)
    if (error) fail(error, '保存游戏进度')
    return
  }
  const { error } = await supabase.from('couple_game_progress').insert(payload)
  if (!error) return
  // 两个端同时首写、且表上恰好有唯一约束时会撞唯一冲突：改成按 key 更新兜底
  if ((error as { code?: string }).code !== '23505') {
    if (isMissingTable(error)) return
    fail(error, '保存游戏进度')
    return
  }
  const { data: again, error: selError2 } = await supabase
    .from('couple_game_progress')
    .select('id')
    .match(key)
    .limit(1)
  if (selError2) fail(selError2, '查询游戏进度')
  const id2 = (again?.[0] as { id: string } | undefined)?.id
  if (!id2) return
  const { error: updError } = await supabase.from('couple_game_progress').update(payload).eq('id', id2)
  if (updError) fail(updError, '保存游戏进度')
}

/* --------------------------- 防沉迷加时申请 --------------------------- */

/**
 * 小游戏防沉迷：每日局数用完后，完成一个大冒险任务、由伴侣确认，才能多玩一局。
 * 一条申请 = 一次「完成任务 → 对方确认」的流程；confirmed 的行数就是加时局数。
 */
export interface CoupleGamePassRow {
  id: string
  member_a: string
  member_b: string
  game: string
  requester_id: string
  task: string
  status: 'pending' | 'confirmed'
  confirmed_by: string | null
  /** 本地日期 YYYY-MM-DD：加时只对当天有效，每天重新开始 */
  play_day: string
  created_at: string
  confirmed_at: string | null
}

/** 拉某对情侣、某个游戏、某一天的申请记录（双方看同一份数据，各自按 requester_id 过滤） */
export async function listCoupleGamePasses(userA: string, userB: string, game: string, day: string): Promise<CoupleGamePassRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_game_passes')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .eq('game', game)
    .eq('play_day', day)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载防沉迷加时申请')
  }
  return (data ?? []) as CoupleGamePassRow[]
}

/** 提交加时申请：任务内容一并存库，对方看到的就是这段文字 */
export async function createCoupleGamePass(userA: string, userB: string, game: string, requesterId: string, task: string): Promise<CoupleGamePassRow> {
  if (!userA || !userB || userA === userB) throw new Error('暂未检测到专属好友对象')
  const clean = task.trim().slice(0, 300)
  if (!clean) throw new Error('任务内容不能为空')
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_game_passes')
    .insert({ member_a: memberA, member_b: memberB, game, requester_id: requesterId, task: clean })
    .select()
    .single()
  if (error || !data) fail(error, '提交加时申请')
  const row = data as CoupleGamePassRow
  // 给伴侣落一条铃铛提醒：TA 不一定正好停在 2048 页面，页面内 realtime 看不到就得靠铃铛；
  // post_id 用申请 id 去重，重复触发也只提醒一次
  const gameName = game === 'star2048' ? '星尘 2048' : '小游戏'
  const partner = requesterId === userA ? userB : userA
  void insertFeedNotices(
    [partner],
    {
      sender_name: '⏳ 防沉迷加时',
      type: 'game-pass',
      post_id: row.id,
      title: `🎮 TA 想多玩一局${gameName}`,
      body: `任务已完成，等你确认：${clean.slice(0, 60)}`,
    },
    true
  )
  return row
}

/** 伴侣确认：确认后 requester 当天可多玩一局 */
export async function confirmCoupleGamePass(id: string, confirmedBy: string): Promise<void> {
  const { error } = await supabase
    .from('couple_game_passes')
    .update({ status: 'confirmed', confirmed_by: confirmedBy || null, confirmed_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
  if (error) fail(error, '确认加时申请')
}

/** 伴侣拒绝 / 申请方撤回：直接删掉这条申请 */
export async function deleteCoupleGamePass(id: string): Promise<void> {
  const { error } = await supabase.from('couple_game_passes').delete().eq('id', id)
  if (error) fail(error, '删除加时申请')
}

/* ------------------------------ 情侣西瓜分 ------------------------------ */

export interface CoupleWatermelonScoreRow {
  member_a: string
  member_b: string
  score_a: number
  score_b: number
  updated_at: string
}

export interface CoupleWatermelonLogRow {
  id: string
  member_a: string
  member_b: string
  target_member: string
  delta: number
  reason: string
  sender_id: string
  sender_name: string
  created_at: string
}

export async function fetchCoupleWatermelon(userA: string, userB: string): Promise<CoupleWatermelonScoreRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_watermelon_scores').select('*').eq('member_a', memberA).eq('member_b', memberB).maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载西瓜分')
  }
  return (data as CoupleWatermelonScoreRow | null) ?? null
}

export async function upsertCoupleWatermelon(userA: string, userB: string, patch: { scoreA?: number; scoreB?: number }): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再调整西瓜分')
  const [memberA, memberB] = couplePair(userA, userB)
  const current = await fetchCoupleWatermelon(memberA, memberB)
  const next = {
    member_a: memberA,
    member_b: memberB,
    score_a: patch.scoreA ?? current?.score_a ?? 0,
    score_b: patch.scoreB ?? current?.score_b ?? 0,
    updated_at: new Date().toISOString(),
  }
  const { error } = await supabase.from('couple_watermelon_scores').upsert(next, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '同步西瓜分')
}

export async function createCoupleWatermelonLog(input: {
  userA: string
  userB: string
  targetMember: string
  delta: number
  reason: string
  senderId: string
  senderName: string
  balanceAfter?: number
}): Promise<CoupleWatermelonLogRow> {
  if (!input.userA || !input.userB || input.userA === input.userB) throw new Error('请先添加好友再调整西瓜分')
  const [memberA, memberB] = couplePair(input.userA, input.userB)
  if (input.targetMember !== memberA && input.targetMember !== memberB) throw new Error('西瓜分只能给当前好友对象调整')
  const delta = Math.max(-100, Math.min(100, Math.trunc(input.delta)))
  if (delta === 0) throw new Error('请选择加分或减分数值')
  const reason = input.reason.trim().slice(0, 80) || (delta > 0 ? '加分' : '减分')
  const { data, error } = await supabase.from('couple_watermelon_logs').insert({
    member_a: memberA,
    member_b: memberB,
    target_member: input.targetMember,
    delta,
    reason,
    sender_id: input.senderId,
    sender_name: input.senderName || '好友',
  }).select('*').single()
  if (error) fail(error, '记录西瓜分')
  return data as CoupleWatermelonLogRow
}

export async function listCoupleWatermelonLogs(userA: string, userB: string, limit = 500): Promise<CoupleWatermelonLogRow[]> {
  if (!userA || !userB || userA === userB) return []
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase.from('couple_watermelon_logs').select('*').eq('member_a', memberA).eq('member_b', memberB).order('created_at', { ascending: false }).limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载西瓜分明细')
  }
  return (data ?? []) as CoupleWatermelonLogRow[]
}

export async function listAllCoupleWatermelonScores(limit = 200): Promise<CoupleWatermelonScoreRow[]> {
  const { data, error } = await supabase.from('couple_watermelon_scores').select('*').order('updated_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部西瓜分')
  return (data ?? []) as CoupleWatermelonScoreRow[]
}

export async function listAllCoupleWatermelonLogs(limit = 200): Promise<CoupleWatermelonLogRow[]> {
  const { data, error } = await supabase.from('couple_watermelon_logs').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部西瓜分明细')
  return (data ?? []) as CoupleWatermelonLogRow[]
}

export async function listAllCoupleTruthPromptBank(limit = 500): Promise<CoupleTruthPromptRow[]> {
  const { data, error } = await supabase.from('couple_truth_prompts').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部自定义真心话题库')
  return (data ?? []) as CoupleTruthPromptRow[]
}

export async function listAllCoupleCountdown(limit = 200): Promise<CoupleCountdownRow[]> {
  const { data, error } = await supabase.from('couple_countdown').select('*').order('updated_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部重要日倒计时')
  return (data ?? []) as CoupleCountdownRow[]
}

export async function listAllCoupleScratch(limit = 200): Promise<CoupleScratchRow[]> {
  const { data, error } = await supabase.from('couple_scratch').select('*').order('updated_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部刮刮乐')
  return (data ?? []) as CoupleScratchRow[]
}

/** 管理员：全部情侣的游戏成绩（2048 / 消消乐 / 合成大西瓜），按时间倒序 */
export async function listAllCoupleGameScores(limit = 500): Promise<CoupleGameScoreRow[]> {
  const { data, error } = await supabase.from('couple_game_scores').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部游戏成绩')
  return (data ?? []) as CoupleGameScoreRow[]
}

export async function deleteCoupleGameScores(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_game_scores').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除游戏成绩')
}

/** 管理员：全部情侣的小游戏每日进度（防沉迷局数 / 关卡解锁 / 大西瓜盘面），按更新时间倒序 */
export async function listAllCoupleGameProgress(limit = 300): Promise<CoupleGameProgressRow[]> {
  const { data, error } = await supabase
    .from('couple_game_progress')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部游戏进度')
  return (data ?? []) as CoupleGameProgressRow[]
}

export async function deleteCoupleTruthPrompts(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_truth_prompts').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除自定义真心话题目')
}

export async function listAllCoupleDarePromptBank(limit = 500): Promise<CoupleDarePromptRow[]> {
  const { data, error } = await supabase.from('couple_dare_prompts').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部自定义大冒险题库')
  return (data ?? []) as CoupleDarePromptRow[]
}

export async function deleteCoupleDarePrompts(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_dare_prompts').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除自定义大冒险题目')
}

export async function deleteCoupleWatermelonLogs(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_watermelon_logs').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除西瓜分明细')
}

/**
 * 对方给我加减西瓜分后落一条铃铛提醒。
 * 这里一定要写库、不能按在线分流：西瓜分没有「在线时前端弹窗」的替代路径，
 * 在线的一方拿不到铃铛记录就等于完全收不到提醒。
 */
export async function notifyWatermelonScore(recipient: string, senderName: string, delta: number, reason: string): Promise<void> {
  if (!recipient) return
  const sign = delta > 0 ? `+${delta}` : String(delta)
  await insertFeedNotices([recipient], {
    sender_name: senderName,
    type: 'watermelon',
    post_id: null,
    title: `🍉 你的西瓜分 ${sign}`,
    body: `${senderName} 给你${delta > 0 ? '加' : '减'}了 ${Math.abs(delta)} 分：${reason}`,
  })
}

/* ------------------------------ 备婚流程 ------------------------------ */

/**
 * 备婚流程的进度状态（每对情侣共享一份）。
 * 默认步骤来自 src/lib/weddingSteps.ts，但两个人可以增删改，改完的完整流程存在 steps 里。
 * 新增 / 缺失字段在读取时都要兜底，老数据才能无缝升级。
 */
export interface CoupleWeddingState {
  /** 已完成的步骤 id */
  done: string[]
  /** 勾好的待办项：key 见 weddingItemKey(stepId, kind, itemId) */
  checked: Record<string, boolean>
  /** 每条待办的备注：key 同上 */
  notes: Record<string, string>
  /** 自定义后的完整步骤；null / 缺失表示还在用内置模板 */
  steps: WeddingStep[] | null
  /** 编辑锁：key 为待办 key 或 `step:<步骤id>`，同一处同一时间只允许一个人改 */
  locks: Record<string, { who: string; at: string }>
  /** 每次写入递增：用来识别本地快照是否已经过期，避免旧状态回灌 */
  rev: number
  /** C1 备婚沟通台账；老数据没有该字段，读取时按空数组处理 */
  topics?: WeddingTopic[]
  /** F3 时光胶囊（写给未来的信）；同上 */
  capsules?: TimeCapsule[]
}

export interface CoupleWeddingRow {
  member_a: string
  member_b: string
  state: CoupleWeddingState
  updated_at: string
}

export async function fetchCoupleWedding(userA: string, userB: string): Promise<CoupleWeddingRow | null> {
  if (!userA || !userB || userA === userB) return null
  const [memberA, memberB] = couplePair(userA, userB)
  const { data, error } = await supabase
    .from('couple_wedding')
    .select('*')
    .eq('member_a', memberA)
    .eq('member_b', memberB)
    .maybeSingle()
  if (error) {
    if (isMissingTable(error)) return null
    fail(error, '加载备婚流程')
  }
  return (data as CoupleWeddingRow | null) ?? null
}

export async function upsertCoupleWedding(userA: string, userB: string, state: CoupleWeddingState): Promise<void> {
  if (!userA || !userB || userA === userB) throw new Error('请先添加好友再使用备婚流程')
  const [memberA, memberB] = couplePair(userA, userB)
  const { error } = await supabase.from('couple_wedding').upsert({
    member_a: memberA,
    member_b: memberB,
    state,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'member_a,member_b' })
  if (error) fail(error, '同步备婚流程')
}

export async function listAllCoupleWedding(limit = 200): Promise<CoupleWeddingRow[]> {
  const { data, error } = await supabase.from('couple_wedding').select('*').order('updated_at', { ascending: false }).limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部备婚流程')
  return (data ?? []) as CoupleWeddingRow[]
}

/* ------------------------------ 共同回忆：相册(C3) / 年度回顾(F4) ------------------------------ */

export interface AlbumViewer {
  isAdmin: boolean
  memberId: string | null
  /** 好友的成员 id 列表：不是好友发的照片一律不进两人相册 */
  friendIds?: string[]
}

/**
 * C3 共同相册：只取带照片的动态。
 * 可见性规则与 listPosts 保持一致（管理员看全部；本人看自己 + 好友），
 * 只是不做点赞 / 评论的联表，相册不需要这些。
 */
export async function listAlbumPosts(viewer: AlbumViewer, limit = 300): Promise<Post[]> {
  const friendIds = (viewer.friendIds ?? []).filter((id) => id && id !== '__admin__')
  let query = supabase
    .from('posts')
    .select('*')
    .neq('photo_url', '')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (!viewer.isAdmin) {
    // 共同相册只收「我们俩」的照片：member_id 必须落在当前绑定的情侣对内。
    // 旧版用 author.eq.me 兜底会把管理员发的全站动态塞进每一对情侣的相册，
    // 多对情侣共用时属于越界读取，这里改为严格按成员归属过滤。
    // '__admin__' 代表管理员本人，他的照片没有 member_id，按「无归属」一并算进来。
    const ids = [...new Set([viewer.memberId ?? ADMIN_MEMBER, ...friendIds])]
    if (!ids.length) return []
    query = scopeMemberIds(query, ids)
  }
  const { data, error } = await query
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载共同相册')
  }
  return ((data ?? []) as Post[]).filter((p) => Boolean(p.photo_url))
}

/** 只取「条数」的辅助：表还没建时按 0 处理，其它错误照常抛给上层 */
async function reviewCount(
  query: PromiseLike<{ count: number | null; error: unknown }>
): Promise<number> {
  const { count, error } = await query
  if (error) {
    if (isMissingTable(error)) return 0
    fail(error as { message?: string }, '统计年度回顾')
  }
  return count ?? 0
}

/**
 * F4 年度回顾：把这一年散在各张表里的痕迹聚成一份账单。
 * 备婚进度 / 台账 / 胶囊存在 couple_wedding 的 jsonb 里，由调用方直接传入，
 * 避免为了统计再读一次同一行。
 */
export async function loadYearReview(
  userA: string,
  userB: string,
  year: number,
  extra: { weddingDone: number; weddingTotal: number; capsules: number; topics: WeddingTopic[] }
): Promise<YearReview> {
  const result: YearReview = {
    year,
    meals: 0, mealDays: 0, longestStreak: 0,
    messages: 0, quizzes: 0, truths: 0, wishes: 0, photos: 0,
    weddingDone: extra.weddingDone,
    weddingTotal: extra.weddingTotal,
    capsules: extra.capsules,
    topicsSettled: extra.topics.filter((t) => t.settled).length,
    topicsTotal: extra.topics.length,
  }
  if (!userA || !userB || userA === userB) return result
  const [memberA, memberB] = couplePair(userA, userB)
  const start = `${year}-01-01`
  const end = `${year + 1}-01-01`

  const [messages, quizzes, truths, wishes, photos, mealRows] = await Promise.all([
    reviewCount(
      supabase.from('couple_messages').select('id', { count: 'exact', head: true })
        .or(`and(sender_id.eq.${userA},receiver_id.eq.${userB}),and(sender_id.eq.${userB},receiver_id.eq.${userA})`)
        .gte('created_at', start).lt('created_at', end)
    ),
    reviewCount(
      supabase.from('couple_quiz_history').select('id', { count: 'exact', head: true })
        .eq('member_a', memberA).eq('member_b', memberB).eq('status', 'revealed')
        .gte('created_at', start).lt('created_at', end)
    ),
    reviewCount(
      supabase.from('couple_truth_dare').select('id', { count: 'exact', head: true })
        .eq('member_a', memberA).eq('member_b', memberB)
        .gte('created_at', start).lt('created_at', end)
    ),
    reviewCount(
      supabase.from('couple_wishes').select('id', { count: 'exact', head: true })
        .eq('member_a', memberA).eq('member_b', memberB)
        .gte('created_at', start).lt('created_at', end)
    ),
    // posts / meals 没有情侣对字段，唯一归属依据是 member_id：
    // 必须限定在当前绑定的两个人，否则多对情侣会把别人的照片与打卡算进自己的回顾。
    // 管理员那一半没有成员记录（member_id 为空），由 scopeMemberIds 统一折算。
    reviewCount(
      scopeMemberIds(
        supabase.from('posts').select('id', { count: 'exact', head: true })
          .neq('photo_url', '')
          .gte('created_at', start).lt('created_at', end),
        [userA, userB]
      )
    ),
    // 一年两人最多 4 餐 × 2 × 366 = 2928 行，留足余量避免截断
    scopeMemberIds(
      supabase.from('meals').select('day').gte('day', start).lt('day', end),
      [userA, userB]
    ).limit(5000),
  ])

  result.messages = messages
  result.quizzes = quizzes
  result.truths = truths
  result.wishes = wishes
  result.photos = photos
  if (mealRows.error && !isMissingTable(mealRows.error)) fail(mealRows.error, '统计三餐打卡')
  const days = ((mealRows.data ?? []) as { day: string }[]).map((r) => r.day.slice(0, 10))
  result.meals = days.length
  result.mealDays = new Set(days).size
  result.longestStreak = longestStreak(days)
  return result
}

/* ------------------------------ 订单 ------------------------------ */

export async function createOrder(input: {
  items: { dish_id: string | null; dish_name: string; emoji: string; qty: number }[]
  meal_slot: MealSlot
  hope_time: string
  note: string
  member_id: string | null
}): Promise<string> {
  const { data, error } = await supabase
    .from('orders')
    .insert({
      meal_slot: input.meal_slot,
      hope_time: input.hope_time,
      note: input.note,
      status: 'pending',
      member_id: input.member_id,
    })
    .select('id')
    .single()
  if (error || !data) fail(error, '提交订单')

  const orderId = data.id as string
  if (input.items.length) {
    const { error: e2 } = await supabase
      .from('order_items')
      .insert(input.items.map((it) => ({ ...it, order_id: orderId })))
    if (e2) fail(e2, '写入订单明细')
  }
  // A 下单 → 推送给 B（对方负责接单/制作/完成）；通知失败不影响下单本身
  if (input.member_id) {
    try {
      const partner = await resolvePartnerOf(input.member_id)
      if (partner) {
        const summary = input.items.map((i) => `${i.dish_name}×${i.qty}`).join('、') || input.note || '一份心意'
        await notifyCoupleOrder({
          orderId,
          actorMemberId: input.member_id,
          recipientMemberId: partner,
          action: 'created',
          summary: clip(summary, 40),
        })
      }
    } catch (error) {
      console.warn('写入新订单通知失败', error)
    }
  }
  return orderId
}

export async function listOrders(limit = 60, memberId?: string | null): Promise<OrderWithItems[]> {
  let query = supabase.from('orders').select('*')
  if (memberId) query = query.eq('member_id', memberId)
  const { data: orders, error } = await query.order('created_at', { ascending: false }).limit(limit)
  if (error) fail(error, '加载订单')

  const list = (orders ?? []) as OrderWithItems[]
  if (!list.length) return []

  const { data: items, error: e2 } = await supabase
    .from('order_items')
    .select('*')
    .in('order_id', list.map((o) => o.id))
  if (e2) fail(e2, '加载订单明细')

  const byOrder = new Map<string, OrderWithItems['items']>()
  for (const it of (items ?? []) as OrderWithItems['items']) {
    const arr = byOrder.get(it.order_id) ?? []
    arr.push(it)
    byOrder.set(it.order_id, arr)
  }
  return list.map((o) => ({ ...o, items: byOrder.get(o.id) ?? [] }))
}

/**
 * 管理员订单页专用：状态 / 成员在服务端筛选 + 分页（page 从 0 开始），并返回总数。
 * 之前只取最近 60 条再在前端筛状态，导致「已取消 / 已完成」的历史订单永远看不到。
 */
export async function listOrdersPage(opts: {
  page: number
  pageSize: number
  memberId?: string | null
  status?: OrderStatus | null
}): Promise<{ rows: OrderWithItems[]; total: number }> {
  const start = Math.max(0, opts.page) * opts.pageSize
  let query = supabase.from('orders').select('*', { count: 'exact' })
  if (opts.memberId) query = query.eq('member_id', opts.memberId)
  if (opts.status) query = query.eq('status', opts.status)
  const { data: orders, error, count } = await query
    .order('created_at', { ascending: false })
    .range(start, start + opts.pageSize - 1)
  if (error) fail(error, '加载订单')

  const list = (orders ?? []) as OrderWithItems[]
  if (!list.length) return { rows: [], total: count ?? 0 }

  const { data: items, error: e2 } = await supabase
    .from('order_items')
    .select('*')
    .in('order_id', list.map((o) => o.id))
  if (e2) fail(e2, '加载订单明细')

  const byOrder = new Map<string, OrderWithItems['items']>()
  for (const it of (items ?? []) as OrderWithItems['items']) {
    const arr = byOrder.get(it.order_id) ?? []
    arr.push(it)
    byOrder.set(it.order_id, arr)
  }
  return { rows: list.map((o) => ({ ...o, items: byOrder.get(o.id) ?? [] })), total: count ?? list.length }
}

/**
 * 更新订单状态。情侣对接单时传 fromStatus 做乐观锁：只有订单仍停在旧状态才推进，
 * 避免两人同时点或轮询刷新导致状态被覆盖 / 跳步。
 */
export async function setOrderStatus(id: string, status: OrderStatus, fromStatus?: OrderStatus): Promise<void> {
  let query = supabase.from('orders').update({ status, updated_at: new Date().toISOString() }).eq('id', id)
  if (fromStatus) query = query.eq('status', fromStatus)
  const { data, error } = await query.select('id')
  if (error) fail(error, '更新订单状态')
  if (fromStatus && (!data || data.length === 0)) {
    throw new Error('订单状态已变化，已为你刷新，请再确认一次')
  }
}

/** 找某成员已接受的情侣对另一方（订单在情侣之间流转的收件人） */
async function resolvePartnerOf(memberId: string): Promise<string | null> {
  const { data } = await supabase
    .from('friendships')
    .select('requester_id, addressee_id')
    .eq('status', 'accepted')
    .or(`requester_id.eq.${memberId},addressee_id.eq.${memberId}`)
    .limit(1)
  const row = (data ?? [])[0] as { requester_id: string; addressee_id: string } | undefined
  return row ? (row.requester_id === memberId ? row.addressee_id : row.requester_id) : null
}

/** 情侣订单状态流转通知：A 点单推给 B，B 接单/制作/完成推给 A，均落铃铛以便离线也能看到 */
export async function notifyCoupleOrder(input: {
  orderId: string
  actorMemberId: string
  recipientMemberId: string
  action: 'created' | 'accepted' | 'cooking' | 'done'
  summary: string
}): Promise<void> {
  const { orderId, actorMemberId, recipientMemberId, action, summary } = input
  if (!recipientMemberId || recipientMemberId === actorMemberId) return
  const name = await resolveActorName(actorMemberId)
  const copy: Record<typeof action, { title: string; body: string }> = {
    created: { title: '💌 TA 点单啦，等你接单', body: `${name}点了 ${summary}，去「订单」接单制作吧` },
    accepted: { title: '👨‍🍳 TA 接单啦', body: `${name}接下了「${summary}」，正在准备` },
    cooking: { title: '🔥 开始制作啦', body: `${name}正在做「${summary}」，马上就好` },
    done: { title: '✅ TA 做好啦', body: `${name}完成了「${summary}」，快去吃饭吧` },
  }
  const { title, body } = copy[action]
  await insertFeedNotices([recipientMemberId], {
    sender_name: name,
    type: 'order',
    post_id: orderId,
    title,
    body,
  })
}

/**
 * 编辑整张订单：餐次 / 期望时间 / 备注 / 菜品明细。
 * 明细采用「先清后写」替换（order_items 有 order_id 外键，旧库未必有级联），
 * 状态与下单人不改——推进状态仍走 setOrderStatus。
 */
export async function updateOrder(
  id: string,
  input: {
    items: { dish_id: string | null; dish_name: string; emoji: string; qty: number }[]
    meal_slot: MealSlot
    hope_time: string
    note: string
  }
): Promise<void> {
  const { error } = await supabase
    .from('orders')
    .update({ meal_slot: input.meal_slot, hope_time: input.hope_time, note: input.note, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) fail(error, '更新订单')

  const { error: e1 } = await supabase.from('order_items').delete().eq('order_id', id)
  if (e1 && !isMissingTable(e1)) fail(e1, '清空订单明细')
  if (input.items.length > 0) {
    const { error: e2 } = await supabase
      .from('order_items')
      .insert(input.items.map((it) => ({ ...it, order_id: id })))
    if (e2) fail(e2, '写入订单明细')
  }
}

export async function markOrderRead(id: string): Promise<void> {
  await supabase.from('orders').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)
}

/**
 * 删除一张订单及其全部明细。
 * 点菜页的历史订单可点开详情后删除；order_items 有 on delete cascade，
 * 不过这里仍显式删一遍明细，避免旧库没建级联时留下孤儿数据。
 */
export async function deleteOrder(id: string): Promise<void> {
  const { error: e1 } = await supabase.from('order_items').delete().eq('order_id', id)
  if (e1 && !isMissingTable(e1)) fail(e1, '删除订单明细')
  const { error: e2 } = await supabase.from('orders').delete().eq('id', id)
  if (e2) fail(e2, '删除订单')
}

/* ------------------------------ 三餐记录 ------------------------------ */

/**
 * 取某个人在若干天的三餐记录。
 * @param memberId 成员 id；传 null / '__admin__' 表示「管理员本人」（记录没有归属）；
 *                 不传则不限成员（只有管理端全量列表会这样用）
 */
export async function listMealsRange(days: string[], memberId?: string | null): Promise<Meal[]> {
  if (!days.length) return []
  let query = supabase.from('meals').select('*').in('day', days)
  if (memberId !== undefined) query = scopeMemberIds(query, [memberId])
  const { data, error } = await query.order('created_at', { ascending: true })
  if (error) fail(error, '加载三餐记录')
  return (data ?? []) as Meal[]
}

export interface MealCompletionRow {
  day: string
  slot: MealSlot
  member_id: string
}

/**
 * 爱心树用：一次取「多天 × 两个人」的打卡完成情况。
 * 只 select 三个小字段 —— 这里一查就是几十天，用 listMealsRange 会把每餐的图文内容
 * 全部带回来，流量白白翻好几倍，而树的计算根本用不到那些内容。
 */
/**
 * 三餐周期报告：取 [start, end) 区间内属于当前情侣对的全字段记录。
 * 隔离口径：meals 没有情侣对字段，只能按 member_id 限定到绑定的两个人；
 * member_id 为空的早期记录无法判定归属，一律不取（可选回填见迁移 0048）。
 */
export async function listMealsForPeriod(
  start: string,
  end: string,
  pair: readonly [string, string]
): Promise<Meal[]> {
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) return []
  const [a, b] = couplePair(pair[0], pair[1])
  // a/b 里可能混着 '__admin__'（管理员那一半没有成员记录），交给 scopeMemberIds 翻译
  const query = scopeMemberIds(
    supabase.from('meals').select('*').gte('day', start).lt('day', end),
    [a, b]
  )
  const { data, error } = await query.order('day', { ascending: true }).limit(6000) // 一年两人最多 4 餐 × 2 × 366 = 2928 行，留足余量
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载三餐报告数据')
  }
  return (data ?? []) as Meal[]
}

export async function listMealCompletion(days: string[], members: MemberKey[]): Promise<MealCompletionRow[]> {
  if (!days.length || !members.length) return []
  const query = scopeMemberIds(
    supabase.from('meals').select('day, slot, member_id').in('day', days),
    members
  )
  const { data, error } = await query
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载打卡记录')
  }
  return (data ?? []) as MealCompletionRow[]
}

export async function upsertMeal(input: {
  day: string
  slot: MealSlot
  status: MealStatus
  content: string
  photo_url: string
  note: string
  member_id: string | null
}): Promise<void> {
  // 归属必须精确：管理员（member_id 为空）以前会匹配到她那一条，
  // 保存后整行 member_id 被改成空 → 她的打卡凭空消失，情侣页也就一直看不到。
  const find = scopeMemberIds(
    supabase.from('meals').select('id').eq('day', input.day).eq('slot', input.slot),
    [input.member_id]
  )
  const { data: existing } = await find.order('created_at', { ascending: true }).limit(1).maybeSingle()

  const payload = {
    day: input.day,
    slot: input.slot,
    status: input.status,
    content: input.content,
    photo_url: input.photo_url,
    note: input.note,
    member_id: input.member_id,
    read_at: null, // 每次更新都算新消息，我这边重新出现红点
  }

  const { error } = existing
    ? await supabase.from('meals').update(payload).eq('id', existing.id)
    : await supabase.from('meals').insert(payload)
  if (error) fail(error, '保存三餐记录')
}

/** 「我」在后台直接修改她的某条就餐记录（按 id 改，不计未读） */
export async function updateMeal(
  id: string,
  patch: Partial<Pick<Meal, 'status' | 'content' | 'note' | 'photo_url'>>
): Promise<void> {
  const { error } = await supabase
    .from('meals')
    .update({ ...patch, read_at: new Date().toISOString() })
    .eq('id', id)
  if (error) fail(error, '修改就餐记录')
}

/** 「我」在后台删除她的某条就餐记录 */
export async function removeMeal(id: string): Promise<void> {
  const { error } = await supabase.from('meals').delete().eq('id', id)
  if (error) fail(error, '删除就餐记录')
}

export async function markMealRead(id: string): Promise<void> {
  await supabase.from('meals').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)
}

/** 「我」把订单标记为「做好了」后，自动把她这顿同步成一条就餐记录（吃了） */
export async function autoMealFromOrder(order: OrderWithItems): Promise<void> {
  const day = toDayStr(new Date(order.created_at))
  // 若该餐次她已手动记录过，则不覆盖（同样按 member_id 精确匹配，别把管理员的空归属行算进来）
  const find = scopeMemberIds(
    supabase.from('meals').select('id').eq('day', day).eq('slot', order.meal_slot),
    [order.member_id ?? null]
  )
  const { data: existing } = await find.order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (existing) return
  const content = order.items.map((i) => `${i.dish_name}×${i.qty}`).join('、') || order.note || '（她下的单）'
  const { error } = await supabase.from('meals').insert({
    day,
    slot: order.meal_slot,
    status: 'eaten' as MealStatus,
    content,
    photo_url: '',
    note: order.note ?? '',
    member_id: order.member_id ?? null,
    read_at: new Date().toISOString(), // 我这边自己补全，不弹通知/不计未读
  })
  if (error) fail(error, '同步就餐记录')
}

const PHOTO_BUCKET = 'meal-photos'

export type UploadedPhoto = {
  url: string
  /** 实际上传的大小（压缩后） */
  size: number
  /** 原图大小 */
  originalSize: number
}

/** 上传图片：先压缩到 20KB 左右再传，省流量也省 Supabase 存储 */
export async function uploadMealPhoto(file: File): Promise<UploadedPhoto> {
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new Error('上传图片失败：图片超过 50MB，换一张小一点的吧')

  const originalSize = file.size
  let upload: File = file
  let size = originalSize

  try {
    const c = await compressImage(file)
    upload = c.file
    size = c.size
  } catch {
    // 压缩失败（浏览器太老 / 图解码不了）就用原图，别挡着用户上传
    upload = file
    size = originalSize
  }

  const bucket = supabase.storage.from(PHOTO_BUCKET)
  const ext = (upload.name.split('.').pop() || 'jpg').toLowerCase()
  const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
  const { error } = await bucket.upload(path, upload, {
    cacheControl: '3600',
    contentType: upload.type || 'image/jpeg',
  })

  if (error) {
    const msg = error.message ?? ''
    // 分情况给提示，别再一律说「没建 bucket」
    if (/bucket.*not.*found|not found|does not exist/i.test(msg)) {
      if (import.meta.env.DEV) console.error('[图片] 缺少 bucket', PHOTO_BUCKET, msg)
      throw new Error('上传图片失败：图片服务还没准备好，请稍后再试')
    }
    if (/row-level security|policy|permission|unauthorized|403/i.test(msg)) {
      if (import.meta.env.DEV) console.error('[图片] storage 写入权限不足', msg)
      throw new Error('上传图片失败：暂时没有上传权限，请稍后再试')
    }
    throw new Error(import.meta.env.DEV ? `上传图片失败：${msg}` : '上传图片失败，请稍后再试')
  }

  return { url: bucket.getPublicUrl(path).data.publicUrl, size, originalSize }
}

/* ------------------------------ 饭圈 ------------------------------ */

/**
 * 可见性规则（核心：账户之间互相隔离，只有好友才互通）：
 * - 动态：我（管理员）看到所有人的；某个她只看「我发的」+「她自己发的」+「她好友发的」，
 *   非好友的动态一条都看不到
 *   （想让她连自己的都看不到，把 includeSelf 传 false）
 * - 点赞 / 评论：**只有我能看到所有人的**；她只能看到「我点的赞 / 我发的评论」+「她自己的」+
 *   「她好友的」，非好友的点赞和评论对她完全不可见
 * - 针对性回复：评论的 reply_to 填了成员 id 时，**只有那个人能看到**（我也能看到），
 *   没被回复到的人连这条评论都收不到
 * - 管理员 默认和所有人都是好友，所以走 isAdmin 分支时不做任何过滤
 */
export async function listPosts(viewer: {
  isAdmin: boolean
  memberId: string | null
  includeSelf?: boolean
  /** 好友的成员 id 列表：不是好友的动态 / 点赞 / 评论一律过滤掉 */
  friendIds?: string[]
}): Promise<PostWithMeta[]> {
  const friendIds = (viewer.friendIds ?? []).filter(Boolean)
  const friendSet = new Set(friendIds)

  let query = supabase.from('posts').select('*')
  if (!viewer.isAdmin) {
    // 管理员用自己账号发、且 member_id 为空的动态是「全站公告」，允许所有情侣看到。
    // 但管理员切到某个成员视角发的动态带 member_id，属于那一对情侣的私密内容，
    // 不能因为 author='me' 就广播给别的情侣 —— 这里把公告条件收窄为 author=me 且无归属。
    const filters = ['and(author.eq.me,member_id.is.null)']
    if (viewer.memberId && viewer.includeSelf !== false) filters.push(`member_id.eq.${viewer.memberId}`)
    if (friendIds.length) {
      const memberFriendIds = friendIds.filter((id) => id !== '__admin__')
      if (memberFriendIds.length) filters.push(`member_id.in.(${memberFriendIds.join(',')})`)
    }
    query = query.or(filters.join(','))
  }
  const { data: posts, error } = await query.order('created_at', { ascending: false }).limit(50)
  if (error) fail(error, '加载饭圈')

  const list = (posts ?? []) as Post[]
  if (!list.length) return []

  const ids = list.map((p) => p.id)
  const [likes, comments] = await Promise.all([
    supabase.from('post_likes').select('*').in('post_id', ids),
    supabase
      .from('post_comments')
      .select('*')
      .in('post_id', ids)
      .order('created_at', { ascending: true }),
  ])
  if (likes.error) fail(likes.error, '加载点赞')
  if (comments.error) fail(comments.error, '加载评论')

  /** 这个人是我 / 我（管理员）/ 我的好友吗？不是就一律不可见 */
  const isVisibleActor = (memberId: string | null) =>
    memberId === null || (!!viewer.memberId && memberId === viewer.memberId) || friendSet.has(memberId)

  /**
   * 点赞可见性：我全看到；她只能看到「我点的」+「她自己点的」+「她好友点的」
   * （她自己的必须保留，否则她点完赞连红心都不亮）
   */
  const canSeeLike = (l: PostLike) => viewer.isAdmin || isVisibleActor(l.member_id)

  /** 评论可见性：我全看到；她看到「我的评论」+「她自己的」+「她好友的」（定向回复只给被回复的人） */
  const canSeeComment = (c: PostComment) => {
    if (viewer.isAdmin) return true
    if (!isVisibleActor(c.member_id)) return false // 非好友的评论，连影子都看不到
    if (viewer.memberId && c.member_id === viewer.memberId) return true // 她自己的
    if (c.member_id === null) {
      // 我发的：没指定人 → 公开；指定了人 → 只有那个人能看到
      return c.reply_to === null || (!!viewer.memberId && c.reply_to === viewer.memberId)
    }
    // 好友发的：定向回复只给被回复的那个人看
    return c.reply_to === null || (!!viewer.memberId && c.reply_to === viewer.memberId)
  }

  const likesBy = new Map<string, PostLike[]>()
  for (const l of (likes.data ?? []) as PostLike[]) {
    if (!canSeeLike(l)) continue
    likesBy.set(l.post_id, [...(likesBy.get(l.post_id) ?? []), l])
  }
  const commentsBy = new Map<string, PostComment[]>()
  for (const c of (comments.data ?? []) as PostComment[]) {
    if (!canSeeComment(c)) continue
    commentsBy.set(c.post_id, [...(commentsBy.get(c.post_id) ?? []), c])
  }

  return list.map((p) => ({
    ...p,
    likes: likesBy.get(p.id) ?? [],
    comments: commentsBy.get(p.id) ?? [],
  }))
}

export async function createPost(input: {
  author: PostAuthor
  member_id: string | null
  content: string
  photo_url?: string
  meal_slot?: MealSlot | null
  day?: string | null
}): Promise<void> {
  const { data, error } = await supabase
    .from('posts')
    .insert({
      author: input.author,
      member_id: input.member_id,
      content: input.content.trim(),
      photo_url: input.photo_url ?? '',
      meal_slot: input.meal_slot ?? null,
      day: input.day ?? null,
    })
    .select('id')
    .single()
  if (error || !data) fail(error, '发布动态')
  // 等待通知记录落库后再返回，确保发布完成时好友铃铛已可读取通知
  await notifyFeedPost(input.member_id, data.id, input.content.trim())
}

/** 记录完三餐后自动发一条动态；同一天同一餐次只发一条，重复填写就更新 */
export async function publishMealPost(input: {
  member_id: string | null
  day: string
  slot: MealSlot
  content: string
  photo_url: string
}): Promise<void> {
  // 管理员的三餐没有成员归属（member_id 为空），动态作者必须是 'me'：
  // 之前一律写成 'her'，成员端的饭圈会把它当成「别人的动态」过滤掉，看起来就是对方打卡后自己什么也看不到。
  const author: PostAuthor = input.member_id ? 'her' : 'me'
  const find = scopeMemberIds(
    supabase.from('posts').select('id').eq('day', input.day).eq('meal_slot', input.slot).eq('author', author),
    [input.member_id]
  )
  const { data: existing } = await find.order('created_at', { ascending: true }).limit(1).maybeSingle()

  const payload = { content: input.content, photo_url: input.photo_url }
  if (existing) {
    // 重复提交同一天同一餐：覆盖内容，并把 created_at 刷新到此刻（饭圈动态置顶、时间同步更新）
    const { error } = await supabase
      .from('posts')
      .update({ ...payload, created_at: new Date().toISOString() })
      .eq('id', existing.id)
    if (error) fail(error, '更新饭圈动态')
    return
  }
  const { data, error } = await supabase.from('posts').insert({
    author,
    member_id: input.member_id,
    day: input.day,
    meal_slot: input.slot,
    ...payload,
  }).select('id').single()
  if (error || !data) fail(error, '发布饭圈动态')
  await notifyFeedPost(input.member_id, data.id, input.content.trim())
}

export async function removePost(id: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('id', id)
  if (error) fail(error, '删除动态')
}

/**
 * 管理员全量拉取饭圈动态（不做可见性过滤）。
 * @param filter.from / filter.to 日期范围（含当天），按 posts.day 或 created_at 当天匹配；留空即不限
 * @param filter.memberId 只看某个成员；null/undefined = 所有人；'me' 代表管理员自己发的（member_id 为空）
 * @param filter.keyword 按内容关键词过滤
 */
export async function listPostsAdmin(filter: {
  from?: string
  to?: string
  memberId?: string | null
  keyword?: string
  limit?: number
} = {}): Promise<PostWithMeta[]> {
  let query = supabase.from('posts').select('*')
  if (filter.from) query = query.gte('created_at', `${filter.from}T00:00:00`)
  if (filter.to) query = query.lte('created_at', `${filter.to}T23:59:59.999`)
  if (filter.memberId) {
    query = filter.memberId === ME_KEY ? query.is('member_id', null).eq('author', 'me') : query.eq('member_id', filter.memberId)
  }
  const keyword = (filter.keyword ?? '').trim()
  if (keyword) query = query.ilike('content', `%${keyword}%`)
  const { data, error } = await query.order('created_at', { ascending: false }).limit(filter.limit ?? 1000)
  if (error) fail(error, '加载饭圈动态（管理员）')

  const list = (data ?? []) as Post[]
  if (!list.length) return []

  const ids = list.map((p) => p.id)
  const [likes, comments] = await Promise.all([
    supabase.from('post_likes').select('*').in('post_id', ids),
    supabase.from('post_comments').select('*').in('post_id', ids).order('created_at', { ascending: true }),
  ])
  if (likes.error) fail(likes.error, '加载点赞')
  if (comments.error) fail(comments.error, '加载评论')

  const likesBy = new Map<string, PostLike[]>()
  for (const l of (likes.data ?? []) as PostLike[]) likesBy.set(l.post_id, [...(likesBy.get(l.post_id) ?? []), l])
  const commentsBy = new Map<string, PostComment[]>()
  for (const c of (comments.data ?? []) as PostComment[]) commentsBy.set(c.post_id, [...(commentsBy.get(c.post_id) ?? []), c])

  return list.map((p) => ({ ...p, likes: likesBy.get(p.id) ?? [], comments: commentsBy.get(p.id) ?? [] }))
}

/** 管理员批量删除动态（点赞 / 评论随外键 on delete cascade 一并带走） */
export async function deletePosts(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('posts').delete().in('id', ids)
  if (error) fail(error, '批量删除动态')
}

/** 管理员修改某条动态的文字内容 */
export async function updatePostContent(id: string, content: string): Promise<void> {
  const clean = content.trim()
  if (!clean) throw new Error('动态内容不能为空')
  const { error } = await supabase.from('posts').update({ content: clean }).eq('id', id)
  if (error) fail(error, '更新动态内容')
}

/** 点赞 / 取消赞，返回点赞后的状态 */
export async function toggleLike(postId: string, memberId: string | null): Promise<boolean> {
  let find = supabase.from('post_likes').select('id').eq('post_id', postId)
  find = memberId ? find.eq('member_id', memberId) : find.is('member_id', null)
  const { data: mine } = await find.maybeSingle()

  if (mine) {
    const { error } = await supabase.from('post_likes').delete().eq('id', mine.id)
    if (error) fail(error, '取消点赞')
    return false
  }
  const { error } = await supabase.from('post_likes').insert({ post_id: postId, member_id: memberId })
  if (error) fail(error, '点赞')
  // 通知动态主人收到新赞（失败不影响点赞）
  void notifyFeedLike(memberId, postId)
  return true
}

/**
 * 发评论。
 * @param replyTo 针对性回复的成员 id：填了就**只有那个人能看到**（我自己当然也看得到）；
 *                传 null 则是公开评论。
 */
export async function addComment(
  postId: string,
  memberId: string | null,
  content: string,
  replyTo: string | null = null
): Promise<void> {
  const text = content.trim()
  if (!text) return
  const { error } = await supabase
    .from('post_comments')
    .insert({ post_id: postId, member_id: memberId, content: text, reply_to: replyTo })
  if (error) fail(error, '发表评论')
  // 通知被回复的人或动态主人（失败不影响评论）
  void notifyFeedComment(memberId, postId, text, replyTo)
}

export async function removeComment(id: string): Promise<void> {
  const { error } = await supabase.from('post_comments').delete().eq('id', id)
  if (error) fail(error, '删除评论')
}

/* ------------------------ 饭圈消息通知（顶栏未读角标） ------------------------ */

export type FeedNoticeType =
  | 'post'
  | 'like'
  | 'comment'
  | 'reply'
  | 'quiz'
  | 'truth'
  | 'together'
  | 'chat'
  | 'board'
  | 'mines'
  | 'wufu'
  | 'gomoku'
  | 'tank'
  | 'watermelon'
  | 'dice'
  | 'love'
  | 'love-unlocked'
  | 'scratch'
  | 'countdown'
  | 'game-pass'
  | 'meal-report'
  | 'capsule-open'
  | 'doodle'
  | 'puzzle'
  | 'order'

export interface FeedNotificationRow {
  id: string
  /** 接收人：members.id 或 'me'（管理员，与 posts.member_id 空值口径一致） */
  recipient: string
  sender_name: string
  type: FeedNoticeType
  post_id: string | null
  title: string
  body: string
  read_at: string | null
  created_at: string
}

/** 管理员在通知体系里的身份 key（与 posts.member_id 为空对应） */
const ME_KEY = 'me'

/** 操作人昵称：管理员读全局昵称设置，成员读 members.name */
async function resolveActorName(memberId: string | null): Promise<string> {
  if (!memberId) {
    try {
      return await getSetting('admin_name', ADMIN_NAME)
    } catch {
      return ADMIN_NAME
    }
  }
  const { data } = await supabase.from('members').select('name').eq('id', memberId).maybeSingle()
  return data?.name || '好友'
}

/**
 * 批量判断成员是否在线：最近 5 分钟内有 last_active_at 更新视为在线。
 * 一次 in 查询取代逐人查询（原来是每个收件人一次往返）。
 */
async function onlineRecipientIds(recipientIds: string[]): Promise<Set<string>> {
  const online = new Set<string>()
  if (!recipientIds.length) return online
  try {
    const { data } = await supabase
      .from('members')
      .select('id, last_active_at')
      .in('id', recipientIds)
    const cutoff = Date.now() - 5 * 60_000
    for (const row of (data ?? []) as { id: string; last_active_at: string | null }[]) {
      if (row.last_active_at && new Date(row.last_active_at).getTime() >= cutoff) online.add(row.id)
    }
  } catch {
    // 查询失败时全部视为离线：宁可多写一条铃铛通知，也不能漏掉提醒
  }
  return online
}

/** 批量落通知：任一条失败都不影响主流程；游戏类通知会自动跳过在线用户（在线时由前端弹窗提示） */
async function insertFeedNotices(
  recipients: string[],
  notice: Omit<FeedNotificationRow, 'id' | 'recipient' | 'read_at' | 'created_at'>,
  dedupeByPostId = false
): Promise<void> {
  // 收件箱 key 统一成「成员 id」或 'me'：
  // 客户端在「我」这一侧用的是 '__admin__' 哨兵，直接写进 recipient 会让对方永远查不到，
  // 0052 之后的 RLS 也会直接拒掉（recipient 既不是我，也不是我的伴侣）。
  const unique = [...new Set(recipients.filter(Boolean).map((id) => (id === ADMIN_MEMBER ? ME_KEY : id)))]
  if (!unique.length) return
  // 对局类（board / mines / wufu / gomoku / dice）通知：在线用户跳过写铃铛（前端弹窗已提示）。
  // 注意不要把 watermelon 放进来 —— 西瓜分是「对方给我加减分」的结果变更，没有对应的前端弹窗
  // （CouplePage 只静默刷新分数和明细），一旦按在线分流，在线的一方就既没弹窗也没铃铛记录。
  const gameTypes: ReadonlySet<string> = new Set(['board', 'mines', 'wufu', 'gomoku', 'dice'])
  let finalRecipients = unique
  if (gameTypes.has(notice.type)) {
    const online = await onlineRecipientIds(unique)
    finalRecipients = unique.filter((id) => !online.has(id))
  }
  if (!finalRecipients.length) return
  try {
    if (dedupeByPostId && notice.post_id) {
      // 同理：跨收件箱查重走受控 RPC，不放开通知表的 SELECT 权限
      const { data: existing, error: lookupError } = await supabase.rpc('app_feed_notice_recipients', {
        p_recipients: finalRecipients,
        p_type: notice.type,
        p_post_id: notice.post_id,
      })
      if (lookupError) throw lookupError
      const existingRecipients = new Set(existing ?? [])
      const missingRecipients = finalRecipients.filter((recipient) => !existingRecipients.has(recipient))
      if (!missingRecipients.length) return
      const { error } = await supabase
        .from('feed_notifications')
        .insert(missingRecipients.map((recipient) => ({ ...notice, recipient })))
      if (error && error.code !== '23505') {
        console.warn('写入饭圈通知失败', error)
      }
      return
    }
    const { error } = await supabase
      .from('feed_notifications')
      .insert(finalRecipients.map((recipient) => ({ ...notice, recipient })))
    if (error) {
      console.warn('写入饭圈通知失败', error)
    }
  } catch (error) {
    console.warn('写入饭圈通知失败', error)
  }
}

/** 通知对象：她 → 已接受的好友成员 + 管理员（隐式好友）；管理员 → 所有成员 */
async function feedAudience(actorMemberId: string | null): Promise<string[]> {
  if (!actorMemberId) {
    const { data } = await supabase.from('members').select('id')
    return (data ?? []).map((m: { id: string }) => m.id)
  }
  const { data } = await supabase
    .from('friendships')
    .select('requester_id, addressee_id')
    .eq('status', 'accepted')
    .or(`requester_id.eq.${actorMemberId},addressee_id.eq.${actorMemberId}`)
  const peers = (data ?? []).map((f: { requester_id: string; addressee_id: string }) =>
    f.requester_id === actorMemberId ? f.addressee_id : f.requester_id
  )
  return [...peers, ME_KEY]
}

const clip = (text: string, max = 30) => (text.length > max ? `${text.slice(0, max)}…` : text)

/** 同步抉择双方都作答后，通知未提交答案的一方；通知落库后即使离线也能在铃铛看到 */
async function notifyCoupleQuizReveal(recipient: string, historyId: string, title: string): Promise<void> {
  try {
    const name = await resolveActorName(null)
    await insertFeedNotices([recipient], {
      sender_name: name,
      type: 'quiz',
      post_id: historyId,
      title: '同步抉择已揭晓',
      body: `「${clip(title, 24)}」双方都选好啦，快去看看结果`,
    })
  } catch (error) {
    console.warn('写入同步抉择通知失败', error)
  }
}

/** 发布动态 → 通知我的好友们 */
export async function notifyFeedPost(memberId: string | null, postId: string, content: string): Promise<void> {
  try {
    const [name, audience] = await Promise.all([resolveActorName(memberId), feedAudience(memberId)])
    // 不再通知自己：管理员发帖时 audience 里含他自己的收件箱 'me'，会变成「自己发动态自己收提醒」
    const targets = audience.filter((id) => id !== (memberId ?? ME_KEY))
    await insertFeedNotices(targets, {
      sender_name: name,
      type: 'post',
      post_id: postId,
      title: `${name}发了新动态`,
      body: clip(content.trim()) || '分享了美食',
    })
  } catch {
    // 通知失败不影响发帖
  }
}

/** 点赞 → 通知动态主人 */
export async function notifyFeedLike(memberId: string | null, postId: string): Promise<void> {
  try {
    const { data: post } = await supabase.from('posts').select('member_id').eq('id', postId).maybeSingle()
    if (!post) return
    const owner = post.member_id ?? ME_KEY
    if (owner === (memberId ?? ME_KEY)) return // 自己赞自己不发通知
    const name = await resolveActorName(memberId)
    await insertFeedNotices([owner], {
      sender_name: name,
      type: 'like',
      post_id: postId,
      title: `${name}赞了你的动态`,
      body: '你的饭圈动态收到一个新❤️',
    })
  } catch {
    // 通知失败不影响点赞
  }
}

/** 评论 / 定向回复 → 通知被回复的人（定向）或动态主人（公开） */
export async function notifyFeedComment(
  memberId: string | null,
  postId: string,
  content: string,
  replyTo: string | null
): Promise<void> {
  try {
    let recipient: string
    let title: string
    if (replyTo) {
      // 注意：reply_to 存的是「定向可见的收件人成员 id」，不是评论的 uuid！
      // （FeedPage 的定向回复按成员过滤可见性，addComment 直接把成员 id 写进 reply_to。）
      // 所以收件人就是 replyTo 本身，别再拿它去 post_comments 查 id —— 查不到会让提醒永远发不出去。
      recipient = replyTo
      title = '回复了你'
    } else {
      const { data: post } = await supabase.from('posts').select('member_id').eq('id', postId).maybeSingle()
      if (!post) return
      recipient = post.member_id ?? ME_KEY
      title = '评论了你的动态'
    }
    if (recipient === (memberId ?? ME_KEY)) return // 自己评论自己不发通知
    const name = await resolveActorName(memberId)
    await insertFeedNotices([recipient], {
      sender_name: name,
      type: replyTo ? 'reply' : 'comment',
      post_id: postId,
      title: `${name}${title}`,
      body: clip(content.trim()),
    })
  } catch {
    // 通知失败不影响评论
  }
}

/** 某个身份（members.id 或 'me'）的消息列表，新的在前 */
export async function listFeedNotifications(identity: string, limit = 5, offset = 0): Promise<FeedNotificationRow[]> {
  if (!identity) return []
  const from = Math.max(0, offset)
  const { data, error } = await supabase
    .from('feed_notifications')
    .select('*')
    .eq('recipient', identity)
    .order('created_at', { ascending: false })
    .range(from, from + Math.max(1, limit) - 1)
  if (error) fail(error, '加载消息通知')
  return (data ?? []) as FeedNotificationRow[]
}

export async function markFeedNotificationRead(identity: string, notificationId: string): Promise<void> {
  if (!identity || !notificationId) return
  const { error } = await supabase
    .from('feed_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', notificationId)
    .eq('recipient', identity)
    .is('read_at', null)
  if (error) fail(error, '标记消息已读')
}

/** 一键把该成员所有未读铃铛通知全部标记已读（消除铃铛数字角标） */
export async function markFeedNotificationsReadAll(identity: string): Promise<void> {
  if (!identity) return
  const { error } = await supabase
    .from('feed_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient', identity)
    .is('read_at', null)
  if (error) fail(error, '标记全部消息已读')
}

/** 未读消息行（供前端按模块开关过滤后统计角标） */
export async function listUnreadFeedNotifications(identity: string): Promise<FeedNotificationRow[]> {
  if (!identity) return []
  const { data, error } = await supabase
    .from('feed_notifications')
    .select('*')
    .eq('recipient', identity)
    .is('read_at', null)
    .order('created_at', { ascending: false })
  if (error) fail(error, '加载未读消息')
  return (data ?? []) as FeedNotificationRow[]
}

/** 未读消息条数（顶栏角标） */
export async function unreadFeedNotificationsCount(identity: string): Promise<number> {
  if (!identity) return 0
  const { count, error } = await supabase
    .from('feed_notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient', identity)
    .is('read_at', null)
  if (error) fail(error, '统计未读消息')
  return count ?? 0
}

/** 打开消息面板后全部标记已读（角标随之消失） */
export async function markFeedNotificationsRead(identity: string): Promise<void> {
  if (!identity) return
  const { error } = await supabase
    .from('feed_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient', identity)
    .is('read_at', null)
  if (error) fail(error, '标记消息已读')
}

/* ------------------------------ 应用设置 ------------------------------ */

/** 读一项设置，没配过就用 fallback（例如「我的昵称」默认「我」） */
export async function getSetting(key: string, fallback = ''): Promise<string> {
  const { data, error } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle()
  if (error || !data) return fallback
  return (data.value as string) || fallback
}

/**
 * 一次取回多个设置项：多个 key 合成 1 次请求，
 * 并在短时间内复用同一结果（各处轮询同一份配置时不再重复打网络）。
 */
export function getSettings(keys: string[]): Promise<Record<string, string>> {
  if (!keys.length) return Promise.resolve({})
  return deduped(`settings:${keys.join(',')}`, 60_000, async () => {
    const { data, error } = await supabase.from('app_settings').select('key, value').in('key', keys)
    if (error) fail(error, '加载设置')
    const map: Record<string, string> = {}
    for (const row of (data ?? []) as { key: string; value: string }[]) map[row.key] = String(row.value ?? '')
    return map
  })
}

export async function setSetting(key: string, value: string): Promise<void> {
  const { error } = await supabase
    .from('app_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' })
  if (error) fail(error, '保存设置')
  invalidateDedupe('settings:')
}

/* ------------------------------ 模块开关（管理员控制） ------------------------------ */

export interface ModuleFlagRow {
  key: string
  /** null = 全局默认；填成员 id = 该成员的单独配置（优先于全局） */
  member_id: string | null
  enabled: boolean
  updated_at: string
}

/** 读取全部模块开关（表未建时静默返回空数组，前端按「全部开放」回落） */
export function listModuleFlags(force = false): Promise<ModuleFlagRow[]> {
  if (force) invalidateDedupe('moduleFlags')
  return deduped('moduleFlags', 8_000, () =>
    withTimeout(
      (async () => {
        const { data, error } = await supabase.from('app_module_flags').select('key, member_id, enabled, updated_at')
        if (error) {
          if (isMissingTable(error)) return []
          fail(error, '加载模块开关')
        }
        return (data ?? []) as ModuleFlagRow[]
      })(),
      8_000,
      '加载模块开关'
    )
  )
}

/** 写入一个模块开关：memberId 传 null 表示改全局默认（表用偏索引，改走「先更新、没命中再插入」） */
export async function saveModuleFlag(key: string, enabled: boolean, memberId: string | null = null): Promise<void> {
  const stamped = new Date().toISOString()
  const base = () => supabase.from('app_module_flags').update({ enabled, updated_at: stamped }).eq('key', key)
  const target = memberId ? base().eq('member_id', memberId) : base().is('member_id', null)
  const { data: updated, error: updateError } = await target.select('id')
  if (updateError && !isMissingTable(updateError)) fail(updateError, '保存模块开关')
  if ((updated ?? []).length) {
    invalidateDedupe('moduleFlags')
    return
  }
  const { error } = await supabase
    .from('app_module_flags')
    .insert({ key, member_id: memberId, enabled, updated_at: stamped })
  if (error) fail(error, '保存模块开关')
  invalidateDedupe('moduleFlags')
}

/** 删除某个成员的单独配置，让它回落到全局默认 */
export async function deleteModuleFlag(key: string, memberId: string): Promise<void> {
  const { error } = await supabase
    .from('app_module_flags')
    .delete()
    .eq('key', key)
    .eq('member_id', memberId)
  if (error) fail(error, '恢复模块默认配置')
  invalidateDedupe('moduleFlags')
}

/* ------------------------------ 未读 ------------------------------ */

export async function unreadCounts(): Promise<{ orders: number; meals: number; requests: number }> {
  // 只统计「对方提交的」：管理员自己写的三餐 member_id 为空，
  // 以前会被算进未读，于是他一保存就给自己弹一条「她记录了新的一餐」。
  const [o, m, r] = await Promise.all([
    supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .is('read_at', null)
      .not('member_id', 'is', null)
      .neq('status', 'cancelled'),
    supabase.from('meals').select('id', { count: 'exact', head: true }).is('read_at', null).not('member_id', 'is', null),
    supabase.from('dish_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ])
  return { orders: o.count ?? 0, meals: m.count ?? 0, requests: r.count ?? 0 }
}

/* ------------------------ 管理员：互动空间数据统一管理 ------------------------ */

/** 全部留言板消息（跨全部情侣对，新的在前） */
export async function listAllCoupleMessages(limit = 1000): Promise<CoupleChatMessage[]> {
  const { data, error } = await supabase
    .from('couple_messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载全部留言')
  return (data ?? []) as CoupleChatMessage[]
}

/** 管理员修改一条留言内容 */
export async function updateCoupleMessage(id: string, content: string): Promise<void> {
  const clean = content.trim()
  if (!clean) throw new Error('留言内容不能为空')
  const { error } = await supabase.from('couple_messages').update({ content: clean }).eq('id', id)
  if (error) fail(error, '更新留言')
}

/** 管理员批量删除留言 */
export async function deleteCoupleMessages(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_messages').delete().in('id', ids)
  if (error) fail(error, '删除留言')
}

/** 管理员修正一条答题历史：双方答案一起更新，并重算状态与匹配结果 */
export async function updateCoupleQuizHistory(id: string, choiceA: string | null, choiceB: string | null): Promise<void> {
  const a = (choiceA ?? '').trim() || null
  const b = (choiceB ?? '').trim() || null
  const patch: Record<string, unknown> = { choice_a: a, choice_b: b }
  if (a && b) {
    patch.status = 'revealed'
    patch.matched = a === b
    patch.revealed_at = new Date().toISOString()
  } else {
    patch.status = 'answering'
    patch.matched = null
    patch.revealed_at = null
  }
  const { error } = await supabase.from('couple_quiz_history').update(patch).eq('id', id)
  if (error) fail(error, '更新答题历史')
}

/** 管理员批量删除答题历史 */
export async function deleteCoupleQuizHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_quiz_history').delete().in('id', ids)
  if (error) fail(error, '删除答题历史')
}

/** 管理员修改真心话的答案（清空则回到未作答状态） */
export async function updateCoupleTruthDareAnswer(id: string, answer: string): Promise<void> {
  const clean = answer.trim()
  const { error } = await supabase
    .from('couple_truth_dare')
    .update({ answer: clean || null, answered_at: clean ? new Date().toISOString() : null })
    .eq('id', id)
  if (error) fail(error, '更新真心话答案')
}

/** 管理员批量删除秘密心愿 */
export async function deleteCoupleWishes(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_wishes').delete().in('id', ids)
  if (error) fail(error, '删除秘密心愿')
}

/** 管理员查看全部飞行棋对局历史 */
export async function listAllCoupleBoardGameHistory(limit = 200): Promise<CoupleBoardGameHistoryRow[]> {
  const { data, error } = await supabase
    .from('couple_board_game_history')
    .select('*')
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error) fail(error, '加载全部飞行棋历史')
  return (data ?? []) as CoupleBoardGameHistoryRow[]
}

/** 管理员批量删除飞行棋对局历史 */
export async function deleteCoupleBoardGameHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_board_game_history').delete().in('id', ids)
  if (error) fail(error, '删除飞行棋历史')
}

/** 管理员查看全部扫雷对局历史（表未建时静默返回空） */
export async function listAllCoupleMinesHistory(limit = 200): Promise<CoupleMinesHistoryRow[]> {
  const { data, error } = await supabase
    .from('couple_mines_history')
    .select('*')
    .order('finished_at', { ascending: false })
    .limit(limit)
  if (error && !isMissingTable(error)) fail(error, '加载全部扫雷历史')
  return (data ?? []) as CoupleMinesHistoryRow[]
}

/** 管理员批量删除扫雷对局历史 */
export async function deleteCoupleMinesHistory(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('couple_mines_history').delete().in('id', ids)
  if (error && !isMissingTable(error)) fail(error, '删除扫雷历史')
}

/* ------------------------------ 关系温度计（v2.2.0） ------------------------------
   温度计只读现有表，不新增表。任何一个数据源失败（表没建、网络抖）都只让那一项计 0 分，
   绝不打断互动页首屏——温度是锦上添花，不该把整页拖垮。 */

/** 从 14 天窗口一次取全六路信号，前端再切成「本周 / 上周」两段 */
export async function loadWarmthInput(
  userA: string,
  userB: string,
  sinceDay: string
): Promise<WarmthInput> {
  const pair = couplePair(userA, userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) return {}
  const [a, b] = pair
  // 日期列用 day 比较，时间戳列用 ISO 比较，两者不能混用
  const sinceIso = new Date(`${sinceDay}T00:00:00+08:00`).toISOString()

  type RowResult = { data: unknown; error: { message?: string } | null }
  /** 失败一律降级为空数组：温度低一点好过整页报错 */
  const rowsOf = async <T,>(run: () => PromiseLike<RowResult>): Promise<T[]> => {
    try {
      const { data, error } = await run()
      if (error) return []
      return (data ?? []) as T[]
    } catch {
      return []
    }
  }

  const pairTable = (table: string, col: string) =>
    rowsOf<{ created_at: string; member_a: string; member_b: string }>(() =>
      supabase
        .from(table)
        .select(`${col}, member_a, member_b`)
        .eq('member_a', a)
        .eq('member_b', b)
        .gte(col, sinceIso)
        .limit(400)
    )

  const [meals, messages, board, mines, wufu, tank, wishes, truths, orders, posts] =
    await Promise.all([
      rowsOf<{ day: string; slot: MealSlot; member_id: string | null }>(() =>
        scopeMemberIds(
          supabase.from('meals').select('day, slot, member_id').gte('day', sinceDay),
          [a, b]
        ).limit(2000)
      ),
      rowsOf<{ created_at: string; sender_id: string; receiver_id: string }>(() =>
        supabase
          .from('couple_messages')
          .select('created_at, sender_id, receiver_id')
          .or(
            `and(sender_id.eq.${a},receiver_id.eq.${b}),and(sender_id.eq.${b},receiver_id.eq.${a})`
          )
          .gte('created_at', sinceIso)
          .limit(500)
      ),
      pairTable('couple_board_game_history', 'finished_at'),
      pairTable('couple_mines_history', 'finished_at'),
      pairTable('couple_wufu_history', 'finished_at'),
      pairTable('couple_tank_history', 'finished_at'),
      pairTable('couple_wishes', 'created_at'),
      pairTable('couple_truth_dare', 'created_at'),
      rowsOf<{ created_at: string; status: OrderStatus; member_id: string | null }>(() =>
        scopeMemberIds(
          supabase
            .from('orders')
            .select('created_at, status, member_id')
            .neq('status', 'cancelled')
            .gte('created_at', sinceIso),
          [a, b]
        ).limit(400)
      ),
      rowsOf<{ created_at: string; member_id: string | null }>(() =>
        scopeMemberIds(
          supabase.from('posts').select('created_at, member_id').gte('created_at', sinceIso),
          [a, b]
        ).limit(400)
      ),
    ])

  return {
    meals,
    messages,
    // 四张对局历史的字段名都是 finished_at，统一成一起玩信号
    games: [
      ...(board as unknown as { finished_at: string; member_a: string; member_b: string }[]),
      ...(mines as unknown as { finished_at: string; member_a: string; member_b: string }[]),
      ...(wufu as unknown as { finished_at: string; member_a: string; member_b: string }[]),
      ...(tank as unknown as { finished_at: string; member_a: string; member_b: string }[]),
    ],
    hearts: [
      ...(wishes as unknown as { created_at: string; member_a: string; member_b: string }[]),
      ...(truths as unknown as { created_at: string; member_a: string; member_b: string }[]),
    ],
    orders,
    posts,
  }
}

/* ------------------------------ 菜品评分（v2.2.0） ------------------------------
   评分独立成表，不挂 order_items：db.updateOrder 是「先删明细再重插」，
   挂明细上任何一次「编辑这单」都会把评分清空。唯一键 (order_id, dish_name, rater_id)。 */

export interface CoupleDishRatingRow {
  id: string
  order_id: string
  order_item_id: string | null
  dish_name: string
  rating: number
  rater_id: string
  created_at: string
  updated_at: string
}

/** 取某几单的评分（订单详情用） */
export async function listDishRatings(
  userA: string,
  userB: string,
  orderIds: string[]
): Promise<CoupleDishRatingRow[]> {
  const pair = couplePair(userA, userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1] || orderIds.length === 0) return []
  const { data, error } = await supabase
    .from('couple_dish_ratings')
    .select('*')
    .eq('member_a', pair[0])
    .eq('member_b', pair[1])
    .in('order_id', orderIds)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载菜品评分')
  }
  return (data ?? []) as CoupleDishRatingRow[]
}

/** 取本对某段时间的全部评分（常点榜算平均分用） */
export async function listPairDishRatings(
  userA: string,
  userB: string,
  sinceIso?: string
): Promise<CoupleDishRatingRow[]> {
  const pair = couplePair(userA, userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) return []
  let query = supabase
    .from('couple_dish_ratings')
    .select('*')
    .eq('member_a', pair[0])
    .eq('member_b', pair[1])
  if (sinceIso) query = query.gte('created_at', sinceIso)
  const { data, error } = await query.limit(2000)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载菜品评分')
  }
  return (data ?? []) as CoupleDishRatingRow[]
}

/** 给一道菜打分；同一单同一道菜同一个人再打就是改分（upsert 覆盖） */
export async function saveDishRating(input: {
  userA: string
  userB: string
  orderId: string
  orderItemId: string | null
  dishName: string
  rating: number
  raterId: string
}): Promise<void> {
  const pair = couplePair(input.userA, input.userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) throw new Error('还没有绑定另一半，暂时不能评分')
  if (input.raterId !== pair[0] && input.raterId !== pair[1]) throw new Error('只能给自己这一对点过的菜评分')
  // 数据层再挡一道：只有下单人能评分，避免绕过界面替对方点菜打分
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('member_id')
    .eq('id', input.orderId)
    .maybeSingle()
  if (orderError) fail(orderError, '校验订单归属')
  if (!order || order.member_id !== input.raterId) throw new Error('只能给自己点的订单打分')
  const dishName = input.dishName.trim().replace(/\s+/g, ' ')
  if (!dishName) throw new Error('菜名不能为空')
  const rating = Math.max(1, Math.min(5, Math.round(input.rating)))

  const { data, error } = await withTimeout(
    supabase
      .from('couple_dish_ratings')
      .upsert(
        {
          member_a: pair[0],
          member_b: pair[1],
          order_id: input.orderId,
          order_item_id: input.orderItemId,
          dish_name: dishName,
          rating,
          rater_id: input.raterId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'order_id,dish_name,rater_id' }
      )
      .select('id'),
    15_000,
    '提交菜品评分'
  )
  if (error) fail(error, '提交菜品评分')
  if (!data?.length) throw writeDeniedHint('提交评分')
}

/* ------------------------------ 常点榜取数（v2.2.0） ------------------------------
   order_items 没有 member_id，归属只能靠父订单先按 member_id 筛；
   所以必须「先取订单、再用 order_id 取明细」两步走，顺序反了就会串到别对情侣。 */

export type PairOrderRow = RankOrderRow
export type PairOrderItemRow = RankItemRow
export type PairRatingRow = RankRatingRow

/** 近 N 天本对的订单（不含已取消，取消的单会把「点了又取消」算成偏好） */
export async function listPairOrders(
  userA: string,
  userB: string,
  sinceIso: string,
  limit = 800
): Promise<PairOrderRow[]> {
  const pair = couplePair(userA, userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) return []
  // 管理员那一半没有成员记录（member_id 为空），交给 scopeMemberIds 一起取
  const { data, error } = await scopeMemberIds(
    supabase
      .from('orders')
      .select('id, meal_slot, status, created_at, member_id')
      .neq('status', 'cancelled')
      .gte('created_at', sinceIso),
    [pair[0], pair[1]]
  )
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载常点榜数据')
  }
  return (data ?? []) as PairOrderRow[]
}

/** 按 order_id 批量取明细：80 个一片，否则 PostgREST 会因为 URL 过长直接 414 */
export async function listOrderItemsByOrderIds(orderIds: string[]): Promise<PairOrderItemRow[]> {
  if (!orderIds.length) return []
  const chunks: string[][] = []
  for (let i = 0; i < orderIds.length; i += 80) chunks.push(orderIds.slice(i, i + 80))

  const out: PairOrderItemRow[] = []
  for (const chunk of chunks) {
    const { data, error } = await supabase
      .from('order_items')
      .select('order_id, dish_id, dish_name, emoji, qty')
      .in('order_id', chunk)
    if (error) {
      if (isMissingTable(error)) return out
      fail(error, '加载订单明细')
    }
    out.push(...((data ?? []) as PairOrderItemRow[]))
  }
  return out
}

/* ------------------------------ 共建目标（v2.2.0） ------------------------------
   一个目标一行。写操作用 updated_at 当乐观锁：两人同时打卡时不静默覆盖，
   返回 false 让调用方重拉合并再试一次。 */

export interface CoupleGoalRow {
  id: string
  member_a: string
  member_b: string
  title: string
  kind: GoalKind
  emoji: string
  target: number | null
  current: number
  unit: string
  deadline: string | null
  checkins: string[]
  note: string
  status: GoalStatus
  created_by: string | null
  created_at: string
  updated_at: string
}

/** numeric 列经 PostgREST 回来可能是字符串，统一转数字；checkins 做一次归一化 */
function goalRow(raw: Record<string, unknown>): CoupleGoalRow {
  return {
    id: String(raw.id ?? ''),
    member_a: String(raw.member_a ?? ''),
    member_b: String(raw.member_b ?? ''),
    title: String(raw.title ?? ''),
    kind: (raw.kind as GoalKind) ?? 'custom',
    emoji: String(raw.emoji ?? '🎯'),
    target: raw.target === null || raw.target === undefined ? null : Number(raw.target),
    current: Number(raw.current ?? 0),
    unit: String(raw.unit ?? ''),
    deadline: (raw.deadline as string | null) ?? null,
    checkins: normalizeCheckins(raw.checkins),
    note: String(raw.note ?? ''),
    status: (raw.status as GoalStatus) ?? 'active',
    created_by: (raw.created_by as string | null) ?? null,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  }
}

export async function listCoupleGoals(userA: string, userB: string): Promise<CoupleGoalRow[]> {
  const pair = couplePair(userA, userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) return []
  const { data, error } = await supabase
    .from('couple_goals')
    .select('*')
    .eq('member_a', pair[0])
    .eq('member_b', pair[1])
    .order('created_at', { ascending: false })
    .limit(120)
  if (error) {
    if (isMissingTable(error)) return []
    fail(error, '加载共建目标')
  }
  return ((data ?? []) as Record<string, unknown>[]).map(goalRow)
}

export async function createCoupleGoal(input: {
  userA: string
  userB: string
  title: string
  kind: GoalKind
  emoji: string
  target: number | null
  unit: string
  deadline: string | null
  note: string
  createdBy: string | null
}): Promise<CoupleGoalRow> {
  const pair = couplePair(input.userA, input.userB)
  if (!pair[0] || !pair[1] || pair[0] === pair[1]) throw new Error('还没有绑定另一半，暂时不能建目标')
  const title = input.title.trim()
  if (!title) throw new Error('先给目标起个名字')

  const { data, error } = await withTimeout(
    supabase
      .from('couple_goals')
      .insert({
        member_a: pair[0],
        member_b: pair[1],
        title: title.slice(0, 40),
        kind: input.kind,
        emoji: input.emoji || '🎯',
        target: input.target,
        current: 0,
        unit: input.unit.slice(0, 8),
        deadline: input.deadline || null,
        note: input.note.slice(0, 300),
        created_by: input.createdBy,
      })
      .select('*')
      .single(),
    15_000,
    '新建目标'
  )
  if (error || !data) fail(error, '新建目标')
  return goalRow(data as Record<string, unknown>)
}

/**
 * 改目标（进度 / 打卡 / 标题 / 状态）。
 * 用 updated_at 做乐观锁：返回 false 表示对方刚好改过，调用方应重拉合并后再试。
 */
export async function patchCoupleGoal(
  id: string,
  patch: Partial<
    Pick<CoupleGoalRow, 'title' | 'current' | 'checkins' | 'target' | 'deadline' | 'note' | 'status' | 'emoji'>
  >,
  expectedUpdatedAt: string
): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase
      .from('couple_goals')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('updated_at', expectedUpdatedAt)
      .select('id'),
    15_000,
    '更新目标'
  )
  if (error) fail(error, '更新目标')
  return Boolean(data?.length)
}

export async function deleteCoupleGoal(id: string): Promise<void> {
  const { error } = await supabase.from('couple_goals').delete().eq('id', id)
  if (error) fail(error, '删除目标')
}
