import { useEffect, useRef, useState } from 'react'
import { insertLoginLocation } from '../lib/db'
import { buildDailyEventKey, isValidCoordinate, localDateOf } from '../lib/loginLocation'
import { useFriends } from '../store/friends'
import { useSession } from '../store/session'

/**
 * 每个「本地自然日」采一次当前位置，不渲染 UI。
 * 过去用 session.loginAt 当唯一键，但 60 分钟只是闲置超时：
 * 只要用户每天使用应用，登录态就跨天沿用，loginAt 不变，后续几天全部没有位置点。
 * 现在改成按天去重，并在跨天 / 回到前台时补采，登录态常驻也能每天留下一个点。
 * 权限拒绝 / 超时 / 非安全上下文一律静默跳过，绝不阻断使用。
 *
 * 管理员切到某个她的视角时 session.code 为空（见 store/session.tsx），据此排除代看误采集。
 */
export default function LoginLocationCapture() {
  const { memberId, role, code, loginAt } = useSession()
  const { friends } = useFriends()
  const [day, setDay] = useState(() => localDateOf(Date.now()))
  const [retryTick, setRetryTick] = useState(0)
  const firedRef = useRef<string | null>(null)
  const inFlightRef = useRef<string | null>(null)
  const retryRef = useRef<{ key: string; count: number }>({ key: '', count: 0 })

  const partnerId = friends.find((f) => f.memberId !== '__admin__' && f.memberId !== memberId)?.memberId ?? null

  // 跨天（含应用常驻过午夜）以及从后台回到前台时刷新当前本地日
  useEffect(() => {
    const syncDay = () => {
      const today = localDateOf(Date.now())
      setDay((prev) => (prev === today ? prev : today))
    }
    const timer = window.setInterval(syncDay, 60_000)
    document.addEventListener('visibilitychange', syncDay)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', syncDay)
    }
  }, [])

  useEffect(() => {
    if (role !== 'her' || !code || !memberId || !partnerId) {
      console.debug('[登录定位] 跳过采集', { role, hasCode: Boolean(code), hasMember: Boolean(memberId), hasPartner: Boolean(partnerId) })
      return
    }
    if (!loginAt) {
      console.debug('[登录定位] 缺少登录标识，跳过采集')
      return
    }
    const key = `${memberId}:${partnerId}:${day}`
    if (firedRef.current === key || inFlightRef.current === key) return
    if (retryRef.current.key !== key) retryRef.current = { key, count: 0 }
    if (!window.isSecureContext || !navigator.geolocation) {
      console.debug('[登录定位] 环境不支持定位（需 HTTPS 或 localhost）')
      return
    }

    inFlightRef.current = key
    let cancelled = false
    let retryTimer = 0
    const retryLater = () => {
      if (cancelled || retryRef.current.count >= 3) return
      retryRef.current.count += 1
      retryTimer = window.setTimeout(() => setRetryTick((t) => t + 1), 60_000)
    }

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (cancelled) return
          inFlightRef.current = null
          const { latitude, longitude, accuracy } = position.coords
          // timestamp 在 Position 上而不是 coords 上；缺失或异常时用当前时间兜底
          const rawAt = Number.isFinite(position.timestamp) && position.timestamp > 0 ? position.timestamp : Date.now()
          // 缓存坐标可能来自前一天，归到当天需要换成当前时刻
          const at = localDateOf(rawAt) === day ? rawAt : Date.now()
          if (!isValidCoordinate(latitude, longitude, accuracy) || Date.now() - at > 120_000) {
            console.debug('[登录定位] 丢弃异常坐标或过期时间戳', { latitude, longitude, accuracy, at })
            retryLater()
            return
          }
          void insertLoginLocation({
            ownerId: memberId,
            userA: memberId,
            userB: partnerId,
            localDate: day,
            latitude,
            longitude,
            accuracy,
            clientAt: new Date(at).toISOString(),
            // 同日固定同一个 event_key，刷新重放 / 重复点击都被唯一索引吞掉
            eventKey: buildDailyEventKey(memberId, day),
          })
            .then(() => {
              firedRef.current = key
              console.debug('[登录定位] 已写入当天位置点', day)
            })
            .catch((error: unknown) => {
              console.warn('[登录定位] 写入失败', error)
              retryLater()
            })
        },
        (error) => {
          if (cancelled) return
          inFlightRef.current = null
          console.debug('[登录定位] 浏览器定位失败', error?.message ?? error)
          retryLater()
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
      )
    } catch {
      inFlightRef.current = null
    }
    return () => {
      cancelled = true
      if (retryTimer) window.clearTimeout(retryTimer)
      if (inFlightRef.current === key) inFlightRef.current = null
    }
  }, [memberId, partnerId, role, code, loginAt, day, retryTick])

  return null
}
