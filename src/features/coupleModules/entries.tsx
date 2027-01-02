import { lazy } from 'react'
import type { ModuleKey } from '../../lib/modules'
import type { CoupleModuleContext, CoupleModuleEntry } from './context'
import { ModuleShell } from './shell'

/* 全部沿用 CouplePage 原有的 lazy 声明，chunk 拆分行为不变 */
const Star2048 = lazy(() => import('../../components/Star2048'))
const AnimalMatch = lazy(() => import('../../components/AnimalMatch'))
const WatermelonGame = lazy(() => import('../../components/WatermelonGame'))
const LightsOut = lazy(() => import('../../components/LightsOut'))
const EchoCavern = lazy(() => import('../../components/EchoCavern'))
const TankBattle = lazy(() => import('../../components/TankBattle'))
const SnakeBattle = lazy(() => import('../../components/SnakeBattle'))
const WeddingTopics = lazy(() => import('../../components/couple/WeddingTopics'))
const TimeCapsuleBoard = lazy(() => import('../../components/couple/TimeCapsule'))
const AlbumTimeline = lazy(() => import('../../components/couple/AlbumTimeline'))
const YearReviewBoard = lazy(() => import('../../components/couple/YearReviewBoard'))
const MealReportBoard = lazy(() => import('../../components/couple/MealReportBoard'))
const CoupleGoals = lazy(() => import('../../components/couple/CoupleGoals'))
const DoodleBoard = lazy(() => import('../../components/couple/DoodleBoard'))
const PuzzleBoard = lazy(() => import('../../components/couple/PuzzleBoard'))
const PointShop = lazy(() => import('../../components/couple/PointShop'))
const DishRankBoard = lazy(() => import('../../components/couple/DishRankBoard'))
const LocationTrackPage = lazy(() => import('../../pages/LocationTrackPage'))

const namesOf = (ctx: CoupleModuleContext) => ({
  [ctx.myId]: ctx.memberName,
  [ctx.friendId ?? '']: ctx.friendName,
})

/** 干饭四件套之外的「面板四件套」：myName 统一兜底 '我'（与原实现一致） */
const identityProps = (ctx: CoupleModuleContext) => ({
  memberId: ctx.memberId,
  friendId: ctx.friendId,
  myName: ctx.memberName || '我',
  friendName: ctx.friendName,
})

const weddingProps = (ctx: CoupleModuleContext) => ({
  state: ctx.weddingState,
  mutate: ctx.mutateWedding,
  saving: ctx.weddingSaving,
  memberId: ctx.memberId,
  myName: ctx.memberName || '我',
  friendName: ctx.friendName,
})

/**
 * 薄透传模块注册表：键 → entry。强耦合模块（truth/board/mines/quiz/scratch 等）不在此表，
 * 仍由 CouplePage 的条件块渲染；查表 miss 时与原实现一致（只显示返回按钮）。
 */
export const MODULE_COMPONENTS: Partial<Record<ModuleKey, CoupleModuleEntry>> = {
  star2048: {
    shell: { emoji: '✨', title: '星尘 2048', desc: '滑动合并方块，合出 2048 通关，还能继续往大合。' },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.star2048!.shell}>
        <Star2048 myId={ctx.myId} friendId={ctx.friendId ?? ''} names={namesOf(ctx)} />
      </ModuleShell>
    ),
  },
  animalmatch: {
    shell: {
      emoji: '🐾',
      title: '动物世界消消乐',
      desc: '点没被压住的牌收进 7 个卡槽，同种凑三张就消掉；卡槽塞满即结束。',
    },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.animalmatch!.shell}>
        <AnimalMatch myId={ctx.myId} friendId={ctx.friendId ?? ''} names={namesOf(ctx)} />
      </ModuleShell>
    ),
  },
  bigwatermelon: {
    shell: { emoji: '🍈', title: '合成大西瓜', desc: '点击屏幕放水果，一路合到大西瓜。' },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.bigwatermelon!.shell}>
        <WatermelonGame myId={ctx.myId} friendId={ctx.friendId ?? ''} names={namesOf(ctx)} />
      </ModuleShell>
    ),
  },
  lightsout: {
    shell: { emoji: '💡', title: '关灯挑战', desc: '点击任意格子，它和上下左右一起翻转亮灭，全部熄灭即胜利。' },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.lightsout!.shell}>
        <LightsOut />
      </ModuleShell>
    ),
  },
  echocavern: {
    shell: {
      emoji: '🕳️',
      title: '回声洞窟',
      desc: '白点是你，点击发出声波吸引影；捡齐蓝闪光点过关，别撞到游走的影。',
    },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.echocavern!.shell}>
        <EchoCavern />
      </ModuleShell>
    ),
  },
  tankbattle: {
    shell: { emoji: '💥', title: '坦克大战', desc: '同一个种子就是同一张地图：离线打人机，联网比谁先清完敌人。' },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.tankbattle!.shell}>
        {/* 原实现的 myName 兜底是「对方」，与其它块不同，保持不变 */}
        <TankBattle myId={ctx.myId} friendId={ctx.friendId ?? ''} friendName={ctx.friendName} myName={ctx.memberName || '对方'} />
      </ModuleShell>
    ),
  },
  snake: {
    shell: { emoji: '🐍', title: '贪食蛇大作战', desc: '冲刺耗长度和能量 · 撞对手反杀吞其一半 · 死亡掉落成食物' },
    render: (ctx) => (
      <ModuleShell ctx={ctx} shell={MODULE_COMPONENTS.snake!.shell}>
        <SnakeBattle myId={ctx.myId} friendId={ctx.friendId ?? ''} friendName={ctx.friendName} />
      </ModuleShell>
    ),
  },
  topics: { bare: true, render: (ctx) => <WeddingTopics {...weddingProps(ctx)} /> },
  capsule: { bare: true, render: (ctx) => <TimeCapsuleBoard {...weddingProps(ctx)} /> },
  timeline: {
    bare: true,
    render: (ctx) => (
      <AlbumTimeline isAdmin={ctx.isAdmin} memberId={ctx.memberId} friendIds={ctx.albumFriendIds} myName={ctx.memberName || '我'} friendName={ctx.friendName} />
    ),
  },
  review: {
    bare: true,
    render: (ctx) => (
      <YearReviewBoard {...identityProps(ctx)} weddingState={ctx.weddingState} weddingTotal={ctx.weddingTotal} />
    ),
  },
  mealReport: { bare: true, render: (ctx) => <MealReportBoard {...identityProps(ctx)} /> },
  goals: { bare: true, render: (ctx) => <CoupleGoals {...identityProps(ctx)} /> },
  doodle: { bare: true, render: (ctx) => <DoodleBoard {...identityProps(ctx)} /> },
  puzzle: { bare: true, render: (ctx) => <PuzzleBoard {...identityProps(ctx)} /> },
  points: { bare: true, render: (ctx) => <PointShop {...identityProps(ctx)} /> },
  dishRank: { bare: true, render: (ctx) => <DishRankBoard {...identityProps(ctx)} /> },
  locationTrack: {
    anchoredBare: true,
    enabled: (ctx) => ctx.canViewTrack,
    render: (ctx) => <LocationTrackPage embedded partnerName={ctx.friendName} />,
  },
}
