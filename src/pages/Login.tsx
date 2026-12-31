import { useEffect, useState } from 'react'
import { checkAttempt, clearAttempts, emptyAttemptState, recordFailure, type AttemptState } from '../lib/attemptGuard'
import { APP_TITLE, configured, probeSupabase } from '../lib/supabase'
import { SESSION_IDLE_TIMEOUT, rememberDevice, useSession } from '../store/session'

const ATTEMPT_KEY = 'login-attempt-state'
function readAttempts(): AttemptState {
  try {
    const raw = localStorage.getItem(ATTEMPT_KEY)
    return raw ? (JSON.parse(raw) as AttemptState) : emptyAttemptState()
  } catch {
    return emptyAttemptState()
  }
}
function writeAttempts(state: AttemptState): void {
  try { localStorage.setItem(ATTEMPT_KEY, JSON.stringify(state)) } catch { /* 无痕模式忽略 */ }
}

export default function Login() {
  const { enter, resume, idleExpired, clearIdleExpired } = useSession()
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [remember, setRemember] = useState(false)
  const [resuming, setResuming] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  /** 出错时才做的连通性自检：把「连不上」说清楚 */
  const [probe, setProbe] = useState<string>('')
  const [probing, setProbing] = useState(false)
  /** 因长时间未操作被自动退出登录时，进来提示一次（读完就清掉标记，避免以后误提示） */
  const [idleNotice, setIdleNotice] = useState('')
  useEffect(() => {
    if (!idleExpired) return
    setIdleNotice(`超过 ${Math.round(SESSION_IDLE_TIMEOUT / 60_000)} 分钟没有操作，已自动退出登录`)
    clearIdleExpired()
  }, [idleExpired, clearIdleExpired])

  // 勾选「记住此设备」且闲置退出后：用服务端会话静默恢复，无需再手输邀请码
  useEffect(() => {
    if (!rememberDevice()) return
    let live = true
    setResuming(true)
    void resume().finally(() => {
      if (live) setResuming(false)
    })
    return () => { live = false }
  }, [resume])

  const runProbe = async () => {
    setProbing(true)
    setProbe('正在自检…')
    try {
      const r = await probeSupabase()
      setProbe(r.detail)
    } finally {
      setProbing(false)
    }
  }

  const submit = async () => {
    if (busy) return
    const gate = checkAttempt(readAttempts(), Date.now())
    if (!gate.allowed) {
      setErr(`尝试次数太多，请 ${Math.ceil(gate.waitMs / 1000)} 秒后再试～`)
      return
    }
    writeAttempts(gate.next)
    setBusy(true)
    setErr('')
    setProbe('')
    try {
      // 登录是 REST 请求，跟实时通道是否可用无关；手机弱网偶发抖动最多试 4 次
      let ok = false
      let lastErr: unknown
      for (let i = 0; i < 4; i += 1) {
        try {
          ok = await enter(code, remember)
          break
        } catch (e) {
          lastErr = e
          const msg = (e as Error).message || ''
          // 邀请码错误、Supabase 配置缺失这类确定性问题就别再重试了
          if (/邀请码|连不上 Supabase 配置/.test(msg)) throw e
          if (i < 3) await new Promise((r) => window.setTimeout(r, 800 + i * 1000))
        }
      }
      if (ok) {
        writeAttempts(clearAttempts())
      } else {
        writeAttempts(recordFailure(gate.next, Date.now()))
        if (!lastErr) {
          setErr('邀请码不对哦，请向管理员要正确的邀请码～')
        } else {
          setErr((lastErr as Error).message || '网络不太好，已自动重试 3 次还是失败')
        }
      }
    } catch (e) {
      writeAttempts(recordFailure(gate.next, Date.now()))
      const msg = (e as Error).message || '网络不太好，稍后再试～'
      setErr(msg)
      // 网络类错误顺手跑一次自检，给出更具体的排查方向
      if (/连不上|Failed to fetch|超时|网络|没有读到|频繁/.test(msg)) void runProbe()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative mx-auto flex min-h-screen w-full max-w-md animate-page flex-col justify-center overflow-hidden px-5 py-10">
      {/* 柔和背景光晕，让登录页有层次但不喧宾夺主 */}
      <div
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full opacity-35 blur-3xl"
        style={{ background: 'radial-gradient(circle, rgb(var(--brand-500) / 0.55), transparent 70%)' }}
        aria-hidden
      />

      <div className="relative space-y-6">
        {/* 品牌区：图标徽章 + 标题 + 细分割线 */}
        <div className="flex flex-col items-center text-center">
          <div className="animate-float grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-rose-400 text-3xl shadow-lg shadow-brand-500/30 ring-1 ring-white/40">
            <span aria-hidden>🍱</span>
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-800 dark:text-slate-100">{APP_TITLE}</h1>
          <div className="mt-2 h-0.5 w-10 rounded-full bg-gradient-to-r from-brand-400 to-rose-400" aria-hidden />
        </div>

        <div className="card space-y-4 p-6 shadow-[0_18px_48px_-24px_rgb(var(--brand-500)/0.35)] sm:p-7">
          {/* 邀请码输入框：左侧密钥图标 + 右侧严格垂直居中的显示/隐藏切换 */}
          <div>
            <label htmlFor="invite-code" className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
              邀请码
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden>
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="7.2" cy="7.2" r="3.2" />
                  <path d="M9.6 9.6l6.2 6.2M13.4 13.4l1.6-1.6M15 15l1.6-1.6" />
                </svg>
              </span>
              <input
                id="invite-code"
                className="input h-11 pl-10 pr-16 text-sm transition-shadow focus:ring-2 focus:ring-brand-200/70 dark:focus:ring-brand-500/30"
                type={showCode ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={code}
                placeholder="输入你的邀请码"
                onChange={(e) => {
                  setCode(e.target.value)
                  setErr('')
                  setProbe('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
              />
              <button
                type="button"
                className="absolute right-1.5 top-1/2 flex h-8 -translate-y-1/2 items-center rounded-lg px-2.5 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-600 dark:hover:bg-slate-700/60 dark:hover:text-brand-300"
                onClick={() => setShowCode((v) => !v)}
                aria-label={showCode ? '隐藏邀请码' : '显示邀请码'}
              >
                {showCode ? '隐藏' : '显示'}
              </button>
            </div>

            <label className="mt-3 flex cursor-pointer select-none items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 cursor-pointer rounded accent-rose-500"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              记住此设备（闲置退出后免输）
            </label>
          </div>

          {idleNotice && (
            <div className="animate-fade rounded-xl border border-warn-200/70 bg-warn-50 px-3 py-2.5 dark:bg-warn-500/10">
              <p className="text-xs leading-relaxed text-warn-700 dark:text-warn-300">⏱️ {idleNotice}</p>
            </div>
          )}

          {err && (
            <div className="animate-fade rounded-xl border border-danger-200/70 bg-danger-50 px-3 py-2.5 dark:bg-danger-500/10">
              <p className="whitespace-pre-line text-xs leading-relaxed text-danger-600 dark:text-danger-300">{err}</p>
              <div className="mt-2 flex gap-2">
                <button className="btn-ghost px-2.5 py-1 text-2xs" disabled={probing || busy} onClick={() => void submit()}>
                  重试
                </button>
                <button className="btn-ghost px-2.5 py-1 text-2xs" disabled={probing} onClick={() => void runProbe()}>
                  {probing ? '自检中…' : '网络自检'}
                </button>
              </div>
            </div>
          )}

          {probe && (
            <p className="animate-fade whitespace-pre-line rounded-xl bg-slate-50 px-3 py-2 text-2xs leading-relaxed text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
              🔍 {probe}
            </p>
          )}

          <button
            className="btn-primary h-11 w-full text-sm font-semibold tracking-wider shadow-sm shadow-brand-500/25"
            disabled={busy || resuming}
            onClick={submit}
          >
            {busy || resuming && (
              <span
                className="mr-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white align-[-2px]"
                aria-hidden
              />
            )}
            {busy || resuming ? '进入中…' : '进 入'}
          </button>

          {!configured && (
            <p className="whitespace-pre-line rounded-xl bg-warn-50 px-3 py-2 text-2xs leading-relaxed text-warn-700 dark:bg-warn-500/10 dark:text-warn-300">
              {import.meta.env.DEV
                ? '还没连上 Supabase：复制 .env.example 为 .env 并填入 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 后重启 npm run dev。'
                : '服务暂时不可用，请稍后再试。'}
            </p>
          )}
        </div>

        <p className="px-2 text-center text-2xs leading-relaxed text-slate-400 dark:text-slate-500">
          手机浏览器打开后，用「添加到主屏幕」即可像 APP 一样使用。
        </p>
      </div>
    </div>
  )
}
