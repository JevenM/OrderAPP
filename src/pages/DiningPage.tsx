import { Suspense, lazy, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { EmptyState, PageFallback } from '../components/States'
import type { ModuleKey } from '../lib/modules'
import { useModuleFlags } from '../store/moduleFlags'

/*
 * 「干饭」整合页：把 点菜 / 三餐 / 饭圈 / 订单 四个一级入口收进一张页，
 * 用顶部分段Tab切换，tab 状态同步到 URL（?tab=order|meals|feed|orders），
 * 旧链接 / 深链（通知跳转）通过 App.tsx 的重定向无损到达。
 * 每个子 tab 受管理员模块开关控制，关闭后入口隐藏并回退到首个可见 tab。
 */
const OrderPage = lazy(() => import('./OrderPage'))
const MealLogPage = lazy(() => import('./MealLogPage'))
const FeedPage = lazy(() => import('./FeedPage'))
const OrdersPage = lazy(() => import('./OrdersPage'))

const TABS = [
  { id: 'order', moduleKey: 'diningOrder', label: '点菜', emoji: '🧾', hint: '想吃什么点起来' },
  { id: 'meals', moduleKey: 'diningMeals', label: '三餐', emoji: '🍚', hint: '按时打卡吃饭' },
  { id: 'feed', moduleKey: 'diningFeed', label: '饭圈', emoji: '📸', hint: '你们的美食动态' },
  { id: 'orders', moduleKey: 'diningOrders', label: '订单', emoji: '📦', hint: '双方订单与进度' },
] as const

type TabId = (typeof TABS)[number]['id']

export default function DiningPage() {
  const [params, setParams] = useSearchParams()
  const { isEnabled } = useModuleFlags()

  const visibleTabs = useMemo(() => TABS.filter((t) => isEnabled(t.moduleKey as ModuleKey)), [isEnabled])
  const tabRaw = params.get('tab')
  const requested: TabId = TABS.some((t) => t.id === tabRaw) ? (tabRaw as TabId) : 'meals'
  // 请求的 tab 被关闭时回退到首个可见 tab，覆盖默认落地、旧链接与通知深链
  const tab: TabId | null = visibleTabs.some((t) => t.id === requested) ? requested : (visibleTabs[0]?.id ?? null)

  const switchTab = (id: TabId) => {
    if (!visibleTabs.some((t) => t.id === id)) return
    const next = new URLSearchParams(params)
    next.set('tab', id)
    setParams(next, { replace: true })
  }

  const activeTab = visibleTabs.find((t) => t.id === tab)
  const activeIndex = visibleTabs.findIndex((t) => t.id === tab)

  if (!visibleTabs.length) {
    return (
      <div className="pb-4">
        <EmptyState icon="🍚" title="干饭子模块暂未开放" hint="管理员可在「管理总览 → 模块管理」中重新开启" />
      </div>
    )
  }

  return (
    <div className="pb-4">
      {/* 分段控制：粘性吸顶避让 55px 顶栏（top-0 会被固定顶栏遮住半条） */}
      <div className="sticky top-[55px] z-10 -mx-4 mb-3 border-b border-brand-100 bg-white/95 px-4 pb-2 pt-3 backdrop-blur">
        <div className="seg relative mx-auto max-w-md">
          {/* 滑动高亮：白色胶囊平滑滑到当前可见 tab，宽度随可见数量自适应 */}
          <span
            aria-hidden
            className="absolute inset-y-1 left-1 rounded-lg bg-white shadow-sm transition-transform duration-300 ease-out"
            style={{
              width: `calc((100% - 0.5rem) / ${visibleTabs.length})`,
              transform: `translateX(${activeIndex * 100}%)`,
            }}
          />
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`seg-btn relative z-10 ${t.id === tab ? 'font-semibold text-brand-600' : 'text-slate-400'}`}
            >
              <span className={`text-base leading-none transition-transform duration-200 ${t.id === tab ? 'scale-110' : ''}`}>
                {t.emoji}
              </span>
              {t.label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-center text-2xs text-slate-300">{activeTab?.hint}</p>
      </div>

      <Suspense fallback={<PageFallback />}>
        <div key={tab} className="animate-view-in">
          {tab === 'order' && <OrderPage />}
          {tab === 'meals' && <MealLogPage />}
          {tab === 'feed' && <FeedPage />}
          {tab === 'orders' && <OrdersPage />}
        </div>
      </Suspense>
    </div>
  )
}
