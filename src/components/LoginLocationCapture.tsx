import { useEffect, useRef } from 'react'
import { insertLoginLocation } from '../lib/db'
import { buildEventKey, isValidCoordinate, localDateOf } from '../lib/loginLocation'
import { useFriends } from '../store/friends'
import { useSession } from '../store/session'

/**
 * 每次真实登录采一次当前位置，不渲染 UI。
 * 权限拒绝 / 超时 / 非安全上下文一律静默跳过，绝不阻断登录。
 * 管理员切到某个她的视角时 session.code 为空（见 store/session.tsx），据此排除代看误采集。
 */
export default function LoginLocationCapture() {
  const { memberId, role, code } = useSession()
  const { friends } = useFriends()
  const firedRef = useRef<string | null>(null)

  const partnerId = friends.find((f) => f.memberId !== '__admin__' && f.memberId !== memberId)?.memberId ?? null

  useEffect(() => {
    // 逐条打印跳过原因，方便排查「对方登录后轨迹页还是 0 个点」：
    // 管理员代看（code 为空）、好友未加载、非 HTTPS、定位被拒都会走不同分支。
    if (role !== 'her' || !code || !memberId || !partnerId) {
      console.debug('[登录定位] 跳过采集', { role, hasCode: Boolean(code), hasMember: Boolean(memberId), hasPartner: Boolean(partnerId) })
      return
    }
    const key = `${memberId}:${partnerId}`
    if (firedRef.current === key) return
    firedRef.current = key
    if (!window.isSecureContext || !navigator.geolocation) {
      console.debug('[登录定位] 环境不支持定位（需 HTTPS 或 localhost）')
      return
    }

    let cancelled = false
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (cancelled) return
          const { latitude, longitude, accuracy } = position.coords
          // timestamp 在 Position 上而不是 coords 上；缺失或异常时用当前时间兜底
          const at = Number.isFinite(position.timestamp) && position.timestamp > 0 ? position.timestamp : Date.now()
          if (!isValidCoordinate(latitude, longitude, accuracy) || Date.now() - at > 120_000) {
            console.debug('[登录定位] 丢弃异常坐标或过期时间戳', { latitude, longitude, accuracy, at })
            return
          }
          const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`
          void insertLoginLocation({
            ownerId: memberId,
            userA: memberId,
            userB: partnerId,
            localDate: localDateOf(at),
            latitude,
            longitude,
            accuracy,
            clientAt: new Date(at).toISOString(),
            eventKey: buildEventKey(memberId, uuid),
          }).then(() => console.debug('[登录定位] 已写入登录点'))
            .catch((error: unknown) => console.warn('[登录定位] 写入失败', error))
        },
        (error) => {
          // 权限拒绝 / 超时都静默跳过登录流程，但留下诊断信息
          console.debug('[登录定位] 浏览器定位失败', error?.message ?? error)
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
      )
    } catch {
      // 浏览器禁用定位 API 时静默跳过
    }
    return () => { cancelled = true }
  }, [memberId, partnerId, role, code])

  return null
}
