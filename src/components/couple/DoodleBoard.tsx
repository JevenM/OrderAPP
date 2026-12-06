import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ensureCoupleDoodle,
  getCoupleDoodle,
  resetCoupleDoodle,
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
 * 不需要同时在线：轮到谁就谁画，交棒后对方下次打开接着画。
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
  const [draft, setDraft] = useState<DoodleStroke[]>([])
  const [color, setColor] = useState(0)
  const [widthIdx, setWidthIdx] = useState(1)
  const [submitting, setSubmitting] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  /** 当前正在画的一笔（千分比坐标展平） */
  const pointsRef = useRef<number[]>([])
  const drawingRef = useRef(false)
  const rowRef = useRef<DoodleRow | null>(null)
  const draftRef = useRef<DoodleStroke[]>([])
  const rafRef = useRef(0)
  /** 已经为哪一对建过画布（pair 的 key），换对时重置 */
  const bootedRef = useRef('')

  rowRef.current = row
  draftRef.current = draft

  const side = pair ? doodleSide(pair[0], pair[1], memberId) : 'a'
  const myTurn = isMyTurn(row?.turn_owner ?? null, memberId)
  const full = doodleFull(row?.strokes ?? [])
  const rounds = doodleRounds(row?.strokes ?? [])
  const remainingSlots = Math.max(0, DOODLE_STROKES_PER_TURN - draft.length)

  const paint = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    const all = [...(rowRef.current?.strokes ?? []), ...draftRef.current]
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

  // 数据或草稿变化都重绘一次
  useEffect(() => {
    schedulePaint()
  }, [row, draft, schedulePaint])

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
  }, [])

  const load = useCallback(
    async (silent = false) => {
      if (!pair) {
        setLoading(false)
        return
      }
      // 换了一对情侣（含管理员代看切换）：重新走一次「没有就建」
      const key = pair.join(':')
      if (bootedRef.current !== key) {
        bootedRef.current = key
        setDraft([])
      }
      if (!silent) setLoading(true)
      try {
        // 每对只建一次画布，之后只读
        const next =
          bootedRef.current === key && rowRef.current
            ? await getCoupleDoodle(pair[0], pair[1])
            : await ensureCoupleDoodle(pair[0], pair[1], memberId)
        setRow(next)
      } catch (e) {
        toast.show(e instanceof Error ? e.message : '加载画布失败', 'err')
      } finally {
        if (!silent) setLoading(false)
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

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!myTurn || full || submitting) return
    if (draft.length >= DOODLE_STROKES_PER_TURN) return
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
    if (points.length >= 4) {
      const stroke: DoodleStroke = { p: points, c: color, w: widthIdx, m: side }
      setDraft((prev) =>
        prev.length >= DOODLE_STROKES_PER_TURN ? prev : appendStroke(prev, stroke)
      )
    }
    schedulePaint()
  }

  const submit = async () => {
    if (!row || !pair || !memberId || !myTurn || submitting) return
    setSubmitting(true)
    try {
      const other = pair[0] === memberId ? pair[1] : pair[0]
      const ok = await submitDoodleTurn({ row, strokes: draft, nextTurnOwner: other })
      setDraft([])
      if (!ok) toast.show('对方刚交棒了，已经同步成最新画面')
      await load(true)
      if (ok && draft.length === 0) toast.show(`轮给 ${friendName} 了`)
      else if (ok) toast.show(`这一棒交给 ${friendName} 了`)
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
      setDraft([])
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
        hint={pair ? '可能还没有执行 0054 迁移（couple_doodles 表）' : '先和对方绑定之后才能一起画'}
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
              一人一轮最多 3 笔，交棒后轮到 {friendName}；不用同时在线
            </p>
          </div>
          <span className="chip shrink-0 border-brand-200 bg-brand-50 text-brand-600">
            第 {Math.min(MAX_ROUNDS, rounds + 1)} / {MAX_ROUNDS} 轮
          </span>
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
              ? `轮到你画了，这一轮还能画 ${remainingSlots} 笔`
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
            disabled={!myTurn || submitting || full}
            onClick={() => void submit()}
          >
            {submitting ? '交棒中…' : draft.length > 0 ? `交棒给 ${friendName}（${draft.length} 笔）` : '这一轮不画，直接交棒'}
          </button>
          <button type="button" className="btn-ghost" onClick={() => void restart()}>
            重开
          </button>
        </div>

        {draft.length > 0 && (
          <button
            type="button"
            className="text-2xs text-slate-400 underline"
            onClick={() => setDraft([])}
          >
            撤销本轮还没交棒的 {draft.length} 笔
          </button>
        )}

        <p className="text-2xs leading-relaxed text-slate-400">
          {myName} 和 {friendName} 共用这一块画布，笔画只存坐标（不占存储），换设备也不会变形。
        </p>
      </section>

      {loading && <SkeletonList rows={2} variant="row" compact />}
    </div>
  )
}
