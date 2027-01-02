import { describe, expect, it } from 'vitest'
import { moduleFlagsIdentity, resolveModuleEnabled } from './moduleFlags'
import type { ModuleFlagRow } from './db'

const row = (key: string, member_id: string | null, enabled: boolean): ModuleFlagRow =>
  ({ key, member_id, enabled, updated_at: '2026-01-01T00:00:00Z' }) as ModuleFlagRow

describe('模块开关访问策略（与服务端同口径）', () => {
  const rows = [
    row('quiz', null, false),
    row('quiz', 'B', true),
    row('changelog', null, false),
  ]

  it('成员单独配置优先于全局默认', () => {
    expect(resolveModuleEnabled(rows, 'quiz', 'B')).toBe(true)
    expect(resolveModuleEnabled(rows, 'quiz', 'A')).toBe(false)
  })

  it('viewer=null 只匹配全局行', () => {
    expect(resolveModuleEnabled(rows, 'quiz', null)).toBe(false)
  })

  it('没有配置过的模块默认开放；空 rows 也按全部开放兜底', () => {
    expect(resolveModuleEnabled(rows, 'star2048', 'A')).toBe(true)
    expect(resolveModuleEnabled([], 'quiz', 'A')).toBe(true)
  })

  it('管理员恒不受开关限制', () => {
    expect(resolveModuleEnabled(rows, 'quiz', 'A', true)).toBe(true)
    expect(resolveModuleEnabled(rows, 'changelog', 'B', true)).toBe(true)
  })
})

describe('模块开关身份键', () => {
  it('未登录或 Auth 身份尚未就绪时不发起开关读取', () => {
    expect(moduleFlagsIdentity(false, true, false, 'A')).toBe('')
    expect(moduleFlagsIdentity(true, false, false, 'A')).toBe('')
  })

  it('不同成员与管理员身份互不共用配置', () => {
    expect(moduleFlagsIdentity(true, true, false, 'A')).not.toBe(moduleFlagsIdentity(true, true, false, 'B'))
    expect(moduleFlagsIdentity(true, true, true, null)).toBe('admin')
    expect(moduleFlagsIdentity(true, true, true, 'A')).toBe('admin')
  })
})
