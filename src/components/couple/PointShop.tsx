import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getPointWallet,
  listPointLogs,
  listPointOrders,
  redeemPointOrder,
  rejectPointOrder,
  setPointOrderStatus,
  settleDailyPoints,
  type PointLogRow,
  type PointOrderRow,
  type PointWallet,
} from '../../lib/db'
import {
  POINT_ORDER_STATUS_TEXT,
  POINT_RULES,
  REWARD_TEMPLATES,
  canRedeem,
  formatPoints,
  normalizeCost,
  type DailyPointItem,
  type RewardTemplate,
} from '../../lib/points'
import { timeCn } from '../../lib/date'
import { POLL, useRealtime } from '../../lib/realtime'
import { Modal, useConfirm } from '../Modal'
import { EmptyState, SkeletonList } from '../States'
import { useToast } from '../Toast'

const CUSTOM_EMOJI = ['🎁', '🍰', '🎬', '🛌', '🧸', '💆']

const emptyWallet = (): PointWallet => ({
  member_a: '',
  member_b: '',
  balance: 0,
  total_earned: 0,
  settled_on: null,
  updated_at: '',
})

/**
 * 爱的积分小卖部：一起赚分，兑换对方做一件事。
 *
 * 结算很省：进入时结算一次当天（三餐 / 完成订单 / 留言 / 目标打卡），
 * 一天只有一条汇总流水；兑换单只存标题与价格快照，商品模板写在前端。
 */
export default function PointShop({
  memberId,
  friendId,
  myName,
  friendName,
}: {
  memberId: string | null
  friendId: string | null
  myName: string
  friendName: string
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const pair = useMemo(
    () => (memberId && friendId ? ([memberId, friendId].sort() as [string, string]) : null),
    [memberId, friendId]
  )

  const [wallet, setWallet] = useState<PointWallet>(emptyWallet)
  const [logs, setLogs] = useState<PointLogRow[]>([])
  const [orders, setOrders] = useState<PointOrderRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [todayEarned, setTodayEarned] = useState<number>(0)
  const [todayItems, setTodayItems] = useState<DailyPointItem[]>([])
  const [ruleOpen, setRuleOpen] = useState(false)

  const [customOpen, setCustomOpen] = useState(false)
  const [form, setForm] = useState({ emoji: '🎁', title: '', cost: '60' })

  const load = useCallback(
    async (silent = false) => {
      if (!pair) {
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      try {
        const [w, l, o] = await Promise.all([
          getPointWallet(pair[0], pair[1]),
          listPointLogs(pair[0], pair[1]),
          listPointOrders(pair[0], pair[1]),
        ])
        setWallet(w)
        setLogs(l)
        setOrders(o)
      } catch (e) {
        toast.show(e instanceof Error ? e.message : '加载积分失败', 'err')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [pair, toast]
  )

  // 首次进入结算当天；已经结算过就不会重复加钱
  useEffect(() => {
    let live = true
    void (async () => {
      if (!pair) {
        setLoading(false)
        return
      }
      try {
        const res = await settleDailyPoints(pair[0], pair[1], memberId)
        if (live && res.earned > 0) {
          setTodayEarned(res.earned)
          setTodayItems(res.items.filter((i) => i.points > 0))
          toast.show(`今天一起攒了 ${res.earned} 分 🎉`)
        }
      } catch (e) {
        if (live) toast.show(e instanceof Error ? e.message : '结算积分失败', 'err')
      }
      if (live) await load()
    })()
    return () => { live = false }
  }, [pair, memberId, load, toast])

  useRealtime(
    useMemo(() => `couple-points:${pair ? pair.join(':') : 'none'}`, [pair]),
    [
      { table: 'couple_point_orders', on: () => void load(true) },
      { table: 'couple_point_logs', on: () => void load(true) },
    ],
    { enabled: !!pair, pollMs: POLL.warm, pair, onPoll: () => void load(true) }
  )

  const doRedeem = async (tpl: RewardTemplate) => {
    if (!pair || !memberId) return
    if (!canRedeem(wallet.balance, tpl.cost)) {
      toast.show(`积分还不够，还差 ${tpl.cost - wallet.balance} 分`, 'err')
      return
    }
    if (!(await confirm(`用 ${tpl.cost} 积分兑换「${tpl.title}」？等 ${friendName} 接单`))) return
    setBusy(`buy:${tpl.title}`)
    try {
      const res = await redeemPointOrder({
        userA: pair[0],
        userB: pair[1],
        me: memberId,
        title: tpl.title,
        emoji: tpl.emoji,
        cost: tpl.cost,
      })
      setWallet(res.wallet)
      if (!res.ok) toast.show(res.message ?? '兑换失败', 'err')
      else toast.show('下单了，等 TA 接单 🎁')
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '兑换失败', 'err')
    } finally {
      setBusy('')
    }
  }

  const submitCustom = async () => {
    if (!pair || !memberId) return
    const cost = normalizeCost(form.cost)
    if (!form.title.trim()) return toast.show('先写想兑换什么', 'err')
    if (!cost) return toast.show('价格填 1..9999 的整数', 'err')
    if (!canRedeem(wallet.balance, cost)) {
      return toast.show(`积分还不够，还差 ${cost - wallet.balance} 分`, 'err')
    }
    setBusy('custom')
    try {
      const res = await redeemPointOrder({
        userA: pair[0],
        userB: pair[1],
        me: memberId,
        title: form.title,
        emoji: form.emoji,
        cost,
      })
      setWallet(res.wallet)
      if (!res.ok) toast.show(res.message ?? '兑换失败', 'err')
      else {
        setCustomOpen(false)
        setForm({ emoji: '🎁', title: '', cost: '60' })
        toast.show('下单了，等 TA 接单 🎁')
      }
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '兑换失败', 'err')
    } finally {
      setBusy('')
    }
  }

  const changeStatus = async (
    order: PointOrderRow,
    from: 'pending' | 'accepted',
    to: 'accepted' | 'done'
  ) => {
    setBusy(order.id)
    try {
      const ok = await setPointOrderStatus(order.id, from, to)
      if (!ok) toast.show('这张单刚被处理过，已经刷新')
      await load(true)
      if (ok && to === 'accepted') toast.show('接了！记得兑现承诺 😉')
      if (ok && to === 'done') toast.show('兑现完成，积分花得值')
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '操作失败', 'err')
    } finally {
      setBusy('')
    }
  }

  const cancelOrder = async (order: PointOrderRow) => {
    if (!pair) return
    if (!(await confirm(`取消「${order.title}」？${order.cost} 积分会退回`))) return
    setBusy(order.id)
    try {
      const ok = await rejectPointOrder(pair[0], pair[1], order, memberId)
      if (!ok) toast.show('这张单已经不能取消了，刷新看看')
      else toast.show(`已取消，${order.cost} 分退回`)
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '取消失败', 'err')
    } finally {
      setBusy('')
    }
  }

  const mine = (order: PointOrderRow) => order.created_by === memberId
  const pendingOthers = orders.filter((o) => o.status === 'pending' && !mine(o))

  if (!pair) {
    return <EmptyState icon="🏪" title="还没有绑定另一半" hint="绑定之后才能一起攒积分" />
  }

  if (loading) {
    return <SkeletonList rows={3} variant="card" />
  }

  if (!wallet.updated_at) {
    return (
      <EmptyState
        icon="🏪"
        title="小卖部还没开门"
        hint={
          <span className="space-y-1">
            <span className="block">小卖部正在准备中，请稍后刷新这一页。</span>
            {import.meta.env.DEV && (
              <span className="block text-2xs text-slate-400">
                开发提示：请在 Supabase 执行 0054 迁移（couple_points 等表），再刷新。
              </span>
            )}
          </span>
        }
      />
    )
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold">🏪 爱的积分小卖部</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              一起赚、一起花：三餐、订单、留言、打卡都会自动攒分
            </p>
          </div>
          <span className="chip shrink-0 border-amber-200 bg-amber-50 text-amber-600">每日结算</span>
        </div>

        <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-rose-50 p-4 dark:from-amber-500/10 dark:to-rose-500/10">
          <div className="flex items-end gap-1">
            <span className="text-3xl font-bold text-amber-600">{formatPoints(wallet.balance)}</span>
            <span className="pb-1 text-xs text-slate-500">分可用</span>
          </div>
          <p className="mt-1 text-2xs text-slate-500">
            累计赚了 {formatPoints(wallet.total_earned)} 分 · 每天首次打开自动结算当天
          </p>
          {todayEarned > 0 && (
            <p className="mt-2 animate-pop-in text-2xs text-rose-600">
              今天 +{todayEarned} 分：{todayItems.map((i) => `${i.label} ${i.count}`).join(' · ')}
            </p>
          )}
        </div>

        <button
          type="button"
          className="text-2xs text-slate-400 underline"
          onClick={() => setRuleOpen((v) => !v)}
        >
          {ruleOpen ? '收起计分规则' : '怎么赚分？'}
        </button>
        {ruleOpen && (
          <ul className="space-y-1 rounded-xl bg-slate-50 p-3 text-2xs text-slate-500 dark:bg-slate-800">
            {POINT_RULES.map((r) => (
              <li key={r.kind} className="flex justify-between gap-2">
                <span>{r.label}</span>
                <span className="text-slate-400">
                  每{r.unit} {r.per} 分 · 单日上限 {r.cap}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-slate-600 dark:text-slate-300">🎁 货架</h4>
          <button type="button" className="text-2xs text-brand-600 underline" onClick={() => setCustomOpen(true)}>
            自定义兑换
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {REWARD_TEMPLATES.map((tpl) => {
            const affordable = canRedeem(wallet.balance, tpl.cost)
            return (
              <button
                key={tpl.title}
                type="button"
                disabled={!affordable || busy === `buy:${tpl.title}`}
                className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition active:scale-[0.98] disabled:opacity-50"
                onClick={() => void doRedeem(tpl)}
              >
                <span className="text-xl">{tpl.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                    {tpl.title}
                  </span>
                  <span className="text-2xs text-amber-600">{tpl.cost} 分</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="card space-y-2">
        <h4 className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          🧾 兑换单
          {pendingOthers.length > 0 && (
            <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {pendingOthers.length}
            </span>
          )}
        </h4>
        {orders.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">还没有兑换过，去挑一个奖励吧</p>
        ) : (
          <ul className="space-y-2">
            {orders.map((order) => {
              const isMine = mine(order)
              return (
                <li key={order.id} className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs dark:bg-slate-800">
                  <div className="flex items-start gap-2">
                    <span className="text-lg">{order.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-700 dark:text-slate-200">{order.title}</p>
                      <p className="mt-0.5 text-2xs text-slate-400">
                        {isMine ? `${myName} 兑换` : `${friendName} 兑换`} · {order.cost} 分 ·{' '}
                        {timeCn(order.created_at)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${
                        order.status === 'pending'
                          ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/10'
                          : order.status === 'accepted'
                            ? 'bg-brand-50 text-brand-600'
                            : order.status === 'done'
                              ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10'
                              : 'bg-slate-100 text-slate-400 dark:bg-slate-700'
                      }`}
                    >
                      {POINT_ORDER_STATUS_TEXT[order.status]}
                    </span>
                  </div>

                  {(order.status === 'pending' || order.status === 'accepted') && (
                    <div className="mt-2 flex gap-2">
                      {order.status === 'pending' && !isMine && (
                        <>
                          <button
                            type="button"
                            className="btn flex-1 py-1 text-2xs"
                            disabled={busy === order.id}
                            onClick={() => void changeStatus(order, 'pending', 'accepted')}
                          >
                            接单
                          </button>
                          <button
                            type="button"
                            className="btn-ghost flex-1 py-1 text-2xs"
                            disabled={busy === order.id}
                            onClick={() => void cancelOrder(order)}
                          >
                            这次先不了
                          </button>
                        </>
                      )}
                      {order.status === 'pending' && isMine && (
                        <button
                          type="button"
                          className="btn-ghost flex-1 py-1 text-2xs"
                          disabled={busy === order.id}
                          onClick={() => void cancelOrder(order)}
                        >
                          取消并退回积分
                        </button>
                      )}
                      {order.status === 'accepted' && !isMine && (
                        <button
                          type="button"
                          className="btn flex-1 py-1 text-2xs"
                          disabled={busy === order.id}
                          onClick={() => void changeStatus(order, 'accepted', 'done')}
                        >
                          已完成，兑现啦
                        </button>
                      )}
                      {order.status === 'accepted' && isMine && (
                        <p className="text-2xs text-slate-400">等 {friendName} 兑现后点完成</p>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {logs.length > 0 && (
        <section className="card space-y-2">
          <h4 className="text-sm font-semibold text-slate-600 dark:text-slate-300">📈 最近流水</h4>
          <ul className="space-y-1">
            {logs.map((log) => (
              <li key={log.id} className="flex items-center gap-2 text-2xs text-slate-500">
                <span className="w-14 shrink-0 text-slate-400">{log.day.slice(5)}</span>
                <span className="min-w-0 flex-1 truncate">{log.reason || '每日结算'}</span>
                <span className={log.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                  {log.delta >= 0 ? `+${log.delta}` : log.delta}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={customOpen} onClose={() => setCustomOpen(false)} title="自定义兑换" className="max-w-sm">
        <div className="space-y-3 px-5 pb-5">
          <div className="grid grid-cols-6 gap-2">
            {CUSTOM_EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                className={`grid h-10 w-full place-items-center rounded-xl border text-lg ${
                  form.emoji === e ? 'border-brand-300 bg-brand-50' : 'border-slate-200'
                }`}
                onClick={() => setForm((f) => ({ ...f, emoji: e }))}
              >
                {e}
              </button>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">想兑换什么</span>
            <input
              className="input"
              maxLength={40}
              value={form.title}
              placeholder="例如：陪我看一场电影"
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-slate-500">需要多少积分（现有 {formatPoints(wallet.balance)}）</span>
            <input
              className="input"
              inputMode="numeric"
              value={form.cost}
              onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))}
            />
          </label>
          <button type="button" className="btn w-full" disabled={busy === 'custom'} onClick={() => void submitCustom()}>
            {busy === 'custom' ? '兑换中…' : '用积分兑换'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
