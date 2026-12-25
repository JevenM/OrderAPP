import { useEffect, useRef, useState } from 'react'
import { insertLoginLocation } from '../lib/db'
import {
  LOGIN_LOCATION_INTERVAL_MS,
  buildEventKey,
  isValidCoordinate,
  localDateOf,
} from '../lib/loginLocation'
import { useFriends } from '../store/friends'
import { useLocationSettings } from '../store/locationSettings'
import { useSession } from '../store/session'

/**
 * 仅当对方被授权查看「我」的位置时，在登录状态下每隔 1 小时采一次位置，不渲染 UI。
 * 未被授权时跳过登录时与每小时间歇性的定位调用，节省浏览器定位接口访问次数；
 * 同在检测走 TogetherStatus 的 watchPosition，与本组件完全独立，不受此开关影响。
 * 100 米内视为同一个点（坐标保留首次、时间刷到最新）由 insertLoginLocation 负责。
 * 30 秒检查一次是否满 1 小时，并在回到前台时立即检查：应用常驻、后台节流或跨天都能按时补采。
 * 权限拒绝 / 超时 / 非安全上下文一律静默跳过，绝不阻断使用；失败限次重试。
 *
 * 管理员切到某个她的视角时 session.code 为空（见 store/session.tsx），据此排除代看误采集。
 */
export default function LoginLocationCapture() {
  const { memberId, role, code, loginAt } = useSession()
  const { friends } = useFriends()
  const { partnerCanViewMe } = useLocationSettings()
  const [captureTick, setCaptureTick] = useState(0)
  const [retryTick, setRetryTick] = useState(0)
  const lastAtRef = useRef(0)
  const inFlightRef = useRef(false)
  const retryCountRef = useRef(0)

  const partnerId = friends.find((f) => f.memberId !== '__admin__' && f.memberId !== memberId)?.memberId ?? null

  useEffect(() => {
    const check = () => {
      if (Date.now() - lastAtRef.current >= LOGIN_LOCATION_INTERVAL_MS) setCaptureTick((t) => t + 1)
    }
    const timer = window.setInterval(check, 30_000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  useEffect(() => {
    if (role !== 'her' || !code || !memberId || !partnerId || !loginAt) {
      console.debug('[登录定位] 跳过采集', { role, hasCode: Boolean(code), hasMember: Boolean(memberId), hasPartner: Boolean(partnerId) })
      return
    }
    if (!partnerCanViewMe) {
      console.debug('[登录定位] 对方未被授权查看我的位置，跳过本次定位')
      return
    }
    if (inFlightRef.current || Date.now() - lastAtRef.current < LOGIN_LOCATION_INTERVAL_MS) return
    if (!window.isSecureContext || !navigator.geolocation) {
      console.debug('[登录定位] 环境不支持定位（需 HTTPS 或 localhost）')
      return
    }

    inFlightRef.current = true
    let cancelled = false
    let retryTimer = 0
    const retryLater = () => {
      if (cancelled || retryCountRef.current >= 3) return
      retryCountRef.current += 1
      retryTimer = window.setTimeout(() => setRetryTick((t) => t + 1), 60_000)
    }

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (cancelled) return
          inFlightRef.current = false
          const { latitude, longitude, accuracy } = position.coords
          // timestamp 在 Position 上而不是 coords 上；缺失或异常时用当前时间兜底
          const rawAt = Number.isFinite(position.timestamp) && position.timestamp > 0 ? position.timestamp : Date.now()
          const at = Date.now() - rawAt > 120_000 ? Date.now() : rawAt
          if (!isValidCoordinate(latitude, longitude, accuracy)) {
            console.debug('[登录定位] 丢弃异常坐标', { latitude, longitude, accuracy })
            retryLater()
            return
          }
          const localDate = localDateOf(at)
          void insertLoginLocation({
            ownerId: memberId,
            userA: memberId,
            userB: partnerId,
            localDate,
            latitude,
            longitude,
            accuracy,
            clientAt: new Date(at).toISOString(),
            eventKey: buildEventKey(memberId, String(at)),
          })
            .then(() => {
              lastAtRef.current = Date.now()
              retryCountRef.current = 0
              console.debug('[登录定位] 已写入位置点', localDate)
            })
            .catch((error: unknown) => {
              console.warn('[登录定位] 写入失败', error)
              retryLater()
            })
        },
        (error) => {
          if (cancelled) return
          inFlightRef.current = false
          console.debug('[登录定位] 浏览器定位失败', error?.message ?? error)
          retryLater()
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }
      )
    } catch {
      inFlightRef.current = false
    }
    return () => {
      cancelled = true
      if (retryTimer) window.clearTimeout(retryTimer)
      if (inFlightRef.current) inFlightRef.current = false
    }
  }, [memberId, partnerId, role, code, loginAt, partnerCanViewMe, captureTick, retryTick])

  return null
}
