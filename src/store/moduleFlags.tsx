import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { listModuleFlags, saveModuleFlag, deleteModuleFlag, type ModuleFlagRow } from '../lib/db'
import { type ModuleKey } from '../lib/modules'
import { POLL, useRealtime } from '../lib/realtime'
import { useSession } from './session'
import { moduleFlagsIdentity, resolveModuleEnabled } from '../lib/moduleFlags'

type FlagsValue = {
  /** 原始开关行（全局 + 成员单独配置），管理页直接用 */
  rows: ModuleFlagRow[]
  loading: boolean
  /** 当前身份的首次配置是否已到位（失败也算到位，保留「全部开放」兜底，避免锁死应用） */
  initialized: boolean
  /** 某个成员（null = 全局视角）对某模块的最终可用性：成员配置 > 全局配置 > 默认开放 */
  isEnabled: (key: ModuleKey, memberId?: string | null) => boolean
  /** 管理员保存开关 */
  save: (key: ModuleKey, enabled: boolean, memberId?: string | null) => Promise<void>
  /** 管理员清除某成员的单独配置，回落到全局 */
  clearForMember: (key: ModuleKey, memberId: string) => Promise<void>
  reload: (force?: boolean) => Promise<void>
}

const FlagsContext = createContext<FlagsValue>({
  rows: [],
  loading: true,
  initialized: true,
  isEnabled: () => true,
  save: async () => {},
  clearForMember: async () => {},
  reload: async () => {},
})

/**
 * 模块开关：管理员控制普通用户登录后能看到 / 用到哪些模块。
 * 管理员自己不受开关限制（否则一旦关掉自己就进不去管理页了）。
 */
export function ModuleFlagsProvider({ children }: { children: ReactNode }) {
  const { memberId, isAdmin, entered, authReady } = useSession()
  const [rows, setRows] = useState<ModuleFlagRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadedIdentity, setLoadedIdentity] = useState<string | null>(null)

  const identity = moduleFlagsIdentity(entered, authReady, isAdmin, memberId)
  const identityRef = useRef(identity)
  identityRef.current = identity
  const requestIdRef = useRef(0)
  const debounceRef = useRef<number | null>(null)

  const runReload = useCallback(async (force: boolean, background: boolean) => {
    const targetIdentity = identityRef.current
    if (!targetIdentity) return
    const requestId = ++requestIdRef.current
    if (!background) setLoading(true)
    try {
      const nextRows = await listModuleFlags(force)
      // 身份切换或更新的请求已发出时，丢弃这次过期结果，避免旧快照覆盖新配置。
      if (requestId !== requestIdRef.current || identityRef.current !== targetIdentity) return
      setRows(nextRows)
      setLoadedIdentity(targetIdentity)
    } catch {
      if (requestId !== requestIdRef.current || identityRef.current !== targetIdentity) return
      // 当前身份读取失败：清掉旧身份配置，按既定策略回退为全部开放，避免沿用别人的开关。
      setRows([])
      setLoadedIdentity(targetIdentity)
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [])

  const scheduleRealtimeReload = useCallback(() => {
    if (!identityRef.current) return
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current)
    // 管理员批量改开关会连续触发多个实时事件，合并成一次强制读取。
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null
      void runReload(true, true)
    }, 300)
  }, [runReload])

  // 身份（含未登录 / Auth 未就绪 / 切换账号 / 切换成员视角）变化时先清空旧配置，再等待身份就绪后加载。
  useEffect(() => {
    requestIdRef.current += 1
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    setLoadedIdentity(null)
    setRows([])
    if (!identity) {
      setLoading(false)
      return
    }
    setLoading(true)
    void runReload(true, false)
    return () => {
      requestIdRef.current += 1
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current)
        debounceRef.current = null
      }
    }
  }, [identity, runReload])

  useRealtime('module-flags', [{ table: 'app_module_flags', on: scheduleRealtimeReload }], {
    enabled: Boolean(identity),
    pollMs: POLL.cool,
    // 轮询只作离线兜底，不翻转页面级 loading，也不抢先作废正在进行的请求。
    onPoll: () => void runReload(false, true),
  })

  const isEnabled = useCallback(
    (key: ModuleKey, viewer: string | null = memberId) => resolveModuleEnabled(rows, key, viewer, isAdmin),
    [rows, memberId, isAdmin]
  )

  const save = useCallback(async (key: ModuleKey, enabled: boolean, target: string | null = null) => {
    await saveModuleFlag(key, enabled, target)
    // 本地保存成功后让更早发出的刷新失效，避免旧快照把刚保存的开关盖回去。
    requestIdRef.current += 1
    setLoading(false)
    setRows((prev) => {
      const next = prev.filter((row) => !(row.key === key && row.member_id === target))
      return [...next, { key, member_id: target, enabled, updated_at: new Date().toISOString() }]
    })
  }, [])

  const clearForMember = useCallback(async (key: ModuleKey, target: string) => {
    await deleteModuleFlag(key, target)
    requestIdRef.current += 1
    setLoading(false)
    setRows((prev) => prev.filter((row) => !(row.key === key && row.member_id === target)))
  }, [])

  const reload = useCallback((force = false) => runReload(force, false), [runReload])

  const initialized = Boolean(identity && loadedIdentity === identity)
  const value = useMemo<FlagsValue>(
    () => ({ rows, loading, initialized, isEnabled, save, clearForMember, reload }),
    [rows, loading, initialized, isEnabled, save, clearForMember, reload]
  )

  return <FlagsContext.Provider value={value}>{children}</FlagsContext.Provider>
}

export function useModuleFlags(): FlagsValue {
  return useContext(FlagsContext)
}
