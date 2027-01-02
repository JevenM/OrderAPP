import { beforeEach, describe, expect, it } from 'vitest'
import { ALL_MODULE_KEYS, COUPLE_MODULE_KEYS, DINING_MODULE_KEYS, isModuleNew, markModuleSeen } from './modules'
import { recentModules, touchModule } from './recentModules'

const store = new Map<string, string>()
const localStorageStub = {
  get length() { return store.size },
  key: (i: number) => [...store.keys()][i] ?? null,
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, String(v)) },
  removeItem: (k: string) => { store.delete(k) },
  clear: () => { store.clear() },
}

beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorageStub })
})

describe('模块 NEW 角标与最近使用', () => {
  it('新模块有角标，打开后角标消失并进入最近使用', () => {
    expect(isModuleNew('points')).toBe(true)
    expect(isModuleNew('love')).toBe(false) // 未登记 newIn 的老模块永远没有角标
    markModuleSeen('points')
    expect(isModuleNew('points')).toBe(false)
    expect(recentModules()).toEqual(['points'])
  })

  it('最近使用按最近打开置顶去重，最多保留 6 个', () => {
    for (const k of ['love', 'wish', 'chat', 'quiz', 'truth', 'board', 'mines']) touchModule(k)
    expect(recentModules()).toEqual(['mines', 'board', 'truth', 'quiz', 'chat', 'wish'])
    touchModule('truth')
    expect(recentModules()[0]).toBe('truth')
    expect(recentModules().filter((k) => k === 'truth')).toHaveLength(1)
  })

  it('已读标记被写成脏数据时不会导致角标永久卡住', () => {
    store.set('modules-seen-keys', 'null')
    expect(isModuleNew('points')).toBe(true)
    markModuleSeen('points')
    expect(isModuleNew('points')).toBe(false)

    store.set('modules-seen-keys', '{bad-json')
    expect(isModuleNew('goals')).toBe(true)
    markModuleSeen('goals')
    expect(isModuleNew('goals')).toBe(false)
  })
})

describe('干饭子模块开关登记', () => {
  it('四个干饭子标签在总清单中，但不进入互动入口白名单', () => {
    expect(DINING_MODULE_KEYS).toEqual(['diningOrder', 'diningMeals', 'diningFeed', 'diningOrders'])
    for (const key of DINING_MODULE_KEYS) {
      expect(ALL_MODULE_KEYS).toContain(key)
      expect(COUPLE_MODULE_KEYS).not.toContain(key)
    }
  })
})
