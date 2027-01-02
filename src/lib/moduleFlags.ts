import type { ModuleFlagRow } from './db'
import type { ModuleKey } from './modules'

/**
 * 访问策略（见 GLOSSARY.md）：成员单独配置 > 全局默认 > 默认开放。
 * 管理员恒不受开关限制；与迁移 0064 的 app_module_flag_enabled 服务端口径一致。
 * 纯函数，便于单测覆盖优先级而不依赖 React Provider。
 */
export function resolveModuleEnabled(
  rows: readonly ModuleFlagRow[],
  key: ModuleKey,
  viewer: string | null = null,
  isAdmin = false
): boolean {
  if (isAdmin) return true
  const scoped = rows.find((row) => row.key === key && row.member_id === viewer)
  if (scoped) return scoped.enabled
  const global = rows.find((row) => row.key === key && row.member_id === null)
  if (global) return global.enabled
  return true
}

/** 当前模块开关配置归属的身份键；未登录或身份/Auth 尚未就绪时为空。 */
export function moduleFlagsIdentity(
  entered: boolean,
  authReady: boolean,
  isAdmin: boolean,
  memberId: string | null
): string {
  if (!entered || !authReady) return ''
  // 管理员恒不受模块开关限制，且 RLS 始终返回全部行，切换代看成员无需重新进入加载态。
  if (isAdmin) return 'admin'
  return `member:${memberId ?? ''}`
}
