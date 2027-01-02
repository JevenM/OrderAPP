import type { ReactNode } from 'react'
import type { CoupleWeddingState } from '../../lib/db/core'

/** 注册表分发时可用的一切页面级数据与回调；entry 的 render 只消费自己需要的那部分 */
export interface CoupleModuleContext {
  memberId: string | null
  /** 登录者 id（ CouplePage 顶层兜底过，永不为空字符串语义） */
  myId: string
  memberName: string
  friendId: string | null
  friendName: string
  isAdmin: boolean
  /** 通知深链 ?module=xxx&focus=1 的高亮标记，4.2s 自动复位 */
  moduleFocus: boolean
  /** 备婚 jsonb（台账 / 胶囊 / 年度回顾共用） */
  weddingState: CoupleWeddingState | null
  weddingTotal: number
  mutateWedding: (change: (draft: CoupleWeddingState) => void) => Promise<void>
  weddingSaving: boolean
  /** 相册 / 时间线只收这两个人的带图动态 */
  albumFriendIds: string[]
  /** 位置轨迹单向可见授权 */
  canViewTrack: boolean
}

/** A 组游戏块的同构标题卡 */
export interface CoupleModuleShell {
  emoji: string
  title: string
  desc: string
}

export interface CoupleModuleEntry {
  /** 提供即渲染同构 section 外壳 + 标题卡 */
  shell?: CoupleModuleShell
  /** 不渲染任何外壳，直接输出组件（topics 等面板块现状） */
  bare?: boolean
  /** bare 但保留 id + module-focus 的轻量 div 外壳（locationTrack 现状） */
  anchoredBare?: boolean
  /** 额外门控（如位置轨迹的单向可见授权） */
  enabled?: (ctx: CoupleModuleContext) => boolean
  render: (ctx: CoupleModuleContext) => ReactNode
}
