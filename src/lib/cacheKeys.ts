/** 按情侣对规范排序后生成本地缓存键（sessionStorage 用，键名带 couple- 前缀） */
export const pairCacheKey = (suffix: string, a: string | null, b: string | null): string => {
  const [first, second] = (a || 'none') < (b || 'none') ? [a, b] : [b, a]
  return `couple-${suffix}-${first}-${second}`
}

/** 情侣对成员的规范化排序：数据库与业务比较统一用 (小, 大) */
export const orderedPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a])

/** sessionStorage JSON 读取：隐私模式或损坏数据回落到默认值 */
export function readSessionJson<T>(cacheKey: string, fallback: T): T {
  try {
    return JSON.parse(sessionStorage.getItem(cacheKey) ?? '') as T
  } catch {
    return fallback
  }
}
