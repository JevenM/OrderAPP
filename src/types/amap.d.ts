/** 高德 JS API 2.0 的最小类型面：轨迹页只用地图 / 折线 / 标记 / 视野四个能力 */
export interface AMapLatLng {
  lat: number
  lng: number
}

export interface AMapOverlay {
  setMap?: (map: AMapMap | null) => void
}

export interface AMapMap {
  add(overlays: AMapOverlay[]): void
  clearMap(): void
  setFitView(overlays?: AMapOverlay[]): void
  setZoomAndCenter(zoom: number, center: AMapLatLng): void
  destroy(): void
}

export interface AMapNamespace {
  LngLat: new (lng: number, lat: number) => AMapLatLng
  Map: new (container: HTMLElement | string, options: {
    zoom?: number
    center?: AMapLatLng
    mapStyle?: string
  }) => AMapMap
  Polyline: new (options: {
    path: AMapLatLng[]
    strokeColor?: string
    strokeWeight?: number
    strokeOpacity?: number
    /** 高德折线自带方向箭头开关（额外再叠自定义箭头标记保证各版本可见） */
    showDir?: boolean
  }) => AMapOverlay
  Marker: new (options: {
    position: AMapLatLng
    title?: string
    content?: string | HTMLElement
    anchor?: string
    offset?: { x: number; y: number }
    zIndex?: number
  }) => AMapOverlay
}

declare global {
  interface Window {
    AMap?: AMapNamespace
    /** 高德 2021-12-02 之后申请的 Key 必须配套安全密钥，且要在 SDK 加载前设置 */
    _AMapSecurityConfig?: { securityJsCode: string }
  }
}
