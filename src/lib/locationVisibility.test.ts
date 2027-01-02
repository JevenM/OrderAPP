import { describe, expect, it } from 'vitest'
import {
  canPartnerViewMyTrack,
  shouldCaptureForViewer,
  canViewPartnerTrack,
  isTogetherSessionActive,
  isTogetherSessionExpired,
  partnerOf,
  pickAuthorizedPartner,
  resolveJoinDecision,
  resolveTogetherPhase,
  TOGETHER_NEAR_METERS,
  TOGETHER_REQUEST_TTL,
  TOGETHER_SESSION_TTL,
  type PairLocationSettings,
} from './locationVisibility'

/** 用本地时间构造 ISO，避免 UTC+8 跨天漂移 */
const iso = (day: string, hour = 10): string => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d, hour).toISOString()
}

const cfg = (patch: Partial<PairLocationSettings> = {}): PairLocationSettings => ({
  member_a: 'A',
  member_b: 'B',
  a_sees_b: false,
  b_sees_a: false,
  together_state: 'idle',
  together_requester: null,
  together_expires_at: null,
  together_updated_at: iso('2026-12-05'),
  ...patch,
})

describe('情侣位置可见性', () => {
  it('TTL 与距离阈值在合理范围', () => {
    expect(TOGETHER_REQUEST_TTL).toBe(5 * 60_000)
    expect(TOGETHER_SESSION_TTL).toBe(30 * 60_000)
    expect(TOGETHER_NEAR_METERS).toBe(1_000)
  })

  it('两个方向独立：a_sees_b 只让 A 看 B', () => {
    const settings = cfg({ a_sees_b: true })
    expect(canViewPartnerTrack(settings, 'A')).toBe(true)
    expect(canViewPartnerTrack(settings, 'B')).toBe(false)
    expect(canViewPartnerTrack(settings, 'C')).toBe(false)
  })

  it('反向开启只让 B 看 A', () => {
    const settings = cfg({ b_sees_a: true })
    expect(canViewPartnerTrack(settings, 'A')).toBe(false)
    expect(canViewPartnerTrack(settings, 'B')).toBe(true)
  })

  it('没配置 / 没登录时不开放', () => {
    expect(canViewPartnerTrack(null, 'A')).toBe(false)
    expect(canViewPartnerTrack(cfg({ a_sees_b: true }), '')).toBe(false)
  })

  it('partnerOf 只认这对情侣中的另一方', () => {
    expect(partnerOf(['A', 'B'], 'A')).toBe('B')
    expect(partnerOf(['B', 'A'], 'B')).toBe('A')
    expect(partnerOf(['A', 'B'], 'C')).toBeNull()
  })

  it('按需采集判定看「对方能否看我」：仅开 A 看 B 时 A 跳过、B 采集', () => {
    const settings = cfg({ a_sees_b: true })
    expect(canPartnerViewMyTrack(settings, 'A')).toBe(false)
    expect(canPartnerViewMyTrack(settings, 'B')).toBe(true)
    expect(canPartnerViewMyTrack(cfg({ b_sees_a: true }), 'A')).toBe(true)
    expect(canPartnerViewMyTrack(cfg({ b_sees_a: true }), 'B')).toBe(false)
  })

  it('按需采集判定：双向开启都采集，双向关闭都不采集，无配置/第三人跳过', () => {
    expect(canPartnerViewMyTrack(cfg({ a_sees_b: true, b_sees_a: true }), 'A')).toBe(true)
    expect(canPartnerViewMyTrack(cfg({ a_sees_b: true, b_sees_a: true }), 'B')).toBe(true)
    expect(canPartnerViewMyTrack(cfg(), 'A')).toBe(false)
    expect(canPartnerViewMyTrack(cfg(), 'B')).toBe(false)
    expect(canPartnerViewMyTrack(null, 'A')).toBe(false)
    expect(canPartnerViewMyTrack(cfg({ a_sees_b: true, b_sees_a: true }), '')).toBe(false)
    expect(canPartnerViewMyTrack(cfg({ a_sees_b: true, b_sees_a: true }), 'C')).toBe(false)
  })
})

describe('同在检测会话阶段', () => {
  const now = new Date(2026, 11, 6, 0, 0, 0).getTime()

  it('过期判定：idle 不算过期，缺时间/解析失败算过期', () => {
    expect(isTogetherSessionExpired(cfg(), now)).toBe(false)
    expect(isTogetherSessionExpired(cfg({ together_state: 'pending' }), now)).toBe(true)
    expect(isTogetherSessionExpired(cfg({ together_state: 'accepted', together_expires_at: 'bad' }), now)).toBe(true)
    const expired = cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-05', 23) })
    expect(isTogetherSessionExpired(expired, now)).toBe(true)
    const live = cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-06', 1) })
    expect(isTogetherSessionExpired(live, now)).toBe(false)
  })

  it('只有 accepted 且未过期才算会话有效', () => {
    expect(isTogetherSessionActive(cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-06', 1) }), now)).toBe(true)
    expect(isTogetherSessionActive(cfg({ together_state: 'pending', together_expires_at: iso('2026-12-06', 1) }), now)).toBe(false)
    expect(isTogetherSessionActive(cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-05', 23) }), now)).toBe(false)
  })

  it('pending 区分发起方与接收方', () => {
    const pending = cfg({ together_state: 'pending', together_requester: 'A', together_expires_at: iso('2026-12-06', 1) })
    expect(resolveTogetherPhase(pending, 'A', now)).toBe('pending-mine')
    expect(resolveTogetherPhase(pending, 'B', now)).toBe('pending-theirs')
  })

  it('accepted 双方同阶段；idle / null / 过期回 idle', () => {
    const accepted = cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-06', 1) })
    expect(resolveTogetherPhase(accepted, 'A', now)).toBe('accepted')
    expect(resolveTogetherPhase(accepted, 'B', now)).toBe('accepted')
    expect(resolveTogetherPhase(cfg(), 'A', now)).toBe('idle')
    expect(resolveTogetherPhase(null, 'A', now)).toBe('idle')
    const expired = cfg({ together_state: 'pending', together_requester: 'A', together_expires_at: iso('2026-12-05', 23) })
    expect(resolveTogetherPhase(expired, 'B', now)).toBe('idle')
  })

  it('点红心按库里状态决定：有活动会话就接受，空闲或过期才重新发起', () => {
    expect(resolveJoinDecision(null, now)).toBe('pending')
    expect(resolveJoinDecision(cfg(), now)).toBe('pending')
    const pending = cfg({ together_state: 'pending', together_requester: 'A', together_expires_at: iso('2026-12-06', 1) })
    expect(resolveJoinDecision(pending, now)).toBe('accepted')
    const accepted = cfg({ together_state: 'accepted', together_expires_at: iso('2026-12-06', 1) })
    expect(resolveJoinDecision(accepted, now)).toBe('accepted')
    const expired = cfg({ together_state: 'pending', together_requester: 'A', together_expires_at: iso('2026-12-05', 23) })
    expect(resolveJoinDecision(expired, now)).toBe('pending')
  })

  it('多好友时优先选已授权情侣对，未配置时退回第一个候选', () => {
    // A 可见 B（B 需采集）；B 可见 C（B 不需要为 C 采集，但自己的轨迹页要看 C）
    const aSeesB = cfg({ member_a: 'A', member_b: 'B', a_sees_b: true })
    const bSeesC = cfg({ member_a: 'B', member_b: 'C', a_sees_b: true })
    expect(pickAuthorizedPartner('B', ['C', 'A'], [aSeesB, bSeesC])).toBe('A')
    expect(pickAuthorizedPartner('B', ['C', 'A'], [aSeesB])).toBe('A')
    expect(pickAuthorizedPartner('B', ['C', 'A'], [bSeesC])).toBe('C')
    expect(pickAuthorizedPartner('B', ['C', 'A'], [])).toBe('C')
    expect(pickAuthorizedPartner('B', [], [aSeesB])).toBeNull()
    expect(pickAuthorizedPartner('', ['C', 'A'], [aSeesB])).toBeNull()
  })
})

describe('按需采集门控：单向 A 可见 B 时只定位 B，A 不调用定位', () => {
  const oneWayAViewsB = cfg({ member_a: 'A', member_b: 'B', a_sees_b: true, b_sees_a: false })
  const base = { role: 'her', impersonating: false, loginAt: Date.now() }

  it('A（查看方）partnerCanViewMe 为 false，shouldCaptureForViewer 返回 false', () => {
    expect(canPartnerViewMyTrack(oneWayAViewsB, 'A')).toBe(false)
    expect(shouldCaptureForViewer({ ...base, cfg: oneWayAViewsB, meId: 'A', partnerId: 'B' })).toBe(false)
  })

  it('B（被查看方）shouldCaptureForViewer 返回 true，正常采集位置供 A 查看', () => {
    expect(canPartnerViewMyTrack(oneWayAViewsB, 'B')).toBe(true)
    expect(shouldCaptureForViewer({ ...base, cfg: oneWayAViewsB, meId: 'B', partnerId: 'A' })).toBe(true)
  })

  it('反向单向 B 可见 A 时则相反：只定位 A，B 不定位', () => {
    const reverse = cfg({ member_a: 'A', member_b: 'B', a_sees_b: false, b_sees_a: true })
    expect(shouldCaptureForViewer({ ...base, cfg: reverse, meId: 'A', partnerId: 'B' })).toBe(true)
    expect(shouldCaptureForViewer({ ...base, cfg: reverse, meId: 'B', partnerId: 'A' })).toBe(false)
  })

  it('双向都开时两人都采；全关或代看视角/配置串对一律不采', () => {
    const both = cfg({ member_a: 'A', member_b: 'B', a_sees_b: true, b_sees_a: true })
    expect(shouldCaptureForViewer({ ...base, cfg: both, meId: 'A', partnerId: 'B' })).toBe(true)
    expect(shouldCaptureForViewer({ ...base, cfg: null, meId: 'B', partnerId: 'A' })).toBe(false)
    expect(shouldCaptureForViewer({ ...base, impersonating: true, cfg: oneWayAViewsB, meId: 'B', partnerId: 'A' })).toBe(false)
    expect(shouldCaptureForViewer({ ...base, cfg: oneWayAViewsB, meId: 'A', partnerId: 'C' })).toBe(false)
  })
})
