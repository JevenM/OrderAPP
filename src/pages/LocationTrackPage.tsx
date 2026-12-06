import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import DateField from '../components/DateField'
import { EmptyState, SkeletonList } from '../components/States'
import { isAmapKeyConfigured, loadAmap } from '../lib/amap'
import { timeCn, todayStr } from '../lib/date'
import { listLoginLocations, type LoginLocationRow } from '../lib/db'
import {
  localDateOf,
  selectMarkerRows,
  toTrackPoints,
  trackDateFilter,
  type TrackRange,
} from '../lib/loginLocation'
import { POLL, useRealtime } from '../lib/realtime'
import { readDark } from '../lib/themes'
import { useFriends } from '../store/friends'
import { useLocationSettings } from '../store/locationSettings'
import { useSession } from '../store/session'
import type { AMapMap, AMapOverlay } from '../types/amap'

type Props = {
  /** 嵌在互动模块里时不再套页面级 max-w / padding */
  embedded?: boolean
  /** 互动模块已有好友昵称，直接传入避免重复解析 */
  partnerName?: string
}

/**
 * 被授权方查看对方登录位置轨迹：今天 / 指定日期 / 至今全部三档。
 * 数据按情侣对 + owner + 本地日期查询；地图点从 WGS-84 转 GCJ-02 后绘制。
 * 换肤后底图样式需刷新页面才更新（高德 mapStyle 只在初始化时生效）。
 */
export default function LocationTrackPage({ embedded = false, partnerName }: Props) {
  const { role, memberId } = useSession()
  const { displayName } = useFriends()
  const { pair, partnerId, canViewTrack } = useLocationSettings()
  const keyReady = useMemo(() => isAmapKeyConfigured(), [])
  const today = todayStr()
  const name = partnerName || (partnerId ? displayName(partnerId) : '') || 'TA'

  const [range, setRange] = useState<TrackRange>('today')
  const [selectedDate, setSelectedDate] = useState(today)
  const [rows, setRows] = useState<LoginLocationRow[]>([])
  const [loading, setLoading] = useState(true)
  const [sdkState, setSdkState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [sdkError, setSdkError] = useState('')

  const localDate = useMemo(
    () => trackDateFilter(range, selectedDate, today),
    [range, selectedDate, today]
  )

  const mapElRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<AMapMap | null>(null)
  const overlaysRef = useRef<AMapOverlay[]>([])

  const load = useCallback(async () => {
    if (!pair || !partnerId) {
      setRows([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      setRows(await listLoginLocations(pair, partnerId, localDate))
    } catch {
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [pair, partnerId, localDate])

  useEffect(() => { void load() }, [load])

  // 与共享 store 的轻提醒分开：这里负责折线本体的实时重绘
  useRealtime(
    'login-location-track',
    [{
      table: 'couple_login_locations',
      on: (payload) => {
        const row = (payload.new ?? payload.old) as { owner_id?: string } | null
        if (row?.owner_id === partnerId) void load()
      },
    }],
    { enabled: Boolean(pair && canViewTrack), pair, pollMs: POLL.warm, onPoll: () => void load() }
  )

  useEffect(() => {
    if (!keyReady || !canViewTrack || !mapElRef.current) return
    let cancelled = false
    setSdkState('loading')
    void loadAmap().then((AMap) => {
      if (cancelled || !mapElRef.current) return
      // 情侣对 / 授权切换会重建容器，旧实例绑的是已卸载节点，必须先销毁再新建
      mapRef.current?.destroy()
      overlaysRef.current = []
      mapRef.current = new AMap.Map(mapElRef.current, {
        zoom: 13,
        // 高德官方样式必须是 amap://styles/... 形式，直接写 dark/light 会白屏
        mapStyle: readDark() ? 'amap://styles/dark' : 'amap://styles/light',
      })
      setSdkState('ready')
    }).catch((error: unknown) => {
      if (cancelled) return
      setSdkError((error as Error).message)
      setSdkState('error')
    })
    return () => { cancelled = true }
  }, [keyReady, canViewTrack, partnerId])

  // 新点到达时只清旧 overlay 重绘，保留 map 实例，避免地图闪烁
  useEffect(() => {
    const map = mapRef.current
    const AMap = window.AMap
    if (sdkState !== 'ready' || !map || !AMap) return
    map.clearMap()
    overlaysRef.current = []
    const points = toTrackPoints(rows)
    if (!points.length) return
    // 高德要求 LngLat(经度, 纬度)，不能传 {lat,lng} 普通对象
    const path = points.map((p) => new AMap.LngLat(p.lng, p.lat))
    const marked = new Set(toTrackPoints(selectMarkerRows(rows, range)).map((p) => p.eventKey))
    const markers = points
      .filter((p) => marked.has(p.eventKey))
      .map((p) => new AMap.Marker({
        position: new AMap.LngLat(p.lng, p.lat),
        title: range === 'all'
          ? `${localDateOf(Date.parse(p.at))} ${timeCn(p.at)}`
          : timeCn(p.at),
      }))
    if (path.length > 1) {
      const line = new AMap.Polyline({
        path,
        strokeColor: '#f43f5e',
        strokeWeight: 4,
        strokeOpacity: 0.85,
      })
      map.add([line, ...markers])
      overlaysRef.current = [line, ...markers]
      map.setFitView([line])
    } else {
      map.add(markers)
      overlaysRef.current = markers
      map.setZoomAndCenter(15, path[0])
    }
  }, [rows, sdkState, range])

  useEffect(() => () => {
    overlaysRef.current = []
    mapRef.current?.destroy()
    mapRef.current = null
  }, [])

  if (role !== 'her' || !memberId) return <Navigate to={role === 'me' ? '/admin' : '/dining'} replace />

  if (!canViewTrack || !partnerId) {
    return (
      <div className="mx-auto max-w-md px-4 py-4">
        <EmptyState
          icon="🔒"
          title="TA 的位置轨迹暂未开放"
          hint="需要管理员在「位置通知可见设置」中授权后才会出现此入口"
        />
      </div>
    )
  }

  const rangeTabs: { key: TrackRange; label: string }[] = [
    { key: 'today', label: '今天' },
    { key: 'date', label: '指定日期' },
    { key: 'all', label: '至今全部' },
  ]

  const content = (
    <>
      <section className="card space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">🗺️ {name} 的位置轨迹</h2>
          <span className="chip border-brand-200 bg-brand-50 text-brand-600">
            {loading ? '加载中' : `${rows.length} 个登录点`}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          每个点是 {name} 的一次登录位置，按时间连成轨迹。
        </p>
        <div className="flex gap-1.5">
          {rangeTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`rounded-full px-3 py-1.5 text-xs transition ${
                range === tab.key
                  ? 'bg-brand-500 font-medium text-white'
                  : 'bg-slate-100 text-slate-500 active:scale-95 dark:bg-slate-800'
              }`}
              onClick={() => setRange(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {range === 'date' && (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-xs text-slate-500">查看日期</span>
            <div className="min-w-0 flex-1">
              <DateField
                value={selectedDate}
                onChange={setSelectedDate}
                max={today}
                placeholder="选择日期"
              />
            </div>
          </div>
        )}
        {range === 'all' && (
          <p className="text-2xs leading-relaxed text-slate-400">
            折线包含该日期范围内的全部登录点，最多 3000 个；标记只显示每天的首个点与最近一个点。
          </p>
        )}
      </section>

      {!keyReady ? (
        <EmptyState
          icon="⚙️"
          title="地图暂不可用"
          hint="地图密钥未就绪；请确认 src/lib/amap.ts 的 Key 已填写、高德控制台域名白名单包含当前部署域名，然后重新构建"
        />
      ) : (
        <section className="card space-y-2">
          <div className="relative">
            {/* 只裁地图容器本身，绝不动 html/body/#root 的 overflow-x: clip */}
            <div
              ref={mapElRef}
              className="h-[56vh] min-h-[300px] w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700"
            />
            {(loading || sdkState === 'loading') && (
              <div className="skeleton absolute inset-0 grid place-items-center rounded-2xl text-xs text-slate-500">
                地图加载中…
              </div>
            )}
            {sdkState === 'error' && (
              <div className="absolute inset-0 grid place-items-center rounded-2xl bg-white/90 p-4 text-center text-xs leading-relaxed text-danger-600 dark:bg-slate-900/90">
                {sdkError}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 text-2xs text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-4 rounded bg-rose-500" /> 登录轨迹
            </span>
            <span>精度以浏览器定位为准，仅供参考</span>
          </div>
        </section>
      )}

      <section className="card space-y-2">
        <h3 className="text-sm font-semibold text-slate-500">
          {range === 'today' ? '今天的登录点' : range === 'date' ? `${selectedDate} 的登录点` : '全部登录点'}
        </h3>
        {loading ? (
          <SkeletonList rows={2} variant="row" compact />
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            icon="🗺️"
            title={range === 'today' ? `${name} 今天还没有登录位置` : '这一天没有登录位置'}
            hint="需要 TA 本人用邀请码登录，并在浏览器弹出定位请求时点「允许」。管理员代看不会记录位置。"
          />
        ) : (
          <div className="space-y-1.5">
            {(range === 'all' ? rows.slice(-50) : rows).map((row, index) => (
              <div key={row.event_key} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-2xs text-rose-500">
                  {index + 1}
                </span>
                <span className="text-slate-600">
                  {range === 'all' && `${row.local_date} `}{timeCn(row.client_at)}
                </span>
                <span className="ml-auto text-2xs text-slate-400">±{Math.round(row.accuracy)}m</span>
              </div>
            ))}
            {range === 'all' && rows.length > 50 && (
              <p className="pt-1 text-center text-2xs text-slate-400">
                列表只显示最近 50 个点，地图已绘制全部 {rows.length} 个点
              </p>
            )}
          </div>
        )}
      </section>
    </>
  )

  if (embedded) return <>{content}</>
  return <div className="mx-auto max-w-md space-y-4 px-4 py-4">{content}</div>
}
