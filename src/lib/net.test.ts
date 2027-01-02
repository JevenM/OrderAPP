import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDedupeCache, deduped, invalidateDedupe } from './net'

beforeEach(() => clearDedupeCache())

describe('请求去重缓存（模块开关空配置固化回归）', () => {
  it('空数组也会被缓存并在 TTL 内复用；invalidateDedupe 后能读到新配置', async () => {
    const fetcher = vi.fn(async () => [] as { key: string }[])
    expect(await deduped('moduleFlags', 8_000, fetcher)).toEqual([])
    expect(await deduped('moduleFlags', 8_000, fetcher)).toEqual([])
    expect(fetcher).toHaveBeenCalledTimes(1)

    invalidateDedupe('moduleFlags')
    const fresh = vi.fn(async () => [{ key: 'quiz' }])
    expect(await deduped('moduleFlags', 8_000, fresh)).toEqual([{ key: 'quiz' }])
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it('在飞 promise 复用，且只失效匹配前缀的键', async () => {
    const flags = vi.fn(async () => ['flags'])
    const settings = vi.fn(async () => ['settings'])
    await Promise.all([
      deduped('moduleFlags', 8_000, flags),
      deduped('moduleFlags', 8_000, flags),
      deduped('settings', 8_000, settings),
    ])
    expect(flags).toHaveBeenCalledTimes(1)
    invalidateDedupe('moduleFlags')
    expect(await deduped('settings', 8_000, settings)).toEqual(['settings'])
    expect(settings).toHaveBeenCalledTimes(1)
    expect(await deduped('moduleFlags', 8_000, flags)).toEqual(['flags'])
    expect(flags).toHaveBeenCalledTimes(2)
  })
})
