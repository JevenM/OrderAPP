import { Suspense, lazy } from 'react'
import { REQUIRED_SLOTS } from '../../lib/mealSlots'
import type { LoveTreeStage } from '../../lib/loveTree'
import type { Meal } from '../../lib/types'
import MealCheck from './MealCheck'

const LoveTree = lazy(() => import('../../components/LoveTree'))

export interface LoveModuleProps {
  moduleFocus: boolean
  loveUnlocked: boolean
  loveMessage: string
  unlockBloom: boolean
  myMeals: Meal[]
  peerMeals: Meal[]
  friendId: string | null
  friendName: string
  mealNudgeCooldown: boolean
  onNudgePeer: () => void
  onGoMeals: () => void
  treeStreak: number
  treeWater: number
  treeWateredMine: boolean
  treeWateredPeer: boolean
  treeStage: LoveTreeStage
  treeNext: LoveTreeStage | null
  treeNextGap: number | null
  treeProgress: number
  treeDormant: boolean
  memberId: string | null
}

/**
 * 情话与爱心树特性切片：两人今日三餐全部打卡后同步解锁。
 * 未解锁时情话高斯模糊、爱心树完全不挂载（不加载 3D 与历史数据），节省资源。
 */
export default function LoveModule({
  moduleFocus,
  loveUnlocked,
  loveMessage,
  unlockBloom,
  myMeals,
  peerMeals,
  friendId,
  friendName,
  mealNudgeCooldown,
  onNudgePeer,
  onGoMeals,
  treeStreak,
  treeWater,
  treeWateredMine,
  treeWateredPeer,
  treeStage,
  treeNext,
  treeNextGap,
  treeProgress,
  treeDormant,
  memberId,
}: LoveModuleProps) {
  return (
    <section id="couple-active-module" className={`card space-y-3${moduleFocus ? ' module-focus' : ''}`}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold">💌 情话与爱心树</h3>
          <p className="text-[11px] text-slate-400">
            {loveUnlocked ? '今日三餐打卡齐，情话与爱心树已同步解锁' : '🔐 两人完成今日三餐打卡，同步解锁情话与爱心树'}
          </p>
        </div>
        <span
          className={`chip shrink-0 ${
            loveUnlocked
              ? 'border-amber-200 bg-amber-50 text-amber-600'
              : 'border-slate-200 bg-slate-50 text-slate-400'
          }`}
        >
          {loveUnlocked ? '🔓 已解锁' : '🔒 未解锁'}
        </span>
      </div>

      {/* 今日情话：未解锁时高斯模糊，完全看不出文字，不剧透 */}
      <div
        className={`rounded-2xl p-5 text-center text-base leading-relaxed ${
          loveUnlocked
            ? `bg-gradient-to-r from-rose-50 to-orange-50 text-rose-700${unlockBloom ? ' animate-unlock-bloom' : ''}`
            : 'relative overflow-hidden bg-slate-50'
        }`}
      >
        <span
          className={`transition-all duration-700 ease-out ${loveUnlocked ? 'opacity-100' : 'love-locked-blur'}`}
          aria-hidden={!loveUnlocked}
        >
          “{loveMessage}”
        </span>
        {!loveUnlocked && (
          <span className="mt-2 block text-[11px] text-slate-400">完成两人三餐打卡后揭晓这句情话</span>
        )}
      </div>

      {!loveUnlocked && (
        <div className="space-y-2 rounded-2xl bg-slate-50 p-4">
          <MealCheck label="我的打卡" list={myMeals} />
          {friendId ? (
            <MealCheck label={`${friendName}的打卡`} list={peerMeals} />
          ) : (
            <p className="text-center text-[11px] text-slate-400">先添加好友，才能一起解锁情话和爱心树哦</p>
          )}
          {REQUIRED_SLOTS.filter((slot) => myMeals.some((m) => m.slot === slot)).length < REQUIRED_SLOTS.length ? (
            <button className="btn-soft w-full" onClick={onGoMeals}>
              去完成我的三餐打卡
            </button>
          ) : (
            friendId && (
              <button
                className="btn-soft w-full disabled:cursor-not-allowed disabled:opacity-40"
                disabled={mealNudgeCooldown}
                onClick={onNudgePeer}
              >
                {mealNudgeCooldown ? '刚刚已经催过啦，稍等一会～' : `💌 催 ${friendName} 去打卡`}
              </button>
            )
          )}
        </div>
      )}

      {/* 🌳 爱心树：仅解锁后挂载，不渲染 3D 画布与数据请求，节省资源 */}
      {loveUnlocked && (
        <div className={`space-y-3 border-t border-slate-100 pt-3${unlockBloom ? ' animate-unlock-bloom' : ''}`}>
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h4 className="break-words font-semibold">🌳 我们的爱心树</h4>
              <p className="text-[11px] text-slate-400">每天两人都打完三餐，就能给树浇两次水</p>
            </div>
            <span className="chip shrink-0 border-rose-200 bg-rose-50 text-rose-600">连续 {treeStreak} 天</span>
          </div>

          <Suspense fallback={<div className="skeleton h-56 w-full animate-fade rounded-2xl" aria-label="加载中" role="status" />}>
            <LoveTree
              streak={treeStreak}
              water={treeWater}
              wateredMine={treeWateredMine}
              wateredPeer={treeWateredPeer}
              memberId={memberId}
              friendId={friendId}
            />
          </Suspense>

          <div className="space-y-2 rounded-xl bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-semibold text-slate-700">
                {treeStage.emoji} {treeStage.name}
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">
                {treeNext && treeNextGap !== null ? `再浇 ${treeNextGap} 次水 → ${treeNext.name}` : '已经长到最高阶段'}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-400 to-pink-500 transition-all duration-500"
                style={{ width: `${Math.round(treeProgress * 100)}%` }}
              />
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">
              {treeDormant
                ? '连续中断了，叶子掉了一大半 —— 树还在这儿，也已经长这么大了，重新连起来就又会枝繁叶茂。'
                : treeStage.hint}
            </p>
          </div>

          {/* 今日浇水：两滴水，谁打完三餐谁那滴就亮起来往下落 */}
          <div className="flex gap-2">
            {(
              [
                { label: '我', on: treeWateredMine },
                { label: friendName || 'TA', on: treeWateredPeer },
              ] as const
            ).map(({ label, on }, i) => (
              <div
                key={i}
                className={`flex min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-2 py-2 text-[11px] ${
                  on ? 'bg-sky-50 text-sky-600' : 'bg-slate-50 text-slate-400'
                }`}
              >
                <span className="shrink-0">{on ? '💧' : '🍃'}</span>
                <span className="min-w-0 truncate">{label}今日{on ? '已浇水' : '还没浇水'}</span>
              </div>
            ))}
          </div>
          <p className="text-center text-[11px] text-slate-400">
            累计浇水 {treeWater} 次 · 树的大小和阶段都按它算，不会因断签倒退
          </p>
        </div>
      )}
    </section>
  )
}
