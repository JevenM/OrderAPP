import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  getCouplePuzzle,
  notifyPuzzleDone,
  notifyPuzzleTurn,
  resetCouplePuzzle,
  startCouplePuzzle,
  submitPuzzlePiece,
  uploadMealPhoto,
  type PuzzleRow,
} from '../../lib/db'
import {
  PUZZLE_COLS,
  PUZZLE_ROWS,
  isPuzzleComplete,
  pieceBackground,
  remainingPieces,
  seededOrder,
} from '../../lib/puzzle'
import { POLL, useRealtime } from '../../lib/realtime'
import { useConfirm } from '../Modal'
import { EmptyState, SkeletonList } from '../States'
import { useToast } from '../Toast'

/**
 * 拼图接力：轮到谁就点一块碎片，它自动归位；12 块拼完就是完整的图。
 *
 * 刻意不做拖拽：移动端零拖拽、零放错，也不需要存「哪块在哪格」的二维状态，
 * 只存已归位的编号。图片走已有的压缩上传（20KB 左右），不额外占存储。
 */
export default function PuzzleBoard({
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

  const [row, setRow] = useState<PuzzleRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(
    async (silent = false) => {
      if (!pair) {
        setLoading(false)
        return
      }
      if (!silent) setLoading(true)
      try {
        setRow(await getCouplePuzzle(pair[0], pair[1]))
      } catch (e) {
        toast.show(e instanceof Error ? e.message : '加载拼图失败', 'err')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [pair, toast]
  )

  useEffect(() => {
    void load()
  }, [load])

  useRealtime(
    useMemo(() => `couple-puzzle:${pair ? pair.join(':') : 'none'}`, [pair]),
    [{ table: 'couple_puzzles', on: () => void load(true) }],
    { enabled: !!pair, pollMs: POLL.warm, pair, onPoll: () => void load(true) }
  )

  const total = row ? row.cols * row.rows : PUZZLE_COLS * PUZZLE_ROWS
  const done = useMemo(() => new Set(row?.placed ?? []), [row])
  const remaining = useMemo(() => remainingPieces(row?.placed ?? [], total), [row, total])
  /** 碎片区顺序由图片地址决定：两端算出来一样，所以不用落库 */
  const shuffled = useMemo(
    () => seededOrder(remaining, row?.photo_url ?? ''),
    [remaining, row?.photo_url]
  )
  const complete = isPuzzleComplete(row?.placed ?? [], total)
  const myTurn = Boolean(row?.turn_owner && memberId && row.turn_owner === memberId)

  const pickPhoto = async (file: File) => {
    if (!pair || !memberId) return
    setBusy(true)
    try {
      const shot = await uploadMealPhoto(file)
      const next = await startCouplePuzzle({
        userA: pair[0],
        userB: pair[1],
        me: memberId,
        photoUrl: shot.url,
      })
      if (!next)
        toast.show(
          import.meta.env.DEV
            ? '开新局失败：可能还没执行 0054 迁移（couple_puzzles 表），或对方刚换过图'
            : '开新局没成功，可能对方刚换过图，请稍后再试',
          'err'
        )
      else toast.show('新拼图开好了，轮到你放第一块')
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '换图失败', 'err')
    } finally {
      setBusy(false)
    }
  }

  const place = async (piece: number) => {
    if (!row || !pair || !memberId || !myTurn || busy || complete) return
    setBusy(true)
    try {
      const other = pair[0] === memberId ? pair[1] : pair[0]
      const ok = await submitPuzzlePiece({ row, piece, nextTurnOwner: other })
      if (!ok) toast.show('对方刚放下一块，已经同步到最新进度')
      const after = await getCouplePuzzle(pair[0], pair[1])
      setRow(after)
      if (after) {
        const totalAfter = after.cols * after.rows
        if (isPuzzleComplete(after.placed, totalAfter)) {
          toast.show('拼好啦！这张图完整了 🎉')
          // 拼完通知对方来看成品；没拼完就提醒对方放下一块（铃铛点击直达游戏）
          void notifyPuzzleDone(other, myName)
        } else if (ok) {
          void notifyPuzzleTurn(other, myName, after.placed.length, totalAfter)
        }
      }
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '放碎片失败', 'err')
    } finally {
      setBusy(false)
    }
  }

  const restart = async () => {
    if (!row) return
    if (!(await confirm('把这张图重新打乱，再拼一次？当前进度会清空'))) return
    setBusy(true)
    try {
      const ok = await resetCouplePuzzle(row, memberId)
      if (!ok) toast.show('对方刚动过拼图，已经刷新')
      await load(true)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : '重摆失败', 'err')
    } finally {
      setBusy(false)
    }
  }

  const input = (
    <input
      ref={fileRef}
      type="file"
      accept="image/jpeg,image/png,image/webp"
      className="hidden"
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void pickPhoto(file)
      }}
    />
  )

  if (!pair) {
    return <EmptyState icon="🧩" title="还没有绑定另一半" hint="绑定之后才能一起拼图" />
  }

  if (loading) {
    return (
      <div className="space-y-3">
        {input}
        <SkeletonList rows={3} variant="card" />
      </div>
    )
  }

  if (!row) {
    return (
      <div className="space-y-3">
        {input}
        <EmptyState
          icon="🧩"
          title="还没有拼图"
          hint="选一张你们的照片，切成 12 块，一人放一块，最后拼成完整的一张"
        />
        <button type="button" className="btn w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? '上传中…' : '📷 选一张照片开始'}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {input}
      <section className="card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold">🧩 拼图接力</h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              轮到谁点一块，它就归位；不用同时在线
            </p>
          </div>
          <span className="chip shrink-0 border-brand-200 bg-brand-50 text-brand-600">
            {row.placed.length}/{total}
          </span>
        </div>

        <div
          className={`rounded-xl px-3 py-2 text-xs ${
            complete
              ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10'
              : myTurn
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/10'
                : 'bg-slate-50 text-slate-500 dark:bg-slate-800'
          }`}
        >
          {complete
            ? `拼好啦！这是${friendName}和你一起拼完的第 ${row.placed.length} 块`
            : myTurn
              ? `轮到你放一块了，点下面的碎片`
              : `等 ${friendName} 放下一块`}
        </div>

        {complete ? (
          <img
            src={row.photo_url}
            alt="拼好的照片"
            className="animate-pop-in w-full rounded-2xl border border-slate-200 object-cover"
          />
        ) : (
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${row.cols}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: total }, (_, i) => {
              const filled = done.has(i)
              const { x, y } = pieceBackground(i, row.cols, row.rows)
              return (
                <div
                  key={i}
                  className={`relative aspect-[3/4] overflow-hidden rounded-md ${
                    filled ? 'bg-slate-100' : 'border border-dashed border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                  }`}
                >
                  {filled ? (
                    <span
                      className="absolute inset-0"
                      style={{
                        backgroundImage: `url("${row.photo_url}")`,
                        backgroundSize: `${row.cols * 100}% ${row.rows * 100}%`,
                        backgroundPosition: `${x}% ${y}%`,
                      }}
                    />
                  ) : (
                    <span className="grid h-full place-items-center text-2xs text-slate-300 dark:text-slate-600">
                      {i + 1}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {!complete && shuffled.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-500">
              {myTurn ? '点一块，帮你归位：' : `还剩 ${shuffled.length} 块，轮到你时再点：`}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {shuffled.map((piece) => {
                const { x, y } = pieceBackground(piece, row.cols, row.rows)
                return (
                  <button
                    key={piece}
                    type="button"
                    disabled={!myTurn || busy}
                    className="relative aspect-[3/4] w-12 overflow-hidden rounded-md border border-slate-200 shadow-sm transition active:scale-95 disabled:opacity-60 dark:border-slate-700"
                    style={{
                      backgroundImage: `url("${row.photo_url}")`,
                      backgroundSize: `${row.cols * 100}% ${row.rows * 100}%`,
                      backgroundPosition: `${x}% ${y}%`,
                    }}
                    onClick={() => void place(piece)}
                    aria-label={`第 ${piece + 1} 块`}
                  />
                )
              })}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <button type="button" className="btn-ghost flex-1" disabled={busy} onClick={() => fileRef.current?.click()}>
            换一张图
          </button>
          {complete ? (
            <button type="button" className="btn flex-1" disabled={busy} onClick={() => void restart()}>
              再拼一次
            </button>
          ) : (
            <button type="button" className="btn-ghost flex-1" disabled={busy} onClick={() => void restart()}>
              重新打乱
            </button>
          )}
        </div>

        <p className="text-2xs leading-relaxed text-slate-400">
          照片压缩后上传，只存块号，不额外存储。
        </p>
      </section>
    </div>
  )
}
