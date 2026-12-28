import { useEffect, useState } from 'react'
import { checkAttempt, clearAttempts, emptyAttemptState, recordFailure, type AttemptState } from '../lib/attemptGuard'
import { APP_TITLE, configured, probeSupabase } from '../lib/supabase'
import { SESSION_IDLE_TIMEOUT, useSession } from '../store/session'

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
  const { enter, idleExpired, clearIdleExpired } = useSession()
  const [code, setCode] = useState('')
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
          ok = await enter(code)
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
    <div className="mx-auto flex min-h-screen max-w-md animate-page flex-col justify-center gap-4 px-6 py-10">
      <div className="text-center">
        <div className="animate-float text-5xl">🍱</div>
        <h1 className="mt-3 text-xl font-semibold text-brand-600">{APP_TITLE}</h1>
        {/* <p className="mt-1 text-sm text-slate-500">点菜下单 · 一日三餐记录</p> */}
      </div>

      <div className="card space-y-4">
        <div>
          {/* <label className="mb-1 block text-xs text-slate-500">邀请码</label> */}
          <input
            className="input"
            value={code}
            placeholder="输入你的邀请码"
            onChange={(e) => {
              setCode(e.target.value)
              setErr('')
              setProbe('')
            }}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
        </div>

        {idleNotice && (
          <div className="animate-fade rounded-xl bg-warn-50 p-2.5">
            <p className="text-xs leading-relaxed text-warn-700">⏱️ {idleNotice}</p>
          </div>
        )}

        {err && (
          <div className="animate-fade rounded-xl bg-danger-50 p-2.5">
            <p className="whitespace-pre-line text-xs leading-relaxed text-danger-600">{err}</p>
            <div className="mt-2 flex gap-2">
              <button className="btn-ghost px-2 py-1 text-2xs" disabled={probing || busy} onClick={() => void submit()}>
                重试
              </button>
              <button className="btn-ghost px-2 py-1 text-2xs" disabled={probing} onClick={() => void runProbe()}>
                {probing ? '自检中…' : '网络自检'}
              </button>
            </div>
          </div>
        )}

        {probe && <p className="animate-fade whitespace-pre-line text-2xs leading-relaxed text-slate-500">🔍 {probe}</p>}

        <button className="btn-primary w-full py-2.5" disabled={busy} onClick={submit}>
          {busy ? '进入中…' : '进 入'}
        </button>


        {!configured && (
          <p className="whitespace-pre-line rounded-xl bg-warn-50 p-2 text-2xs leading-relaxed text-warn-700">
            {import.meta.env.DEV
              ? '还没连上 Supabase：复制 .env.example 为 .env 并填入 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 后重启 npm run dev。'
              : '服务暂时不可用，请稍后再试。'}
          </p>
        )}
      </div>

      <p className="px-2 text-center text-2xs leading-relaxed text-slate-400">
        手机浏览器打开后，用「添加到主屏幕」即可像 APP 一样使用。
      </p>
    </div>
  )
}
