import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { verifyLogin } from '../lib/db'
import { clearDedupeCache, invalidateDedupe } from '../lib/net'
import { supabase } from '../lib/supabase'
import type { Gender, Role } from '../lib/types'

const KEY = 'order-app-session-v2'
/** 邀请码只留在当前标签页会话，不随登录态写进 localStorage 长期留存 */
const CODE_KEY = 'order-app-session-code'
/** 仅存一个布尔偏好：勾选「记住此设备」时，闲置退出保留 Supabase Auth 会话，不存明文邀请码 */
const REMEMBER_KEY = 'order-app-remember-device'
export function rememberDevice(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1'
  } catch {
    return false
  }
}
function setRememberDevice(on: boolean): void {
  try {
    if (on) localStorage.setItem(REMEMBER_KEY, '1')
    else localStorage.removeItem(REMEMBER_KEY)
  } catch {
    // 隐私模式禁用 Storage 时忽略，本次登录仍照常可用
  }
}
/**
 * 最后一次操作的时间戳。单独存一个 key，不能并进 SessionState ——
 * 否则每记一次活动都要 setState，整棵组件树跟着重渲染。
 */
const ACTIVITY_KEY = 'order-app-session-active-at'

/**
 * 闲置多久就自动退出登录（毫秒）。改这一个常量即可，默认 60 分钟。
 * 手机落在桌上、或在公共设备上登录完忘了退，登录态不该一直挂着。
 *
 * 注意：本项目是「邀请码 + Supabase RPC 校验」，登录态只存在于浏览器 localStorage，
 * 并没有服务端会话，所以这个过期只能在前端判定。若要真正的服务端会话（别的设备也能
 * 感知、服务端可强制踢下线），需要引入会话表或改用 Supabase Auth。
 */
export const SESSION_IDLE_TIMEOUT = 60 * 60 * 1000
/** 活动时间的写入节流：鼠标动一下就写一次 localStorage 太浪费 */
const ACTIVITY_FLUSH_MS = 20_000
/** 多久检查一次有没有超时 */
const IDLE_CHECK_MS = 30_000

type SessionState = {
  code: string
  role: Role
  memberId: string | null
  memberName: string
  /** 当前查看的那个她的头像（登录后跟着一起记住，她本人也能看到自己的头像） */
  memberAvatar: string
  /** 性别：0053 之后才有；旧会话里是 undefined，读的时候一律当「未设置」 */
  memberGender?: Gender
  /** 刮刮乐概率档位（0056 之后才有）：跟随成员 ID，改昵称不影响 */
  scratchLuck?: 'high' | 'low'
  /**
   * 本次登录的时间戳（毫秒），刷新页面时保持不变。
   * 位置采集拿它当「一次登录 == 一个点」的标识：没有它就只能用随机 id，
   * 刷新一次就多一个假的「登录点」。
   */
  loginAt?: number
  /** 管理员切到某个成员视角为 true；与真实成员登录区分，避免代看误采集位置 */
  impersonating?: boolean
}

type SessionValue = {
  role: Role
  entered: boolean
  /** Auth 身份是否已校验/绑定完成：旧缓存登录态恢复期间为 false，避免提前按空身份读取数据 */
  authReady: boolean
  isAdmin: boolean
  memberId: string | null
  memberName: string
  memberAvatar: string
  /** null 表示未设置 */
  memberGender: Gender | null
  /** 刮刮乐出票概率档位；undefined 表示默认档 */
  scratchLuck?: 'high' | 'low'
  /** 本次登录时间戳；0 表示读不到（旧会话迁移中） */
  loginAt: number
  /** 登录用的邀请码（管理员 就是管理口令）：给别人加好友时用 */
  code: string
  /** 当前是否为管理员代看某个成员（不作为真实成员登录采集位置） */
  impersonating: boolean
  enter: (code: string, remember?: boolean) => Promise<boolean>
  /** 用已绑定的 Auth 会话恢复登录态（勾选记住此设备时免输邀请码） */
  resume: () => Promise<boolean>
  setViewMember: (m: { id: string; name: string; avatarUrl?: string | null; gender?: Gender | null; scratchLuck?: 'high' | 'low' | null } | null) => void
  /** 她自己换完头像后同步进登录态（不用重新登录就能看到） */
  setMyAvatar: (url: string | null) => void
  /** 她自己改完昵称后同步进登录态 */
  setMyName: (name: string) => void
  /** 她自己改完性别后同步进登录态 */
  setMyGender: (g: Gender | null) => void
  /** idle=true 表示闲置自动退出：若已勾选记住此设备则保留 Auth 会话，供下次免输进入 */
  logout: (idle?: boolean) => void
  /** 登录态是因为长时间未操作而被自动清掉的；登录页据此提示一次 */
  idleExpired: boolean
  clearIdleExpired: () => void
}

const SessionContext = createContext<SessionValue | null>(null)

/** 后端把未设置性别返回成空串，这里统一收敛成 undefined，避免把 '' 当成合法值写库 */
function normalizeGender(v?: string | null): Gender | undefined {
  return v === 'female' || v === 'male' || v === 'other' ? v : undefined
}

/** 刮刮乐档位只认 high/low，其他值（含旧会话的空串）一律当默认档 */
function normalizeLuck(v?: string | null): 'high' | 'low' | undefined {
  return v === 'high' || v === 'low' ? v : undefined
}

/**
 * 拿到一个可用的 Auth 会话：优先复用已持久化的匿名会话（快过期就先续期），没有才新建。
 *
 * 复用而不是每次登录都 signInAnonymously，一是避免匿名用户越积越多
 * （Supabase 的 MAU 按用户数算），二是省掉一次多余的网络往返。
 * 同一浏览器的同一个 auth_uid 重新绑到另一个邀请码是允许的：bind_app_identity
 * 走 ON CONFLICT DO UPDATE。
 */
async function ensureAuthSession(): Promise<void> {
  const { data } = await supabase.auth.getSession()
  let session = data.session

  // access token 60 秒内到期就先续期：bind_app_identity 与后续查询都靠 JWT，过期会 401
  if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
    const { data: refreshed, error } = await supabase.auth.refreshSession()
    session = error ? null : refreshed.session
  }
  if (session) return

  const { error } = await supabase.auth.signInAnonymously()
  if (error) {
    console.error('[登录] 安全会话建立失败', error.message)
    throw new Error('安全会话建立失败，请稍后重试')
  }
}

/** 邀请码只从 sessionStorage 读，兼容旧版 localStorage 会话里遗留的 code */
function readSessionCode(): string {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState | null>(() => {
    try {
      const raw = localStorage.getItem(KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as SessionState
      const merged = { ...parsed, code: readSessionCode() || parsed.code || '' }
      // 老版本没有 loginAt：补一个并写回，让位置采集有个稳定标识
      return merged.loginAt ? merged : { ...merged, loginAt: Date.now() }
    } catch {
      return null
    }
  })
  // 没有缓存登录态时无需等待；有缓存时等启动 effect 校验/补建 Auth 会话后再放行身份相关读取。
  const [authReady, setAuthReady] = useState(() => {
    try {
      return !localStorage.getItem(KEY)
    } catch {
      return true
    }
  })
  // 迁移 0052 之后所有请求都要带 Auth JWT，旧登录态如果拿不到会话就会被 RLS 拒绝。
  // 这里只做两件事：读不到会话时退出登录；读取出错（断网 / Storage 被禁）时保持现状，
  // 否则一次瞬时异常就会把人踢回登录页。
  //
  // 「读不到会话」还分两种情况：① 确实是新访客；② 老版本（persistSession:false 时期）
  // 留下的登录态，本地有邀请码但没有安全会话。对 ② 用邀请码静默补建一次，
  // 免得更新后被迫重新登录。
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession()
        if (!live || error) return
        if (data.session) return

        const raw = localStorage.getItem(KEY)
        const cached = raw ? (JSON.parse(raw) as SessionState) : null
        const code = readSessionCode() || cached?.code || ''
        if (!code) {
          setState(null)
          return
        }
        await ensureAuthSession()
        const { error: bindError } = await supabase.rpc('bind_app_identity', { p_code: code })
        if (bindError) throw bindError
      } catch {
        if (live) setState(null)
      } finally {
        if (live) setAuthReady(true)
      }
    })()
    return () => { live = false }
  }, [])

  useEffect(() => {
    // 存储可能因配额满 / Safari 隐私模式 / 系统禁用而抛错：
    // 会话存不进去不能影响登录和使用，失败时顺手清掉体积大的缓存兜底
    try {
      if (state) {
        const { code, ...rest } = state
        localStorage.setItem(KEY, JSON.stringify(rest))
        if (code) sessionStorage.setItem(CODE_KEY, code)
        else sessionStorage.removeItem(CODE_KEY)
      } else {
        localStorage.removeItem(KEY)
        sessionStorage.removeItem(CODE_KEY)
      }
    } catch {
      try {
        for (let i = 0; i < localStorage.length; ) {
          const k = localStorage.key(i)
          if (k && (k.startsWith('chat:') || k.startsWith('wishes:') || k.startsWith('draw-'))) localStorage.removeItem(k)
          else i += 1
        }
      } catch {
        // 清理也失败就只能放弃持久化，本次会话仍可正常使用
      }
    }
  }, [state])

  /** 登录态因长时间未操作被自动清掉时置 true，登录页据此提示一次 */
  const [idleExpired, setIdleExpired] = useState(false)
  const clearIdleExpired = useCallback(() => setIdleExpired(false), [])

  // 真实身份来自数据库端校验结果；不再通过前端 bundle 中的管理口令判断。
  const isAdmin = state?.role === 'me'

  const enter = useCallback(async (code: string, remember = false) => {
    const c = code.trim()
    if (!c) return false

    const verified = await verifyLogin(c)
    if (!verified) {
      console.error('[登录] verifyLogin RPC 不可用')
      throw new Error('登录服务暂不可用，请稍后重试')
    }
    if (!verified.ok) return false

    // 数据库级隔离要求请求带 Supabase Auth JWT：登录时建立（或复用）匿名会话并绑定身份。
    await ensureAuthSession()
    const { error: bindError } = await supabase.rpc('bind_app_identity', { p_code: c })
    if (bindError) {
      console.error('[登录] 身份绑定失败', bindError.message)
      throw new Error('登录校验失败，请稍后重试')
    }
    setRememberDevice(remember)
    setAuthReady(true)
    // 未登录阶段读到的空模块开关缓存必须作废，登录后由 ModuleFlagsProvider 强制重拉
    invalidateDedupe('moduleFlags')

    if (verified.role === 'me') {
      setState({ code: '', role: 'me', memberId: null, memberName: '', memberAvatar: '', loginAt: Date.now(), impersonating: false })
      return true
    }
    if (!verified.member_id) return false

    setState({
      code: c,
      impersonating: false,
      role: 'her',
      memberId: verified.member_id,
      memberName: verified.member_name ?? '',
      memberAvatar: verified.member_avatar ?? '',
      memberGender: normalizeGender(verified.member_gender),
      scratchLuck: normalizeLuck(verified.member_scratch_luck),
      loginAt: Date.now(),
    })
    return true
  }, [])

  /** 记住此设备：用服务端已绑定的 Auth 身份直接进入，客户端不保存明文邀请码 */
  const resume = useCallback(async () => {
    if (!rememberDevice()) return false
    try {
      const { data: auth, error: authError } = await supabase.auth.getSession()
      if (authError || !auth.session) return false
      const { data, error } = await supabase.rpc('resume_app_session')
      if (error) {
        console.warn('[会话恢复] 服务端不支持或调用失败', error.message)
        return false
      }
      const v = data as {
        ok?: boolean
        role?: Role
        member_id?: string
        member_name?: string
        member_avatar?: string
        member_gender?: string
        member_scratch_luck?: string
      } | null
      if (!v?.ok) return false
      setAuthReady(true)
      invalidateDedupe('moduleFlags')
      if (v.role === 'me') {
        setState({ code: '', role: 'me', memberId: null, memberName: '', memberAvatar: '', loginAt: Date.now(), impersonating: false })
        return true
      }
      if (!v.member_id) return false
      setState({
        code: '',
        impersonating: false,
        role: 'her',
        memberId: v.member_id,
        memberName: v.member_name ?? '',
        memberAvatar: v.member_avatar ?? '',
        memberGender: normalizeGender(v.member_gender),
        scratchLuck: normalizeLuck(v.member_scratch_luck),
        loginAt: Date.now(),
      })
      return true
    } catch (error) {
      console.warn('[会话恢复] 失败', error)
      return false
    }
  }, [])

  /** 「我」切换查看某个她；传 null 回到管理视图 */
  const setViewMember = useCallback((m: { id: string; name: string; avatarUrl?: string | null; gender?: Gender | null; scratchLuck?: 'high' | 'low' | null } | null) => {
    // 管理员代看时让 RLS 以该成员身份读数据；回到管理视图则清除模拟身份
    void (m
      ? supabase.rpc('set_app_impersonation', { p_member_id: m.id })
      : supabase.rpc('clear_app_impersonation')
    ).then(({ error }) => {
      if (error) console.warn('切换查看身份失败', error.message)
    })
    setState((s) =>
      s
        ? {
            ...s,
            impersonating: Boolean(m),
            role: m ? 'her' : 'me',
            memberId: m?.id ?? null,
            memberName: m?.name ?? '',
            memberAvatar: m?.avatarUrl ?? '',
            memberGender: m?.gender ?? undefined,
            scratchLuck: normalizeLuck(m?.scratchLuck),
          }
        : s
    )
  }, [])

  /** 她自己换头像后立刻生效（省得重新登录） */
  const setMyAvatar = useCallback((url: string | null) => {
    setState((s) => (s ? { ...s, memberAvatar: url ?? '' } : s))
  }, [])

  /** 她自己改昵称后立刻生效 */
  const setMyName = useCallback((name: string) => {
    setState((s) => (s ? { ...s, memberName: name } : s))
  }, [])

  /** 她自己改性别后立刻生效 */
  const setMyGender = useCallback((g: Gender | null) => {
    setState((s) => (s ? { ...s, memberGender: g ?? undefined } : s))
  }, [])

  const logout = useCallback((idle = false) => {
    // 闲置自动退出且勾选了「记住此设备」时保留 Auth 会话，下次免输邀请码直接进入；
    // 手动退出则一并撤销 Auth 会话和记住偏好
    const keepAuth = idle && rememberDevice()
    try {
      localStorage.removeItem(ACTIVITY_KEY)
      localStorage.removeItem(KEY)
      sessionStorage.removeItem(CODE_KEY)
      if (!keepAuth) localStorage.removeItem(REMEMBER_KEY)
      // 只清登录防爆破计数；modules-recent / modules-seen-keys 是设备级 UI 偏好，
      // 闲置超时自动退出后必须保留，否则「最近使用」会消失、已读 NEW 角标会复活
      localStorage.removeItem('login-attempt-state')
      sessionStorage.removeItem('login-attempt-state')
    } catch {
      // 存储不可用时忽略，退出登录本身不受影响
    }
    // 登出时清除互动缓存（留言、心愿、题库草稿、棋局快照等）；账号私密内容不跨会话留存
    for (const storage of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < storage.length; ) {
          const k = storage.key(i)
          if (k?.startsWith('couple-')) storage.removeItem(k)
          else i += 1
        }
      } catch {
        // Safari 隐私模式可能禁用 Storage；不影响退出登录
      }
    }
    // 清掉请求去重缓存，避免上一位用户的响应在切换账号后被复用
    clearDedupeCache()
    setAuthReady(true)
    setState(null)
    void (async () => {
      try {
        await supabase.rpc('clear_app_impersonation')
      } catch {
        // 退出登录时清理模拟身份失败不影响本地登出
      }
      if (!keepAuth) await supabase.auth.signOut().catch(() => {})
    })()
  }, [])

  // 闲置自动退出：记住最后一次操作时间，超过 SESSION_IDLE_TIMEOUT 没动静就清掉登录态。
  // 依赖用 loggedIn 而不是 state —— 否则改个昵称、换个头像都要重建一遍监听。
  const loggedIn = state != null
  useEffect(() => {
    if (!loggedIn) return

    const readLast = () => {
      try {
        return Number(localStorage.getItem(ACTIVITY_KEY)) || 0
      } catch {
        return 0
      }
    }
    const touch = () => {
      try {
        localStorage.setItem(ACTIVITY_KEY, String(Date.now()))
      } catch {
        // 存不进去就退化成「每次检查都算活跃」：宁可不退出，也不误伤用户
      }
    }

    // 刚登录或存储被清过：记为活跃，免得刷新一下就被踢出去
    if (!readLast()) touch()

    let flushed = 0
    const onActivity = () => {
      const now = Date.now()
      if (now - flushed < ACTIVITY_FLUSH_MS) return
      flushed = now
      touch()
    }
    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    for (const e of events) window.addEventListener(e, onActivity, { passive: true })

    const check = () => {
      const last = readLast()
      if (!last) {
        touch()
        return
      }
      if (Date.now() - last < SESSION_IDLE_TIMEOUT) return
      try {
        localStorage.removeItem(ACTIVITY_KEY)
      } catch {
        // 清不掉也不影响退出
      }
      setIdleExpired(true)
      logout(true)
    }
    const timer = window.setInterval(check, IDLE_CHECK_MS)
    // 切回前台立刻查一次：切走或息屏的那段时间不算「操作」
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      for (const e of events) window.removeEventListener(e, onActivity)
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(timer)
    }
  }, [loggedIn, logout])

  const value = useMemo<SessionValue>(
    () => ({
      idleExpired,
      clearIdleExpired,
      role: state?.role ?? 'her',
      entered: state != null,
      authReady,
      isAdmin,
      memberId: state?.memberId ?? null,
      memberName: state?.memberName ?? '',
      memberAvatar: state?.memberAvatar ?? '',
      memberGender: state?.memberGender ?? null,
      scratchLuck: state?.scratchLuck,
      loginAt: state?.loginAt ?? 0,
      code: state?.code ?? '',
      impersonating: state?.impersonating ?? false,
      enter,
      resume,
      setViewMember,
      setMyAvatar,
      setMyName,
      setMyGender,
      logout,
    }),
    [state, authReady, isAdmin, enter, resume, setViewMember, setMyAvatar, setMyName, setMyGender, logout, idleExpired, clearIdleExpired]  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession 必须在 SessionProvider 内使用')
  return ctx
}
