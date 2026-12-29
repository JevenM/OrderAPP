import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { listMyPairLocationSettings, type PairLocationSettings } from '../lib/db'
import { canPartnerViewMyTrack, canViewPartnerTrack, pickAuthorizedPartner } from '../lib/locationVisibility'
import { POLL, useRealtime } from '../lib/realtime'
import { useToast } from '../components/Toast'
import { useFriends } from './friends'
import { useSession } from './session'

interface LocationSettingsValue {
  /** 排序无关的 [本人, 对方]，供 realtime 的 belongsToPair 使用 */
  pair: readonly [string, string] | null
  partnerId: string | null
  settings: PairLocationSettings | null
  /** 当前登录者是否被授权查看对方当天轨迹 */
  canViewTrack: boolean
  /** 对方是否被授权查看当前登录者的轨迹；为 false 时可跳过登录/间歇性定位 */
  partnerCanViewMe: boolean
  loading: boolean
  reload: () => void
}

const LocationSettingsContext = createContext<LocationSettingsValue | null>(null)

/** 共享一份情侣对位置配置：顶栏同在检测、底栏轨迹入口、轨迹页都从这里取，避免三处重复订阅 */
export function LocationSettingsProvider({ children }: { children: ReactNode }) {
  const { memberId, role } = useSession()
  const { friends } = useFriends()
  const toast = useToast()
  const [mySettings, setMySettings] = useState<PairLocationSettings[]>([])
  const [loading, setLoading] = useState(false)
  const lastToastRef = useRef(0)

  const candidatePartners = useMemo(
    () => friends.filter((f) => f.memberId !== '__admin__' && f.memberId !== memberId).map((f) => f.memberId),
    [friends, memberId]
  )

  const reload = useCallback(() => {
    if (!memberId || role !== 'her') {
      setMySettings([])
      setLoading(false)
      return
    }
    setLoading(true)
    void listMyPairLocationSettings(memberId)
      .then(setMySettings)
      .catch((error: unknown) => {
        console.warn('[位置设置] 读取情侣对配置失败', error)
        setMySettings([])
      })
      .finally(() => setLoading(false))
  }, [memberId, role])

  useEffect(() => { reload() }, [reload])

  // 多好友时优先选「已开启任一方向位置授权」的那对，避免 first friend 恰好不是情侣对导致采不到点
  const partnerId = useMemo(
    () => pickAuthorizedPartner(memberId ?? '', candidatePartners, mySettings),
    [candidatePartners, memberId, mySettings]
  )

  const pair = useMemo(
    () => (memberId && partnerId ? ([memberId, partnerId] as const) : null),
    [memberId, partnerId]
  )

  const settings = useMemo(() => {
    if (!pair) return null
    const [a, b] = pair[0] < pair[1] ? [pair[0], pair[1]] : [pair[1], pair[0]]
    return mySettings.find((s) => s.member_a === a && s.member_b === b) ?? null
  }, [pair, mySettings])

  // 配置表带 member_a/member_b，必须传 pair：postgres_changes 是按表广播的，
  // 不传就会把别对情侣的开关状态写进本地 state。
  useRealtime(
    'pair-location-visibility',
    [{ table: 'couple_location_visibility', on: () => reload() }],
    // 同在会话有活动时用 2s 兜底，realtime 偶发掉了也能很快看到对方点下的状态；
    // 空闲时才退回 hot(10s)，避免长期高频轮询。
    {
      enabled: Boolean(memberId && role === 'her'),
      pair,
      pollMs: settings && settings.together_state !== 'idle' ? 2_000 : POLL.hot,
      onPoll: reload,
    }
  )

  const canViewTrack = canViewPartnerTrack(settings, memberId ?? '')
  const partnerCanViewMe = canPartnerViewMyTrack(settings, memberId ?? '')

  // 对方新登录时轻提醒一次；同样限定情侣对 + owner，不刷别对情侣的屏
  useRealtime(
    'pair-login-location-notify',
    [{
      table: 'couple_login_locations',
      event: 'INSERT',
      on: (payload) => {
        const row = payload.new as { owner_id?: string } | null
        if (!row?.owner_id || row.owner_id !== partnerId) return
        const now = Date.now()
        if (now - lastToastRef.current < 30_000) return
        lastToastRef.current = now
        toast.show('🗺️ TA 更新了今日位置轨迹')
      },
    }],
    { enabled: Boolean(pair && canViewTrack), pair }
  )

  const value = useMemo<LocationSettingsValue>(
    () => ({ pair, partnerId, settings, canViewTrack, partnerCanViewMe, loading, reload }),
    [pair, partnerId, settings, canViewTrack, partnerCanViewMe, loading, reload]
  )

  return <LocationSettingsContext.Provider value={value}>{children}</LocationSettingsContext.Provider>
}

export function useLocationSettings(): LocationSettingsValue {
  const ctx = useContext(LocationSettingsContext)
  if (!ctx) throw new Error('useLocationSettings 必须在 LocationSettingsProvider 内使用')
  return ctx
}
