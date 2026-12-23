import { toDayStr } from './date'
import { distanceMeters, wgs84ToGcj02, type LatLng } from './geo'

/**
 * 「同一处」的判定半径（米）。
 * 浏览器定位本身就有几十米抖动，500 米以内视为没有移动：
 * 一天里反复在家/公司登录，表里只留一个点，不堆一串几乎重合的坐标。
 */
export const LOGIN_POINT_SAME_PLACE_METERS = 500

/** 与 0050 迁移里 couple_login_locations 的列保持一致 */
export interface LoginLocationRow {
  id: string
  member_a: string
  member_b: string
  owner_id: string
  local_date: string
  latitude: number
  longitude: number
  accuracy: number
  client_at: string
  captured_at: string
  event_key: string
}

export interface TrackPoint extends LatLng {
  /** 浏览器定位时刻，用于标记点标题 */
  at: string
  ownerId: string
  eventKey: string
}

/** 轨迹页的三档时间范围 */
export type TrackRange = 'today' | 'date' | 'all'

/**
 * 把时间范围转换成查询用的本地日期：'all' 返回 null 表示不限日期。
 * 今天与指定日期分开传，方便页面在日期选择后直接切换档位。
 */
export function trackDateFilter(range: TrackRange, selectedDate: string, today: string): string | null {
  if (range === 'all') return null
  if (range === 'today') return today
  return selectedDate || today
}

/**
 * 'all' 档点位可能上千，标记只取每天的第一个点与最后一个点；
 * 折线仍然画全部点，避免几千个 Marker 把地图拖垮。
 */
export function selectMarkerRows(rows: readonly LoginLocationRow[], range: TrackRange): LoginLocationRow[] {
  if (range !== 'all') return [...rows]
  const seen = new Set<string>()
  const picked: LoginLocationRow[] = []
  for (const row of rows) {
    if (seen.has(row.local_date)) continue
    seen.add(row.local_date)
    picked.push(row)
  }
  const last = rows[rows.length - 1]
  if (last && !picked.includes(last)) picked.push(last)
  return picked
}

/** 精度上限放宽到 100km：城市级粗定位也留着，明显异常值丢弃 */
export function isValidCoordinate(lat: number, lng: number, accuracy: number): boolean {
  return (
    Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    Number.isFinite(lng) && lng >= -180 && lng <= 180 &&
    Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100_000
  )
}

/** 每次登录一个唯一键，重复提交由数据库唯一索引吞掉 */
export function buildEventKey(memberId: string, uuid: string): string {
  return `${memberId}:${uuid}`
}

/** 每天一个唯一键：登录态常驻不重登时，跨天也能在轨迹页留下当天的位置点 */
export function buildDailyEventKey(memberId: string, localDate: string): string {
  return `${memberId}:day:${localDate}`
}

/** 本地日期，不能用 toISOString().slice(0,10)：UTC+8 跨天会归错日 */
export function localDateOf(timestampMs: number): string {
  return toDayStr(new Date(timestampMs))
}

/**
 * 同一天里相距不超过 500 米的登录点合并成一个：坐标保留首次出现的位置，
 * 时间与精度刷新成最后一次，于是「今天一直在同一个地方」只显示一个点。
 *
 * 跨天不合并 —— 「至今全部」档要靠每天的点画轨迹与标记，合并会丢掉天维度。
 * 返回新数组，不改入参（React 侧按引用做 memo）。
 */
export function mergeNearbyLoginPoints(
  rows: readonly LoginLocationRow[],
  meters: number = LOGIN_POINT_SAME_PLACE_METERS
): LoginLocationRow[] {
  const sorted = rows
    .slice()
    .sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at))
  const kept: LoginLocationRow[] = []
  /** 每天已保留点在 kept 中的下标，用来只和「同一天」的点比距离 */
  const keptByDay = new Map<string, number[]>()

  for (const row of sorted) {
    const indices = keptByDay.get(row.local_date) ?? []
    const hit = indices.find((i) => distanceMeters(kept[i], row) <= meters)
    if (hit === undefined) {
      kept.push(row)
      indices.push(kept.length - 1)
      keptByDay.set(row.local_date, indices)
      continue
    }
    // 又是同一个地方：只把时间与精度刷到最新，坐标保持首次
    kept[hit] = { ...kept[hit], client_at: row.client_at, captured_at: row.captured_at, accuracy: row.accuracy }
  }
  return kept
}

/** 转成高德 GCJ-02 点位，按落库时间升序；无效坐标不画 */
export function toTrackPoints(rows: readonly LoginLocationRow[]): TrackPoint[] {
  return rows
    .filter((row) => isValidCoordinate(row.latitude, row.longitude, row.accuracy))
    .slice()
    .sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at))
    .map((row) => ({
      ...wgs84ToGcj02(row.latitude, row.longitude),
      at: row.client_at,
      ownerId: row.owner_id,
      eventKey: row.event_key,
    }))
}
