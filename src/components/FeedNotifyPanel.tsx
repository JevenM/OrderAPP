import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { listFeedNotifications, markFeedNotificationRead, markFeedNotificationsReadAll, type FeedNotificationRow } from '../lib/db'
import { timeCn } from '../lib/date'
import { isNoticeVisible } from '../lib/noticeVisibility'
import { useModuleFlags } from '../store/moduleFlags'
import { useUnread, useUnreadBellCount } from '../store/unread'
import { EmptyState, SkeletonList } from './States'
import Pager from './Pager'

const ICON: Record<string, string> = { post: '📸', like: '❤️', comment: '💬', reply: '↩️', quiz: '💞', truth: '🎲', together: '💕', chat: '💌', board: '🎯', mines: '💣', wufu: '♟️', gomoku: '⚫', tank: '💥', watermelon: '🍉', dice: '🎲', love: '💌', 'love-unlocked': '💖', scratch: '🎫', countdown: '⏳', 'game-pass': '🎮', 'meal-report': '🍚', 'capsule-open': '💌', doodle: '🎨', puzzle: '🧩', order: '🍽️' }
/** 全部消息视图：一次只取最新的 30 条（不查全表总数），在这 30 条内本地分页 */
const FULL_SIZE = 30
/** 全部消息视图每页显示条数（30 条最新消息 → 最多 3 页） */
const PAGE_SIZE = 10
const PREVIEW_SIZE = 5

type View = 'preview' | 'all'

export default function FeedNotifyPanel({ identity, onClose }: { identity: string; onClose: () => void }) {
  const navigate = useNavigate()
  const { isEnabled } = useModuleFlags()
  const { refresh } = useUnread()
  const unread = useUnreadBellCount()
  const [items, setItems] = useState<FeedNotificationRow[] | null>(null)
  const [view, setView] = useState<View>('preview')
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [markingAll, setMarkingAll] = useState(false)

  /**
   * 统一加载入口：preview 视图取前 5 条（带 hasMore 用于判断「展开全部」）；
   * all 视图一次取最新的 30 条，之后翻页纯本地，不再打网络也不查全表总数。
   */
  const loadPage = useCallback(async (_nextPage: number, targetView: View) => {
    setItems(null)
    try {
      if (targetView === 'preview') {
        // preview：多拉几条抵消被模块开关隐藏的消息，再判断是否还有更多
        const rows = await listFeedNotifications(identity, PREVIEW_SIZE + 6, 0)
        const visible = rows.filter((n) => isNoticeVisible(n, isEnabled))
        setHasMore(visible.length > PREVIEW_SIZE || rows.length === PREVIEW_SIZE + 6)
        setItems(visible.slice(0, PREVIEW_SIZE))
      } else {
        const rows = await listFeedNotifications(identity, FULL_SIZE, 0)
        setItems(rows.filter((n) => isNoticeVisible(n, isEnabled)))
      }
    } catch {
      setItems([])
      setHasMore(false)
    }
  }, [identity, isEnabled])

  const switchView = (targetView: View) => {
    setView(targetView)
    setPage(0)
    void loadPage(0, targetView)
  }

  /** 一键把当前身份所有未读消息全部标记已读，并消除铃铛角标 */
  const markAllRead = async () => {
    if (!unread || markingAll) return
    setMarkingAll(true)
    try {
      // 本地先把面板里的未读都标上已读，避免视觉抖动
      setItems((current) => current?.map((item) => (item.read_at ? item : { ...item, read_at: new Date().toISOString() })) ?? null)
      await markFeedNotificationsReadAll(identity)
      await refresh()
    } finally {
      setMarkingAll(false)
    }
  }

  useEffect(() => {
    void loadPage(0, 'preview')
  }, [loadPage])

  const openNotice = async (notice: FeedNotificationRow) => {
    if (!notice.read_at) {
      setItems((current) => current?.map((item) => item.id === notice.id ? { ...item, read_at: new Date().toISOString() } : item) ?? null)
      try {
        await markFeedNotificationRead(identity, notice.id)
        refresh()
      } catch {
        // Keep the local read state; the unread count refreshes on its next poll.
      }
    }
    onClose()
    // 按通知类型跳转到对应页面，并带上定位参数：
    // quiz → 互动空间弹出抉择揭晓；truth/chat/board/mines → 互动空间直接打开对应模块；
    // 跳转带上 focus=1，模块打开后高亮 + 滚动定位，提示用户「要看的是这里」；
    // post / like / comment / reply → 饭圈定位到对应动态并高亮
    if (notice.type === 'quiz') {
      navigate(`/couple${notice.post_id ? `?quiz=${encodeURIComponent(notice.post_id)}` : ''}`)
    } else if (notice.type === 'truth') {
      navigate('/couple?module=truth&focus=1')
    } else if (notice.type === 'chat') {
      navigate('/couple?module=chat&focus=1')
    } else if (notice.type === 'board') {
      navigate('/couple?module=board&focus=1')
    } else if (notice.type === 'mines') {
      navigate('/couple?module=mines&focus=1')
    } else if (notice.type === 'wufu') {
      navigate('/couple?module=wufu&focus=1')
    } else if (notice.type === 'gomoku') {
      navigate('/couple?module=gomoku&focus=1')
    } else if (notice.type === 'tank') {
      // 坦克大战开局：点击直达坦克大战模块（模块 key 是 tankbattle）
      navigate('/couple?module=tankbattle&focus=1')
    } else if (notice.type === 'doodle') {
      // 接力画画交棒：点击直达画画模块
      navigate('/couple?module=doodle&focus=1')
    } else if (notice.type === 'puzzle') {
      // 拼图接力轮次 / 完成：点击直达拼图模块
      navigate('/couple?module=puzzle&focus=1')
    } else if (notice.type === 'watermelon') {
      navigate('/couple?module=watermelon&focus=1')
    } else if (notice.type === 'dice') {
      navigate('/couple?module=dice&focus=1')
    } else if (notice.type === 'love' || notice.type === 'love-unlocked') {
      navigate('/couple?module=love&focus=1')
    } else if (notice.type === 'scratch') {
      navigate('/couple?module=scratch&focus=1')
    } else if (notice.type === 'countdown') {
      navigate('/couple?module=countdown&focus=1')
    } else if (notice.type === 'game-pass') {
      navigate('/couple?module=star2048&focus=1')
    } else if (notice.type === 'meal-report') {
      // 三餐报告：直达互动页的报告模块；post_id 是去重业务键，不是动态 id，别当 post 跳饭圈
      navigate('/couple?module=mealReport&focus=1')
    } else if (notice.type === 'capsule-open') {
      // 时光胶囊开封：直达「时间胶囊」模块并高亮这封信（post_id 即胶囊 id）
      navigate(`/couple?module=capsule${notice.post_id ? `&capsuleId=${encodeURIComponent(notice.post_id)}` : ''}&focus=1`)
    } else if (notice.type === 'order') {
      // 情侣订单：直达「干饭 → 订单」接单 / 看进度
      navigate('/dining?tab=orders')
    } else if (notice.type === 'comment' || notice.type === 'reply') {
      // 评论 / 回复：进入被评论的那条动态（FeedPage 会滚动定位并高亮）
      navigate(`/feed${notice.post_id ? `?post=${encodeURIComponent(notice.post_id)}` : ''}`)
    } else if (notice.type === 'together') {
      // 同在检测的入口 💕 就在顶栏，任何页面都有，留在当前页即可
    } else {
      navigate(`/feed${notice.post_id ? `?post=${encodeURIComponent(notice.post_id)}` : ''}`)
    }
  }

  return (
    <div className="absolute right-3 top-full z-40 mt-1.5 flex max-h-[75vh] w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
      <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
        <div className="flex gap-3 text-xs font-semibold">
          <button className={view === 'preview' ? 'text-brand-600' : 'text-slate-400'} onClick={() => switchView('preview')}>最近消息</button>
          <button className={view === 'all' ? 'text-brand-600' : 'text-slate-400'} onClick={() => switchView('all')}>全部消息</button>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="text-2xs text-brand-500 active:text-brand-600 disabled:text-slate-300"
            disabled={!unread || markingAll}
            onClick={() => void markAllRead()}
          >
            {markingAll ? '标记中…' : '全部已读'}
          </button>
          <button className="text-2xs text-slate-400 active:text-brand-500" onClick={onClose}>关闭</button>
        </div>
      </div>

      <div className="touch-scroll min-h-0 flex-1 overflow-y-auto">
        {items === null && <SkeletonList rows={3} compact />}
        {items !== null && items.length === 0 && <EmptyState icon="🔔" title="还没有消息" compact />}
        {items !== null && (view === 'preview' ? items : items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)).map((notice) => (
          <button
            key={notice.id}
            className={`flex w-full items-start gap-2 border-b border-slate-50 px-3 py-2.5 text-left last:border-0 active:bg-brand-50 ${notice.read_at ? 'bg-white' : 'bg-brand-50/70'}`}
            onClick={() => void openNotice(notice)}
          >
            <span className="text-base leading-5">{ICON[notice.type] ?? '🔔'}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className={`block min-w-0 flex-1 truncate text-xs font-medium ${notice.read_at ? 'text-slate-500' : 'text-slate-800'}`}>{notice.title}</span>
                {!notice.read_at && <span className="badge shrink-0 px-1.5">未读</span>}
                {notice.read_at && <span className="shrink-0 text-2xs text-slate-300">已读</span>}
              </span>
              {notice.body && <span className="mt-0.5 block truncate text-2xs text-slate-400">{notice.body}</span>}
              <span className="mt-0.5 block text-2xs text-slate-300">{timeCn(notice.created_at)}</span>
            </span>
          </button>
        ))}
      </div>

      {view === 'preview' && hasMore && (
        <button className="border-t border-slate-100 py-2 text-xs text-brand-600" onClick={() => switchView('all')}>展开全部消息</button>
      )}
      {view === 'all' && items !== null && items.length > 0 && (
        <div className="px-3 py-2">
          <Pager
            page={page}
            total={items.length}
            pageSize={PAGE_SIZE}
            onChange={setPage}
            totalLabel={`最新 ${items.length} 条${items.length >= FULL_SIZE ? '（仅取最新 30 条）' : ''}`}
          />
        </div>
      )}
    </div>
  )
}
