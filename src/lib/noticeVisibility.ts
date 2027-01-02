import type { ModuleKey } from './modules'

export type NoticeFlagCheck = (key: ModuleKey) => boolean
export type MealReportKind = 'month' | 'half' | 'year'

/** 从三餐报告通知的 post_id（meal-report:<kind>:<period>:<pair>）解析周期类型 */
export function mealReportKindOf(postId: string | null): MealReportKind | null {
  if (!postId) return null
  const kind = postId.split(':')[1]
  return kind === 'month' || kind === 'half' || kind === 'year' ? kind : null
}

/**
 * 铃铛消费端与服务端迁移 0064 / 前端补推同口径的模块开关判定：
 * - mealReport 关闭 → 所有三餐周期报告不显示、不计未读
 * - review 关闭 → 年报（kind=year）不显示、不计未读
 * 无法识别的老格式 post_id 按可见处理，避免误隐藏历史消息。
 */
export function isNoticeVisibleByKind(kind: MealReportKind | null, isEnabled: NoticeFlagCheck): boolean {
  if (!kind) return true
  return isEnabled('mealReport') && (kind !== 'year' || isEnabled('review'))
}

export function isNoticeVisible(
  notice: { type: string; post_id: string | null },
  isEnabled: NoticeFlagCheck
): boolean {
  if (notice.type !== 'meal-report') return true
  return isNoticeVisibleByKind(mealReportKindOf(notice.post_id), isEnabled)
}
