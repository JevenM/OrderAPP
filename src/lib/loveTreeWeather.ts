import type { WeatherId } from './loveTree3d'

/**
 * 爱心树天气自动映射（纯计算层）。
 *
 * 不再让用户手动点按钮切天气，而是由两件事决定：
 * - **关系温度**（近 7 天 0~100）：温度越高越晴好，越低越偏向阴 / 雨 / 雪 / 风暴；
 * - **当前时间**：白天（6:00~18:00）与夜晚的晴好天气分别用晴天 / 星空夜，
 *   低温的阴雨雪不分昼夜，跨过早晚分界时自动切换。
 *
 * 温度还没算出来时给晴好默认，不因缺数据把关系误判成冷淡。
 */

/** 白天时段：06:00 ≤ 时刻 < 18:00 */
export function isDaytime(now: Date): boolean {
  const hour = now.getHours()
  return hour >= 6 && hour < 18
}

/** 关系温度 + 当前时刻 → 天气 id */
export function weatherForWarmth(temp: number | null | undefined, now: Date = new Date()): WeatherId {
  const day = isDaytime(now)
  if (temp == null || !Number.isFinite(temp)) return day ? 'sunny' : 'night'
  if (temp >= 60) return day ? 'sunny' : 'night'
  if (temp >= 40) return 'rain'
  if (temp >= 20) return 'snow'
  return 'storm'
}
