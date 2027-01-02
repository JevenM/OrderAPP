import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
const cssVars = new Map<string, string>()
let darkOn = false

beforeEach(() => {
  vi.resetModules()
  store.clear()
  cssVars.clear()
  darkOn = false
  store.set('app-theme', 'mint')
  store.set('app-dark', '1')
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
  })
  vi.stubGlobal('document', {
    documentElement: {
      style: { setProperty: (k: string, v: string) => { cssVars.set(k, v) } },
      classList: { toggle: (_cls: string, on: boolean) => { darkOn = on } },
    },
  })
})

describe('皮肤启动引导', () => {
  it('模块求值即应用本地保存的绿色皮肤与深色模式，早于首帧', async () => {
    const themes = await import('./themes')
    expect(cssVars.get('--brand-500')).toBe('16 185 129')
    expect(darkOn).toBe(true)
    expect(themes.readThemeId()).toBe('mint')
  })

  it('切换主题后写入新变量并回写本地偏好', async () => {
    const { applyTheme } = await import('./themes')
    applyTheme('sakura')
    expect(cssVars.get('--brand-500')).toBe('244 63 112')
    expect(store.get('app-theme')).toBe('sakura')
  })
})
