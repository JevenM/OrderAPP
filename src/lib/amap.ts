import type { AMapNamespace } from '../types/amap'

/**
 * 合规地图：高德 JS API 2.0（个人认证非商业用途在官方免费配额内可用）。
 * Key 与安全密钥已由使用者填入，并在高德控制台配置了域名白名单。
 * 线上是 GitHub Pages（HTTPS），满足浏览器定位的安全上下文要求。
 *
 * 注意：前端 Key 会随 bundle 明文下发，依赖高德的「域名白名单」限制盗用；
 * 新增部署域名时记得在高德控制台同步加入白名单，否则 SDK 会报 INVALID_USER_SCODE。
 * 若将来改用商业配额，应改由服务端代理签名，不要把密钥放在前端。
 */
export const AMAP_KEY = 'af93f95fc384cdc77f7b3a8e9b501454'
export const AMAP_SECURITY_CODE = '87564df4b96daf7974755f7f4c2b0a6e'

export function isAmapKeyConfigured(): boolean {
  const keyOk = !AMAP_KEY.includes('请到高德') && AMAP_KEY.trim().length > 0
  const codeOk = !AMAP_SECURITY_CODE.includes('请到高德') && AMAP_SECURITY_CODE.trim().length > 0
  return keyOk && codeOk
}

let pending: Promise<AMapNamespace> | null = null

/** 单例加载 SDK，避免切页反复注入脚本；失败后允许下次重试 */
export function loadAmap(): Promise<AMapNamespace> {
  if (pending) return pending
  pending = new Promise<AMapNamespace>((resolve, reject) => {
    if (window.AMap) {
      resolve(window.AMap)
      return
    }
    if (!isAmapKeyConfigured()) {
      pending = null
      reject(new Error('高德地图 Key / 安全密钥尚未配置'))
      return
    }
    // 必须在 SDK 加载前设置，否则地图会报 INVALID_USER_SCODE
    window._AMapSecurityConfig = { securityJsCode: AMAP_SECURITY_CODE }
    const script = document.createElement('script')
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(AMAP_KEY)}`
    script.async = true
    script.onload = () => {
      if (window.AMap) resolve(window.AMap)
      else {
        pending = null
        reject(new Error('高德地图 SDK 未就绪，请检查 Key 与域名白名单'))
      }
    }
    script.onerror = () => {
      pending = null
      reject(new Error('高德地图脚本加载失败，请检查网络、Key 与域名白名单'))
    }
    document.head.appendChild(script)
  })
  return pending
}
