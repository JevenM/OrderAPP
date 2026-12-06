/** 纯计算：连续失败多久后临时锁定，防止邀请码被暴力试。 */

export interface AttemptState {
  /** 窗口内失败次数 */
  count: number
  /** 窗口起点 */
  firstAt: number
  /** 锁定截止时间戳，0 表示未锁 */
  blockedUntil: number
}

export interface AttemptPolicy {
  /** 统计窗口，默认 10 分钟 */
  windowMs: number
  /** 窗口内允许的最大失败次数 */
  maxFailures: number
  /** 超限后锁定时间，默认 1 分钟 */
  lockMs: number
}

export const DEFAULT_POLICY: AttemptPolicy = {
  windowMs: 10 * 60_000,
  maxFailures: 5,
  lockMs: 60_000,
}

export const emptyAttemptState = (): AttemptState => ({ count: 0, firstAt: 0, blockedUntil: 0 })

/** 判断此刻能否尝试；返回更新后的状态（窗口过期会自然清零） */
export function checkAttempt(
  state: AttemptState,
  now: number,
  policy: AttemptPolicy = DEFAULT_POLICY
): { allowed: boolean; next: AttemptState; waitMs: number } {
  if (state.blockedUntil > now) {
    return { allowed: false, next: state, waitMs: state.blockedUntil - now }
  }
  const expired = !state.firstAt || now - state.firstAt >= policy.windowMs
  const next = expired ? emptyAttemptState() : { ...state, blockedUntil: 0 }
  return { allowed: true, next, waitMs: 0 }
}

/** 记录一次失败；达到上限后进入锁定 */
export function recordFailure(
  state: AttemptState,
  now: number,
  policy: AttemptPolicy = DEFAULT_POLICY
): AttemptState {
  const { next } = checkAttempt(state, now, policy)
  const firstAt = next.firstAt || now
  const count = next.count + 1
  const blockedUntil = count >= policy.maxFailures ? now + policy.lockMs : 0
  return { count, firstAt, blockedUntil }
}

/** 登录成功后清空计数 */
export function clearAttempts(): AttemptState {
  return emptyAttemptState()
}
