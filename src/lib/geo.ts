/** 地理计算纯函数：距离用 Haversine，高德底图用 GCJ-02，均为纯计算。 */

const EARTH_METERS = 6_371_000
const PI = Math.PI
/** WGS-84 长半轴与偏心率平方，GCJ-02 偏移算法常量 */
const GCJ_A = 6_378_245.0
const GCJ_EE = 0.006_693_421_622_965_943

export interface LatLng {
  lat: number
  lng: number
}

/** 两点球面距离（米） */
export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
): number {
  const lat1 = a.latitude * PI / 180
  const lat2 = b.latitude * PI / 180
  const deltaLat = (b.latitude - a.latitude) * PI / 180
  const deltaLon = (b.longitude - a.longitude) * PI / 180
  const term =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2
  return EARTH_METERS * 2 * Math.atan2(Math.sqrt(term), Math.sqrt(1 - term))
}

/** 粗略判定是否在中国大陆范围内（境外坐标不做 GCJ-02 偏移） */
export function outOfChina(lat: number, lng: number): boolean {
  return lng < 73.66 || lng > 135.05 || lat < 3.86 || lat > 53.55
}

function transformLat(x: number, y: number): number {
  let ret = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3
  ret += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3
  ret += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3
  return ret
}

function transformLng(x: number, y: number): number {
  let ret = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3
  ret += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3
  ret += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3
  return ret
}

/**
 * 浏览器定位返回 WGS-84，高德底图需要 GCJ-02。
 * 只在渲染轨迹时转换，数据库保存原始坐标。
 */
export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { lat, lng }
  let dLat = transformLat(lng - 105, lat - 35)
  let dLng = transformLng(lng - 105, lat - 35)
  const radLat = lat / 180 * PI
  let magic = Math.sin(radLat)
  magic = 1 - GCJ_EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180) / ((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic) * PI)
  dLng = (dLng * 180) / (GCJ_A / sqrtMagic * Math.cos(radLat) * PI)
  return { lat: lat + dLat, lng: lng + dLng }
}
