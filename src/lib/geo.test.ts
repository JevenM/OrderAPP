import { describe, expect, it } from 'vitest'
import { distanceMeters, outOfChina, wgs84ToGcj02 } from './geo'

describe('地理计算', () => {
  it('同点距离为 0，且距离对称', () => {
    const a = { latitude: 39.9042, longitude: 116.4074 }
    const b = { latitude: 31.2304, longitude: 121.4737 }
    expect(distanceMeters(a, a)).toBe(0)
    expect(distanceMeters(a, b)).toBeCloseTo(distanceMeters(b, a), 6)
  })

  it('纬度差 1 度约 111 公里', () => {
    const a = { latitude: 30, longitude: 120 }
    const b = { latitude: 31, longitude: 120 }
    expect(distanceMeters(a, b)).toBeCloseTo(111_195, -2)
  })

  it('境外坐标不做 GCJ-02 偏移', () => {
    expect(outOfChina(35.6895, 139.6917)).toBe(true)
    expect(wgs84ToGcj02(35.6895, 139.6917)).toEqual({ lat: 35.6895, lng: 139.6917 })
    expect(outOfChina(39.9042, 116.4074)).toBe(false)
  })

  it('北京 WGS-84 转成 GCJ-02 后向东偏约 600 米', () => {
    const p = wgs84ToGcj02(39.9042, 116.4074)
    expect(p.lat).toBeCloseTo(39.9056, 3)
    expect(p.lng).toBeCloseTo(116.4136, 3)
  })
})
