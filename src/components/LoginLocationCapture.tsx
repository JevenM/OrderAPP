import { useEffect, useRef, useState } from 'react'
import { insertLoginLocation } from '../lib/db'
import {
  LOGIN_LOCATION_INTERVAL_MS,
  buildEventKey,
  isValidCoordinate,
  localDateOf,
} from '../lib/loginLocation'
import { scheduleSync } from '../lib/net'
import { useLocationSettings } from '../store/locationSettings'
import { shouldCaptureForViewer } from '../lib/locationVisibility'
import { useSession } from '../store/session'

/** 定位失败后的退避间隔；连续失败多次或权限拒绝则拉长到 10 分钟，省定位接口也省电 */
const RETRY_COOLDOWN_MS = 60_000
const LONG_COOLDOWN_MS = 10 * 60_000

/**
 * 仅当对方被授权查看「我」的位置时，在登录状态下每隔 1 小时采一次位置，不渲染 UI。
 * 未被授权时跳过登录时与每小时间歇性的定位调用，节省浏览器定位接口访问次数；
 * 同在检测走 TogetherStatus 的 watchPosition，与本组件完全独立，不受此开关影响。
 * 50 米内视为同一个点（坐标保留首次、时间刷到最新）由 insertLoginLocation 负责。
 * 30 秒检查一次是否满 1 小时或跨天、且已过失败退避期；回到前台立即补一次检查。
 * 高精度定位超时/失败时立即降级一次普通定位；权限拒绝 / 非安全上下文静默跳过。
 *
 * 管理员切到某个她的视角用 session.impersonating 判定（邀请码只存 sessionStorage，
 * 新标签页恢复登录态时读不到，不能拿 code 当「真实登录」的依据）。
 * 注意：不要把 locationSettings.loading 放进 effect 依赖——配置轮询每 10 秒切一次 loading，
 * 会反复取消正在进行的定位并清掉重试，导致一次点都采不到。
 */
export default function LoginLocationCapture() {
  const { memberId, role, loginAt, impersonating } = useSession()
  const { settings, partnerId, partnerCanViewMe } = useLocationSettings()
  const lastSignalAtRef = useRef<string | null>(null)
  const captureSignalAt = settings?.capture_requested_at ?? null
  const cfgA = settings?.member_a ?? null
  const cfgB = settings?.member_b ?? null
  const cfgASeesB = settings?.a_sees_b ?? false
  const cfgBSeesA = settings?.b_sees_a ?? false
  const [captureTick, setCaptureTick] = useState(0)
  const lastAtRef = useRef(0)
  const lastDayRef = useRef('')
  const nextAttemptAtRef = useRef(0)
  const inFlightRef = useRef(false)
  const retryCountRef = useRef(0)

  useEffect(() => {
    const check = () => {
      const now = Date.now()
      if (now < nextAttemptAtRef.current) return
      // 跨天也要立即补采：否则昨晚采过点、今天上午可能近 1 小时都没有今日点位
      const newDay = lastDayRef.current !== '' && lastDayRef.current !== localDateOf(now)
      if (newDay || now - lastAtRef.current >= LOGIN_LOCATION_INTERVAL_MS) setCaptureTick((t) => t + 1)
    }
    // 接入统一调度：后台自动暂停，回到前台立即补一次检查
    return scheduleSync('login-location-check', 30_000, check)
  }, [])

  useEffect(() => {
    // 严格门控：只有「对方被授权看我的位置」时本端才调用定位（A 可见 B 时，A 端这里必为 false，绝不定位）
    const cfg = cfgA && cfgB ? { member_a: cfgA, member_b: cfgB, a_sees_b: cfgASeesB, b_sees_a: cfgBSeesA } : null
    if (!shouldCaptureForViewer({ cfg, meId: memberId, partnerId, role, impersonating, loginAt }) || !memberId || !partnerId) {
      console.debug('[登录定位] 当前无需采集我的位置（未被对方查看或代看视角），跳过定位', { memberId, partnerId })
      return
    }
    const signalAt = captureSignalAt
    const forcedBySignal = Boolean(signalAt && signalAt !== lastSignalAtRef.current)
    if (forcedBySignal) lastSignalAtRef.current = signalAt
    const now = Date.now()
    const newDay = lastDayRef.current !== '' && lastDayRef.current !== localDateOf(now)
    if (inFlightRef.current || now < nextAttemptAtRef.current) return
    // 常规按 1 小时间隔；收到查看方按需定位信号时立即补采一次
    if (!forcedBySignal && !newDay && now - lastAtRef.current < LOGIN_LOCATION_INTERVAL_MS) return
    if (!window.isSecureContext || !navigator.geolocation) {
      console.debug('[登录定位] 环境不支持定位（需 HTTPS 或 localhost）')
      nextAttemptAtRef.current = now + LONG_COOLDOWN_MS
      return
    }

    inFlightRef.current = true
    let cancelled = false
    const retryLater = (permissionDenied = false) => {
      retryCountRef.current += 1
      nextAttemptAtRef.current =
        Date.now() + (permissionDenied || retryCountRef.current > 3 ? LONG_COOLDOWN_MS : RETRY_COOLDOWN_MS)
    }

    const onSuccess = (position: GeolocationPosition) => {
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
          lastDayRef.current = localDate
          nextAttemptAtRef.current = 0
          retryCountRef.current = 0
          console.debug('[登录定位] 已写入位置点', localDate)
        })
        .catch((error: unknown) => {
          console.warn('[登录定位] 写入失败', error)
          retryLater()
        })
    }

    const acquire = (highAccuracy: boolean) => {
      try {
        navigator.geolocation.getCurrentPosition(
          onSuccess,
          (error) => {
            if (cancelled) return
            inFlightRef.current = false
            console.debug('[登录定位] 浏览器定位失败', { highAccuracy, code: error?.code, message: error?.message })
            // 权限拒绝不要再反复弹窗；其余情况高精度失败立即降级一次普通定位
            if (error?.code === 1) {
              retryLater(true)
              return
            }
            if (highAccuracy) {
              inFlightRef.current = true
              acquire(false)
              return
            }
            retryLater()
          },
          {
            enableHighAccuracy: highAccuracy,
            timeout: highAccuracy ? 10_000 : 15_000,
            maximumAge: highAccuracy ? 60_000 : 300_000,
          }
        )
      } catch (error) {
        inFlightRef.current = false
        console.debug('[登录定位] 定位调用异常', error)
        retryLater()
      }
    }

    acquire(true)
    return () => {
      cancelled = true
      if (inFlightRef.current) inFlightRef.current = false
    }
  }, [memberId, partnerId, role, loginAt, impersonating, partnerCanViewMe, captureSignalAt, cfgA, cfgB, cfgASeesB, cfgBSeesA, captureTick])

  return null
}
