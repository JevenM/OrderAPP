import { describe, expect, it } from 'vitest'
import {
  buildEventKey,
  isValidCoordinate,
  localDateOf,
  toTrackPoints,
  type LoginLocationRow,
} from './loginLocation'

const row = (patch: Partial<LoginLocationRow>): LoginLocationRow => ({
  id: 'id',
  member_a: 'A',
  member_b: 'B',
  owner_id: 'B',
  local_date: '2026-12-05',
  latitude: 39.9042,
  longitude: 116.4074,
  accuracy: 10,
  client_at: new Date(2026, 11, 5, 9).toISOString(),
  captured_at: new Date(2026, 11, 5, 9).toISOString(),
  event_key: 'B:1',
  ...patch,
})

describe('登录位置采集', () => {
  it('坐标校验覆盖 NaN / 超界 / 负精度 / 异常大精度', () => {
    expect(isValidCoordinate(39.9, 116.4, 10)).toBe(true)
    expect(isValidCoordinate(Number.NaN, 116.4, 10)).toBe(false)
    expect(isValidCoordinate(91, 116.4, 10)).toBe(false)
    expect(isValidCoordinate(39.9, 181, 10)).toBe(false)
    expect(isValidCoordinate(39.9, 116.4, -1)).toBe(false)
    expect(isValidCoordinate(39.9, 116.4, 100_001)).toBe(false)
  })

  it('本地日期不受 UTC 跨天影响', () => {
    const ts = new Date(2026, 11, 5, 23, 30).getTime()
    expect(localDateOf(ts)).toBe('2026-12-05')
    expect(localDateOf(new Date(2026, 0, 1, 0, 5).getTime())).toBe('2026-01-01')
  })

  it('每次登录生成不同 event_key', () => {
    expect(buildEventKey('B', 'uuid-1')).toBe('B:uuid-1')
    expect(buildEventKey('B', 'uuid-1')).not.toBe(buildEventKey('B', 'uuid-2'))
  })

  it('轨迹按落库时间排序并丢弃无效坐标', () => {
    const points = toTrackPoints([
      row({ id: 'late', event_key: 'B:3', captured_at: new Date(2026, 11, 5, 11).toISOString() }),
      row({ id: 'bad', latitude: Number.NaN, event_key: 'B:2' }),
      row({ id: 'early', event_key: 'B:1', captured_at: new Date(2026, 11, 5, 8).toISOString() }),
    ])
    expect(points.map((p) => p.eventKey)).toEqual(['B:1', 'B:3'])
    expect(points[0].lng).toBeCloseTo(116.4136, 3)
    expect(points[0].at).toBe(row({}).client_at)
  })
})
