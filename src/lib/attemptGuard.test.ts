import { describe, expect, it } from 'vitest'
import { checkAttempt, clearAttempts, DEFAULT_POLICY, emptyAttemptState, recordFailure } from './attemptGuard'

describe('邀请码尝试限流', () => {
  it('前几次失败仍可尝试', () => {
    let s = emptyAttemptState()
    for (let i = 0; i < DEFAULT_POLICY.maxFailures - 1; i += 1) {
      s = recordFailure(s, 1000 + i * 1000)
      expect(checkAttempt(s, 1000 + i * 1000).allowed).toBe(true)
    }
  })

  it('达到上限后锁定，到期自动放行', () => {
    let s = emptyAttemptState()
    for (let i = 0; i < DEFAULT_POLICY.maxFailures; i += 1) s = recordFailure(s, 1000 + i * 1000)
    const locked = checkAttempt(s, 5000)
    expect(locked.allowed).toBe(false)
    expect(locked.waitMs).toBe(DEFAULT_POLICY.lockMs)
    expect(checkAttempt(s, 5000 + DEFAULT_POLICY.lockMs).allowed).toBe(true)
  })

  it('时间窗口过期后计数清零', () => {
    let s = recordFailure(emptyAttemptState(), 1000)
    s = checkAttempt(s, 1000 + DEFAULT_POLICY.windowMs + 1).next
    expect(s.count).toBe(0)
    expect(s.firstAt).toBe(0)
  })

  it('登录成功后清空', () => {
    expect(clearAttempts()).toEqual({ count: 0, firstAt: 0, blockedUntil: 0 })
  })
})
