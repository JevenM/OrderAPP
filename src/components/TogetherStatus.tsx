import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearTogetherLocation,
  clearTogetherSession,
  joinTogetherSession,
  listTogetherLocations,
  upsertTogetherLocation,
  type TogetherLocationRow,
} from '../lib/db'
import { distanceMeters } from '../lib/geo'
import {
  isTogetherSessionActive,
  resolveTogetherPhase,
  TOGETHER_NEAR_METERS,
  TOGETHER_REQUEST_TTL,
  TOGETHER_SESSION_TTL,
  type TogetherPhase,
} from '../lib/locationVisibility'
import { useRealtime } from '../lib/realtime'
import { useLocationSettings } from '../store/locationSettings'
import { useSession } from '../store/session'
import { useToast } from './Toast'

/**
 * 顶栏同在检测（完全对称的双向确认）：
 * 任一方点红心 → 落 pending，自己显示「已点 · 等 TA 也点」，对方红心变红持续跳动；
 * 对方也点自己的红心 → 落 accepted，「两个人都点了」才算确认完成，双方同时显示距离。
 * pending 阶段绝不提前泄露距离；accepted 后双端位置保活，避免距离无故消失。
 */
export default function TogetherStatus() {
  const toast = useToast()
  const { memberId, role } = useSession()
  const { pair, partnerId, settings, reload } = useLocationSettings()
  const [locations, setLocations] = useState<TogetherLocationRow[]>([])
  /** 位置是否仍在 2 分钟有效期：只在跨边界时更新，避免每 5 秒重渲染整组件 */
  const [valid, setValid] = useState(false)
  /** 会话阶段判定用的时间戳，只在活跃期间每 5 秒推进一次 */
  const [now, setNow] = useState(() => Date.now())
  const locationsRef = useRef<TogetherLocationRow[]>([])
  const watchIdRef = useRef<number | null>(null)
  /** 最后一次定位坐标：accepted 后用它定期续期，避免静止时 watchPosition 不回调导致距离消失 */
  const lastCoordsRef = useRef<{ latitude: number; longitude: number; accuracy: number } | null>(null)
  const sharingRef = useRef(false)
  const clearingRef = useRef(false)
  /** 点击后先按乐观状态回显，不等数据库往返；数据库/推送追上后自动让位 */
  const [optimisticPhase, setOptimisticPhase] = useState<TogetherPhase | null>(null)
  /** 防止用户以为没点上而连点：一次点击的写库完成前忽略后续点击 */
  const actionRef = useRef(false)

  const load = useCallback(async () => {
    if (!memberId || !partnerId) {
      locationsRef.current = []
      setLocations([])
      return
    }
    try {
      const rows = await listTogetherLocations([memberId, partnerId])
      locationsRef.current = rows
      setLocations(rows)
    } catch {
      // 迁移未执行时静默降级，不影响顶栏其他功能
    }
  }, [memberId, partnerId])

  useEffect(() => { void load() }, [load])

  /** 真实数据库阶段只用于决策；按钮显示可以先用乐观状态，避免点完几秒没反应 */
  const serverPhase = resolveTogetherPhase(settings, memberId ?? '', now)
  const phase = optimisticPhase ?? serverPhase
  const sessionActive = isTogetherSessionActive(settings, now)
  /** 过期但库里还是 pending/accepted 时，惰性清一次，避免红心一直跳 */
  const sessionExpired = Boolean(
    settings && settings.together_state !== 'idle' &&
    (!settings.together_expires_at || Date.parse(settings.together_expires_at) <= now)
  )

  // 数据库会话一变（自己写成功或对方点了），乐观状态就功成身退
  const sessionKey = settings
    ? `${settings.together_state}|${settings.together_requester ?? ''}|${settings.together_expires_at ?? ''}`
    : 'none'
  useEffect(() => {
    setOptimisticPhase(null)
  }, [sessionKey])

  useEffect(() => {
    if (phase === 'idle') return
    const timer = window.setInterval(() => setNow(Date.now()), 5_000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    if (!sessionExpired || !memberId || !partnerId || clearingRef.current) return
    clearingRef.current = true
    void clearTogetherSession(memberId, partnerId).catch(() => {}).finally(() => { clearingRef.current = false })
  }, [sessionExpired, memberId, partnerId])

  // 双端都点了之后，用最后一次坐标定期续期：静止时 watchPosition 可能不再回调，
  // 而库里位置 2 分钟就过期，不续期会让「已显示的距离」无故消失。
  useEffect(() => {
    if (!sessionActive || !memberId) return
    const renew = () => {
      const c = lastCoordsRef.current
      if (!c) return
      void upsertTogetherLocation({ member_id: memberId, ...c }).catch(() => {})
    }
    const timer = window.setInterval(renew, 60_000)
    return () => window.clearInterval(timer)
  }, [sessionActive, memberId])

  // 位置有效期检查：只在会话已接受时跑，且仅在「有效/失效」真的翻转时才 setState
  useEffect(() => {
    if (!sessionActive) {
      setValid(false)
      return
    }
    const check = () => {
      const rows = locationsRef.current
      const mine = rows.find((r) => r.member_id === memberId)
      const peer = rows.find((r) => r.member_id === partnerId)
      const t = Date.now()
      const next = Boolean(mine && peer && Date.parse(mine.expires_at) > t && Date.parse(peer.expires_at) > t)
      setValid((prev) => (prev === next ? prev : next))
    }
    check()
    const timer = window.setInterval(check, 5_000)
    return () => window.clearInterval(timer)
  }, [sessionActive, memberId, partnerId])

  // together_locations 没有 member_a/member_b，belongsToPair 无法过滤：
  // 传 pair 让订阅只落在当前对频道，同时在回调里按 member_id 白名单再兜一层。
  useRealtime(
    'together-locations',
    [{
      table: 'together_locations',
      on: (payload) => {
        const row = (payload.new ?? payload.old) as { member_id?: string } | null
        if (row?.member_id && row.member_id !== memberId && row.member_id !== partnerId) return
        void load()
      },
    }],
    { enabled: Boolean(memberId && partnerId), pair, pollMs: 15_000, onPoll: () => void load() }
  )

  useEffect(() => () => {
    if (watchIdRef.current !== null) navigator.geolocation?.clearWatch(watchIdRef.current)
    if (memberId && sharingRef.current) void clearTogetherLocation(memberId).catch(() => {})
    if (memberId && partnerId) void clearTogetherSession(memberId, partnerId).catch(() => {})
  }, [memberId, partnerId])

  const myLocation = locations.find((location) => location.member_id === memberId)
  const peerLocation = locations.find((location) => location.member_id === partnerId)
  const showDistance = sessionActive && valid && Boolean(myLocation && peerLocation)
  const distance = showDistance && myLocation && peerLocation ? distanceMeters(myLocation, peerLocation) : null
  const together = distance !== null && distance < TOGETHER_NEAR_METERS
  const distanceLabel = distance === null ? null : `${(distance / 1_000).toFixed(2)} km`

  const stopWatch = () => {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current)
    watchIdRef.current = null
    sharingRef.current = false
  }

  const startWatch = () => {
    if (!memberId || !window.isSecureContext || !navigator.geolocation) return
    stopWatch() // 对方结束会话后再点会走新的开启流程，避免重复挂 watch
    sharingRef.current = true
    const push = (coords: { latitude: number; longitude: number; accuracy: number }) => {
      lastCoordsRef.current = { ...coords }
      void upsertTogetherLocation({ member_id: memberId, ...coords })
        .then(load)
        .catch(() =>
          toast.show(
            import.meta.env.DEV ? '位置同步失败，请确认已应用数据库迁移' : '位置同步失败，请稍后再试',
            'err'
          )
        )
    }
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => push({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      () => {
        stopWatch()
        // 定位失败就撤掉会话，别让对方红心跳着却永远等不到距离
        if (memberId && partnerId) void clearTogetherSession(memberId, partnerId).catch(() => {})
        toast.show('定位未获授权，请在浏览器设置中允许位置权限', 'err')
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 }
    )
    watchIdRef.current = id
  }

  const stopSharing = async () => {
    if (actionRef.current) return
    actionRef.current = true
    setOptimisticPhase('idle')
    try {
      stopWatch()
      setValid(false)
      if (memberId) await clearTogetherLocation(memberId).catch(() => {})
      if (memberId && partnerId) await clearTogetherSession(memberId, partnerId).catch(() => {})
      reload()
      await load()
    } finally {
      actionRef.current = false
    }
  }

  /** 点红心 = 「我已准备好同在」；先点的一方落 pending，后点的一方落 accepted */
  const joinSharing = async () => {
    if (actionRef.current) return
    if (!memberId || !partnerId) return toast.show('先添加好友，再开启同在检测', 'err')
    if (!window.isSecureContext || !navigator.geolocation) return toast.show('定位需要 HTTPS 环境和浏览器定位支持', 'err')
    actionRef.current = true
    // 先用本地阶段立即回显；真正落库由 joinTogetherSession 再读一次数据库决定，
    // 避免本地状态过期时把对方的 pending 覆盖成自己的新邀请。
    const desired: TogetherPhase = serverPhase === 'pending-theirs' ? 'accepted' : 'pending-mine'
    setOptimisticPhase(desired)
    startWatch()
    // 写失败时别让按钮卡在假状态；数据库追上后上面的 sessionKey effect 会先清掉
    window.setTimeout(() => {
      setOptimisticPhase((current) => (current === desired ? null : current))
    }, 4_000)
    try {
      const result = await joinTogetherSession(
        memberId,
        partnerId,
        memberId,
        TOGETHER_REQUEST_TTL,
        TOGETHER_SESSION_TTL
      )
      // 以数据库结果校正乐观状态：两人都点过就是 accepted，不再停在等待态
      setOptimisticPhase(result === 'accepted' ? 'accepted' : 'pending-mine')
      // 立刻回读配置表：不等 realtime / 10s 轮询，后点的一方马上进入 accepted
      reload()
      await load()
    } catch {
      setOptimisticPhase(null)
      toast.show('同在检测开启失败，请稍后再试', 'err')
    } finally {
      actionRef.current = false
    }
  }

  const onClick = () => {
    if (actionRef.current) return
    if (serverPhase === 'idle' || serverPhase === 'pending-theirs') void joinSharing()
    else void stopSharing()
  }

  const status = useMemo(() => {
    if (phase === 'pending-theirs') return 'TA 已点 · 点此一起同在'
    if (phase === 'pending-mine') return '已点 · 等 TA 也点'
    if (phase === 'accepted') {
      if (distance !== null) return together ? '在一起' : '相距'
      return '等待定位…'
    }
    return '开启同在检测'
  }, [phase, distance, together])

  if (role !== 'her' || !memberId) return null

  const heartClass =
    phase === 'pending-theirs'
      ? 'text-rose-500 animate-heartbeat'
      : phase === 'pending-mine'
        ? 'text-rose-300 animate-pulse'
        : phase === 'accepted'
          ? distance !== null ? 'text-rose-500 animate-heart' : 'text-rose-300 animate-pulse'
          : 'grayscale opacity-50'
  const buttonClass =
    phase === 'pending-theirs'
      ? 'bg-rose-50 text-rose-600'
      : phase === 'accepted' && distance !== null
        ? 'bg-brand-50 text-brand-600'
        : phase === 'idle'
          ? 'bg-slate-50 text-slate-400'
          : 'bg-rose-50 text-rose-500'

  return (
    <button
      className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] transition ${buttonClass}`}
      title={
        phase === 'pending-theirs'
          ? '对方已点，你也点一下红心；两个人都点后双方开始显示距离'
          : phase === 'pending-mine'
            ? '你已点，等对方也点；点击可取消'
            : phase === 'accepted'
              ? '双方都已点，正在显示距离；点击结束'
              : '点一下表示你也想同在，等对方也点后双方显示距离'
      }
      onClick={onClick}
    >
      <span className={`text-base leading-none ${heartClass}`}>💕</span>
      <span>{status}{distanceLabel ? ` · ${distanceLabel}` : ''}</span>
    </button>
  )
}
