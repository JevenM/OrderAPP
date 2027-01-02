import { useState } from 'react'
import { useConfirm } from '../components/Modal'
import { useToast } from '../components/Toast'
import { requestNotifyPermission } from '../lib/notify'
import { applyDark, applyTheme, readDark, readThemeId, THEMES, themeGradient } from '../lib/themes'
import { SESSION_IDLE_TIMEOUT, useSession } from '../store/session'

/** 个人偏好设置页（所有登录用户可用）：皮肤与深色模式按设备保存在本地，各人选各的，管理员不统一指定；位置可见管理卡片仅管理员可见 */
export default function SettingsPage() {
  const { logout, role } = useSession()
  const isAdmin = role === 'me'
  const toast = useToast()
  const confirm = useConfirm()
  const [themeId, setThemeId] = useState(readThemeId)
  const [dark, setDark] = useState(readDark)
  const [permission, setPermission] = useState<string>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission
  )

  const chooseTheme = (id: string) => {
    applyTheme(id)
    setThemeId(id)
  }
  const toggleDark = (on: boolean) => {
    applyDark(on)
    setDark(on)
  }
  const enableNotify = async () => {
    const p = await requestNotifyPermission()
    setPermission(p)
    toast.show(p === 'granted' ? '通知已开启 🔔' : '未获得通知权限，可在浏览器设置中开启', p === 'granted' ? 'ok' : 'err')
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <section className="card space-y-3">
        <div>
          <h2 className="font-semibold">🎨 外观</h2>
          <p className="mt-0.5 text-xs text-slate-400">换肤和明暗模式会记住你的选择</p>
        </div>
        <div className="grid grid-cols-5 gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              onClick={() => chooseTheme(t.id)}
              className={`h-10 rounded-xl transition ${themeId === t.id ? 'ring-2 ring-brand-500 ring-offset-2' : 'active:scale-95'}`}
              style={{ background: themeGradient(t) }}
            >
              <span className="text-lg">{t.emoji}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-muted px-3 py-2.5 text-sm">
          <span>深色模式</span>
          <input
            type="checkbox"
            checked={dark}
            onChange={(e) => toggleDark(e.target.checked)}
            className="h-5 w-5 accent-brand-500"
          />
        </label>
      </section>

      <section className="card space-y-3">
        <div>
          <h2 className="font-semibold">🔔 通知</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            当前状态：{permission === 'granted' ? '已授权' : permission === 'denied' ? '已拒绝' : '未授权'}
          </p>
        </div>
        <button type="button" className="btn-ghost w-full" onClick={() => void enableNotify()}>
          开启浏览器通知
        </button>
        <p className="text-2xs leading-relaxed text-slate-400">
          iPhone 需要先「添加到主屏幕」，再从桌面打开才能授权通知。
        </p>
      </section>

      {isAdmin && (
        <section className="card space-y-3">
          <div>
            <h2 className="font-semibold">🔒 位置与轨迹（仅管理员）</h2>
            <p className="mt-0.5 text-xs text-slate-400">按情侣对设置单向可见，只有被授权方能看到对方的轨迹</p>
          </div>
          <a className="btn-ghost block w-full text-center" href="#/admin/location-visibility">
            管理位置可见设置
          </a>
        </section>
      )}

      <section className="card space-y-3">
        <div>
          <h2 className="font-semibold">👤 账号</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            长时间无操作会在 {Math.round(SESSION_IDLE_TIMEOUT / 60_000)} 分钟后自动退出
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost w-full text-danger-600"
          onClick={() => void (async () => {
            if (!(await confirm('确定退出登录吗？'))) return
            logout()
          })()}
        >
          退出登录
        </button>
      </section>
    </div>
  )
}
