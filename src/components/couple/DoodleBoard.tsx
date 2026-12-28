import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ensureCoupleDoodle,
  getCoupleDoodle,
  notifyDoodleTurn,
  resetCoupleDoodle,
  saveDoodleStrokes,
  submitDoodleTurn,
  type DoodleRow,
} from '../../lib/db'
import {
  DOODLE_COLORS,
  DOODLE_MAX_STROKES,
  DOODLE_STROKES_PER_TURN,
  DOODLE_WIDTHS,
  appendStroke,
  doodleFull,
  doodleRounds,
  doodleSide,
  isMyTurn,
  toCanvasPoint,
  turnStrokesOf,
  type DoodleStroke,
} from '../../lib/doodle'
import { POLL, useRealtime } from '../../lib/realtime'
import { useConfirm } from '../Modal'
import { EmptyState, SkeletonList } from '../States'
import { useToast } from '../Toast'

/** 画布内部逻辑尺寸（正方形）：正常手机宽度 350px、DPR 2 时约 700px，720 足够清晰 */
const CANVAS_SIZE = 720
const MAX_ROUNDS = Math.ceil(DOODLE_MAX_STROKES / DOODLE_STROKES_PER_TURN)

/**
 * 接力画画：一张画布，两人轮流各画最多 3 笔。
 *
 * 不需要同时在线：落笔即自动保存到数据库（不再等交棒），换设备 / 换浏览器
 * 打开都能看到完整画面；交棒只负责把轮主交给对方，并给 TA 落一条铃铛提醒。
 * 数据只有一行（couple_doodles），笔画是量化后的整数坐标，不存图片。
 */
export default function DoodleBoard({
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

  const [row, setRow] = useState<DoodleRow | null>(null)
  const [loading, setLoading] = useState(true)
  /** 正在保存中的整幅笔画（乐观渲染用）：保存成功后并入 row，失败就丢弃重拉 */
  const [pending, setPending] = useState<DoodleStroke[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [color, setColor] = useState(0)
  const [widthIdx, setWidthIdx] = useState(1)
  const [submitting, setSubmitting] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  /** 当前正在画的一笔（千分比坐标展平） */
  const pointsRef = useRef<number[]>([])
  const drawingRef = useRef(false)
  const rowRef = useRef<DoodleRow | null>(null)
  /** 渲染用的最新笔画（落库的 + 保存中的），画笔实时绘制也读它 */
  const strokesRef = useRef<DoodleStroke[]>([])
  const rafRef = useRef(0)
  /** 已经为哪一对建过画布（pair 的 key），换对时重置 */
  const bootedRef = useRef('')
  /** 加载序号：丢弃迟到的旧响应，防止把刚画好的笔回退成空画布 */
  const loadSeqRef = useRef(0)
  /** 保存中标记（同步 ref，避免异步间隙里轮询把 rev 回退） */
  const savingRef = useRef(false)

  rowRef.current = row

  const side = pair ? doodleSide(pair[0], pair[1], memberId) : 'a'
  const myTurn = isMyTurn(row?.turn_owner ?? null, memberId)
  /** 画布内容 = 已保存的笔画 + 正在保存中的笔画（乐观显示） */
  const strokes = pending ?? row?.strokes ?? []
  strokesRef.current = strokes
  const full = doodleFull(strokes)
  const rounds = doodleRounds(strokes)
  /** 本轮已画笔数从「数组末尾连续同侧」推出来，换设备也一致 */
  const turnCount = turnStrokesOf(strokes, side)
  const remainingSlots = Math.max(0, DOODLE_STROKES_PER_TURN - turnCount)
  /** 只能撤销「数组最后一笔且是我画的」——严格交替轮次下这一定是本轮刚画的 */
  const canUndo = myTurn && !full && !saving && !submitting && strokes.length > 0 && strokes[strokes.length - 1]?.m === side

  const paint = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    const all = strokesRef.current
    const scale = CANVAS_SIZE / 999
    for (const stroke of all) {
      if (stroke.p.length < 4) continue
      ctx.beginPath()
      ctx.strokeStyle = DOODLE_COLORS[stroke.c] ?? DOODLE_COLORS[0]
      ctx.lineWidth = (DOODLE_WIDTHS[stroke.w] ?? DOODLE_WIDTHS[1]) * 1.15
      ctx.moveTo(stroke.p[0] * scale, stroke.p[1] * scale)
      for (let i = 2; i < stroke.p.length; i += 2) {
        ctx.lineTo(stroke.p[i] * scale, stroke.p[i + 1] * scale)
      }
      ctx.stroke()
    }

    const live = pointsRef.current
    if (live.length >= 4) {
      ctx.beginPath()
      ctx.strokeStyle = DOODLE_COLORS[color] ?? DOODLE_COLORS[0]
      ctx.lineWidth = (DOODLE_WIDTHS[widthIdx] ?? DOODLE_WIDTHS[1]) * 1.15
      ctx.moveTo(live[0] * scale, live[1] * scale)
      for (let i = 2; i < live.length; i += 2) ctx.lineTo(live[i] * scale, live[i + 1] * scale)
      ctx.stroke()
    }
  }, [color, widthIdx])

  const schedulePaint = useCallback(() => {
    if (rafRef.current) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0
      paint()
    })
  }, [paint])

  // 数据或保存中的笔画变化都重绘一次
  useEffect(() => {
    schedulePaint()
  }, [row, pending, schedulePaint])

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
  }, [])

  const load = useCallback(
    async (silent = false) => {
      if (!pair) {
        setLoading(false)
        return
      }
      const seq = ++loadSeqRef.current
      // 换了一对情侣（含管理员代看切换）：清掉上一对的 row，别拿旧 rev 参与乐观锁
      const key = pair.join(':')
      if (bootedRef.current !== key) {
        bootedRef.current = key
        setPending(null)
        rowRef.current = null
        setRow(null)
      }
      if (!silent) setLoading(true)
      try {
        // 每次都先读库：设备 B 登录时必须从 couple_doodles 取 A 已落盘的笔画，
        // 不能靠本地是否已有 row 来决定「读」还是「建」。只有确实没有行才建。
        let next = await getCoupleDoodle(pair[0], pair[1])
        if (!next) next = await ensureCoupleDoodle(pair[0], pair[1], memberId)
        // 已有更新的加载请求在跑，旧结果一律丢弃
        if (seq !== loadSeqRef.current) return
        // 保存中的轮询结果不回写，否则会用旧 rev 盖掉刚画的笔
        if (silent && savingRef.current) return
        const current = rowRef.current
        if (current && (next?.rev ?? -1) < current.rev) return
        setRow(next)
      } catch (e) {
        if (seq === loadSeqRef.current) toast.show(e instanceof Error ? e.message : '加载画布失败', 'err')
      } finally {
        if (seq === loadSeqRef.current && !silent) setLoading(false)
      }
    },
    [pair, memberId, toast]
  )

  useEffect(() => {
    void load()
  }, [load])

  useRealtime(
    useMemo(() => `couple-doodle:${pair ? pair.join(':') : 'none'}`, [pair]),
    [{ table: 'couple_doodles', on: () => void load(true) }],
    { enabled: !!pair, pollMs: POLL.warm, pair, onPoll: () => void load(true) }
  )

  const pointerPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = rect.width ? (e.clientX - rect.left) / rect.width : 0
    const y = rect.height ? (e.clientY - rect.top) / rect.height : 0
    return toCanvasPoint(x, y)
  }

  /** 把整幅笔画写回数据库（落笔 / 撤销共用）：乐观渲染，撞车就重拉 */
  const commit = useCallback(
    async (next: DoodleStroke[]) => {
      const base = rowRef.current
      if (!base || savingRef.current) return
      setPending(next)
      savingRef.current = true
      setSaving(true)
      try {
        const ok = await saveDoodleStrokes({ row: base, strokes: next })
        if (ok) {
          setRow({ ...base, strokes: next, rev: base.rev + 1, updated_at: new Date().toISOString() })
        } else {
          toast.show('对方刚动了画布，已经同步成最新画面')
          savingRef.current = false
          await load(true)
        }
      } catch (e) {
        toast.show(e instanceof Error ? e.message : '保存笔画失败', 'err')
        savingRef.current = false
        await load(true)
      } finally {
        setPending(null)
        savingRef.current = false
        setSaving(false)
      }
    },
    [load, toast]
  )

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!myTurn || full || saving || submitting) return
    if (turnCount >= DOODLE_STROKES_PER_TURN) return
    drawingRef.current = true
    pointsRef.current = pointerPoint(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    schedulePaint()
  }

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    const [x, y] = pointerPoint(e)
    const next = pointsRef.current
    if (next.length >= 400) return
    // 间距太小就不加，手抖不会灌满整局
    if (next.length >= 2) {
      const dx = x - next[next.length - 2]
      const dy = y - next[next.length - 1]
      if (dx * dx + dy * dy < 16) return
    }
    pointsRef.current = [...next, x, y]
    schedulePaint()
  }

  const finishStroke = () => {
    if (!drawingRef.current) return
    drawingRef.current = false
    const points = pointsRef.current
    pointsRef.current = []
    if (points.length >= 4 && rowRef.current && !saving) {
      const stroke: DoodleStroke = { p: points, c: color, w: widthIdx, m: side }
      void commit(appendStroke(strokesRef.current, stroke))
    }
    schedulePaint()
  }

  /** 撤销最后一笔（一定是我画的）：直接从数据库里删掉这一笔 */
  const undo = () => {
    if (!canUndo) return
    void commit(strokesRef.current.slice(0, -1))
  }

  const submit = async () => {
    if (!row || !pair || !memberId || !myTurn || submitting || saving) return
    setSubmitting(true)
    try {
      const other = pair[0] === memberId ? pair[1] : pair[0]
      // 笔画已经落笔即存，交棒只负责把轮主交给对方
      const ok = await submitDoodleTurn({ row, strokes: [], nextTurnOwner: other })
      if (!ok) {
        toast.show('对方刚交棒了，已经同步成最新画面')
      } else {
        void notifyDoodleTurn(other, myName)
        toast.show(`这一棒交给 ${friendName} 了，TA 会收到铃铛提醒`)
      }
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '交棒失败', 'err')
    } finally {
      setSubmitting(false)
    }
  }

  const restart = async () => {
    if (!row) return
    if (!(await confirm('清空这块画布，重新开始？已经画的内容会全部消失'))) return
    try {
      const ok = await resetCoupleDoodle(row, memberId)
      if (!ok) toast.show('对方刚动过画布，已经刷新')
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '重开失败', 'err')
    }
  }

  if (!pair || (!loading && !row)) {
    return (
      <EmptyState
        icon="🎨"
        title="画布还没准备好"
        hint={
          pair ? (
            <span className="space-y-1">
              <span className="block">
                当前对方是 {friendName}，若不是 TA 请检查好友绑定；画布准备中，请稍后刷新。
              </span>
              {import.meta.env.DEV && (
                <span className="block text-2xs text-slate-400">
                  开发提示：确认 0054 迁移（couple_doodles 表）已执行。
                </span>
              )}
            </span>
          ) : (
            '管理视角下无法作画：请切换到某个成员视角，并确认已和对方绑定'
          )
        }
      />
    )
  }

  return (
    <div className="space-y-3">
      <section className="card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold">🎨 接力画画</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              一人一轮最多 3 笔，落笔自动保存，换设备也不丢；交棒后轮到 {friendName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" className="btn-ghost !px-2 !py-1 text-2xs" onClick={() => void load()}>
              刷新
            </button>
            <span className="chip border-brand-200 bg-brand-50 text-brand-600">
              第 {Math.min(MAX_ROUNDS, rounds + 1)} / {MAX_ROUNDS} 轮
            </span>
          </div>
        </div>

        <div
          className={`rounded-xl px-3 py-2 text-xs ${
            myTurn && !full
              ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/10'
              : 'bg-slate-50 text-slate-500 dark:bg-slate-800'
          }`}
        >
          {full
            ? '画满 48 笔啦，可以点「重开」换一张新画布'
            : myTurn
              ? turnCount >= DOODLE_STROKES_PER_TURN
                ? `这一轮 ${DOODLE_STROKES_PER_TURN} 笔画完了，交棒给 ${friendName} 吧`
                : `轮到你画了，这一轮还能画 ${remainingSlots} 笔`
              : `等 ${friendName} 交棒，TA 画完会自动同步过来`}
        </div>

        <div className="relative">
          <canvas
            ref={canvasRef}
            width={CANVAS_SIZE}
            height={CANVAS_SIZE}
            className={`w-full touch-none rounded-2xl border border-slate-200 bg-white ${
              myTurn && !full ? 'cursor-crosshair' : ''
            }`}
            style={{ aspectRatio: '1 / 1' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onPointerLeave={() => {
              if (drawingRef.current) finishStroke()
            }}
          />
          {loading && (
            <div className="skeleton absolute inset-0 grid place-items-center rounded-2xl text-xs text-slate-500">
              画布加载中…
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {DOODLE_COLORS.map((c, i) => (
            <button
              key={c}
              type="button"
              aria-label={`颜色 ${i + 1}`}
              className={`h-7 w-7 rounded-full border-2 transition ${
                i === color ? 'scale-110 border-slate-700' : 'border-white'
              }`}
              style={{ backgroundColor: c }}
              onClick={() => setColor(i)}
            />
          ))}
          <span className="mx-1 h-6 w-px bg-slate-200 dark:bg-slate-700" />
          {DOODLE_WIDTHS.map((w, i) => (
            <button
              key={w}
              type="button"
              aria-label={`粗细 ${i + 1}`}
              className={`grid h-7 w-7 place-items-center rounded-lg border ${
                i === widthIdx ? 'border-brand-300 bg-brand-50' : 'border-slate-200'
              }`}
              onClick={() => setWidthIdx(i)}
            >
              <span className="rounded-full bg-slate-600" style={{ width: w / 1.6, height: w / 1.6 }} />
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            className="btn flex-1"
            disabled={!myTurn || submitting || saving || full}
            onClick={() => void submit()}
          >
            {submitting ? '交棒中…' : saving ? '保存中…' : `交棒给 ${friendName}，轮到 TA 画`}
          </button>
          <button type="button" className="btn-ghost" onClick={() => void restart()}>
            重开
          </button>
        </div>

        {canUndo && (
          <button type="button" className="text-2xs text-slate-400 underline" onClick={undo}>
            撤销我的最后一笔
          </button>
        )}

        <p className="text-2xs leading-relaxed text-slate-400">
          {myName} 和 {friendName} 共用画布，笔画只存坐标（不占存储）。
        </p>
      </section>

      {loading && <SkeletonList rows={2} variant="row" compact />}
    </div>
  )
}
