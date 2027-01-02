/**
 * 情侣位置可见性与「同在检测」会话的纯判定逻辑。
 * 不依赖 supabase / 浏览器环境，便于单测；类型与 db.ts 共用。
 */

export type TogetherState = 'idle' | 'pending' | 'accepted'

export interface PairLocationSettings {
  member_a: string
  member_b: string
  a_sees_b: boolean
  b_sees_a: boolean
  together_state: TogetherState
  together_requester: string | null
  together_expires_at: string | null
  together_updated_at: string
  /** 按需定位信号：查看方请求被查看方立即采一次点的时间戳（迁移 0066） */
  capture_requested_at?: string | null
}

/** 邀请 5 分钟内没人接受就自动作废；接受后会话 30 分钟有效 */
export const TOGETHER_REQUEST_TTL = 5 * 60_000
export const TOGETHER_SESSION_TTL = 30 * 60_000
/** 小于 1 公里视为「在一起」 */
export const TOGETHER_NEAR_METERS = 1_000

export type TogetherPhase = 'idle' | 'pending-mine' | 'pending-theirs' | 'accepted'

/** 当前查看者能看到的对方：member_a ↔ member_b，第三人一律无 */
export function partnerOf(pair: readonly [string, string], viewerId: string): string | null {
  const [a, b] = pair
  if (viewerId === a) return b
  if (viewerId === b) return a
  return null
}

/**
 * 单向可见判定：member_a 看 member_b 用 a_sees_b，member_b 看 member_a 用 b_sees_a。
 * 默认（没配置 / 第三人）一律不可见，避免误开轨迹。
 */
export function canViewPartnerTrack(cfg: Pick<PairLocationSettings, 'member_a' | 'member_b' | 'a_sees_b' | 'b_sees_a'> | null, viewerId: string): boolean {
  if (!cfg || !viewerId) return false
  if (viewerId === cfg.member_a) return cfg.a_sees_b
  if (viewerId === cfg.member_b) return cfg.b_sees_a
  return false
}

/**
 * 对方是否被授权查看「我」的轨迹。
 * 为 false 时「我」无需为轨迹采集获取位置（登录时 / 每小时间歇定位都可跳过），
 * 与「我能否看对方」(canViewPartnerTrack) 方向相反；同在检测不依赖此判定。
 */
export function canPartnerViewMyTrack(cfg: Pick<PairLocationSettings, 'member_a' | 'member_b' | 'a_sees_b' | 'b_sees_a'> | null, meId: string): boolean {
  if (!cfg || !meId) return false
  const partner = partnerOf([cfg.member_a, cfg.member_b], meId)
  return partner ? canViewPartnerTrack(cfg, partner) : false
}

/**
 * 登录轨迹自动/按需采集的唯一门控（LoginLocationCapture 使用）：
 * - 只有「对方被授权查看我的位置」（如 A 可见 B 时，门控只对 B 通过）才允许调用浏览器定位；
 * - 管理员代看视角、非 her 角色、缺少登录时间或配置串对一律不采。
 * 与 canViewPartnerTrack（我能否看对方）方向严格相反，两者不可混用。
 */
export function shouldCaptureForViewer(deps: {
  cfg: Pick<PairLocationSettings, 'member_a' | 'member_b' | 'a_sees_b' | 'b_sees_a'> | null
  meId: string | null
  partnerId: string | null
  role: string | null
  impersonating: boolean
  loginAt: number | null
}): boolean {
  const { cfg, meId, partnerId, role, impersonating, loginAt } = deps
  if (!cfg || !meId || !partnerId || role !== 'her' || impersonating || !loginAt) return false
  const [a, b] = meId < partnerId ? [meId, partnerId] : [partnerId, meId]
  if (cfg.member_a !== a || cfg.member_b !== b) return false
  return canPartnerViewMyTrack(cfg, meId)
}

/**
 * 多好友时优先选「已开启任一方向位置授权」的那对，避免好友列表第一个恰好不是情侣对，
 * 导致可见判定与写库的情侣对对不上；没有授权配置时退回第一个候选好友。
 */
export function pickAuthorizedPartner(
  memberId: string,
  candidateIds: readonly string[],
  settings: readonly PairLocationSettings[]
): string | null {
  if (!memberId || candidateIds.length === 0) return null
  const pairCfg = (id: string) => {
    const [a, b] = memberId < id ? [memberId, id] : [id, memberId]
    return settings.find((s) => s.member_a === a && s.member_b === b) ?? null
  }
  // 先挑「对方能看我」的对：它决定我是否必须采集位置；再挑「我能看对方」的对
  for (const id of candidateIds) {
    const cfg = pairCfg(id)
    if (cfg && canPartnerViewMyTrack(cfg, memberId)) return id
  }
  for (const id of candidateIds) {
    const cfg = pairCfg(id)
    if (cfg && canViewPartnerTrack(cfg, memberId)) return id
  }
  return candidateIds[0]
}

/** 会话是否已过期：idle 不算过期；时间解析失败按过期处理 */
export function isTogetherSessionExpired(cfg: PairLocationSettings | null, nowMs: number): boolean {
  if (!cfg || cfg.together_state === 'idle') return false
  if (!cfg.together_expires_at) return true
  const t = Date.parse(cfg.together_expires_at)
  return !Number.isFinite(t) || t <= nowMs
}

/** accepted 且未过期，才允许对外显示距离 */
export function isTogetherSessionActive(cfg: PairLocationSettings | null, nowMs: number): boolean {
  return Boolean(cfg && cfg.together_state === 'accepted' && !isTogetherSessionExpired(cfg, nowMs))
}

/** 顶栏按钮的五态归并；过期会话等同 idle */
export function resolveTogetherPhase(
  cfg: PairLocationSettings | null,
  viewerId: string,
  nowMs: number
): TogetherPhase {
  if (!cfg || cfg.together_state === 'idle' || isTogetherSessionExpired(cfg, nowMs)) return 'idle'
  if (cfg.together_state === 'accepted') return 'accepted'
  return cfg.together_requester === viewerId ? 'pending-mine' : 'pending-theirs'
}

/** 点红心时按库里的会话状态决定落 pending 还是 accepted；过期按 idle 处理 */
export function resolveJoinDecision(cfg: PairLocationSettings | null, nowMs: number): 'pending' | 'accepted' {
  if (!cfg || cfg.together_state === 'idle' || isTogetherSessionExpired(cfg, nowMs)) return 'pending'
  return 'accepted'
}
