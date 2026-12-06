import { toDayStr } from './date'
import { wgs84ToGcj02, type LatLng } from './geo'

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

/** 本地日期，不能用 toISOString().slice(0,10)：UTC+8 跨天会归错日 */
export function localDateOf(timestampMs: number): string {
  return toDayStr(new Date(timestampMs))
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
