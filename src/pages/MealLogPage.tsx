import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listMealsRange, publishMealPost, uploadMealPhoto, upsertMeal } from '../lib/db'
import { sizeText } from '../lib/image'
import { pushEmail } from '../lib/notify'
import { prettyDay, shiftDay, todayStr, weekdayCn } from '../lib/date'
import { useRealtime } from '../lib/realtime'
import { useToast } from '../components/Toast'
import BlurImage from '../components/BlurImage'
import DateField from '../components/DateField'
import MorphButton from '../components/MorphButton'
import { useFriends } from '../store/friends'
import { useSession } from '../store/session'
import { MEAL_STATUS, SLOTS, type Meal, type MealSlot, type MealStatus } from '../lib/types'

type Form = { status: MealStatus; content: string; note: string; photo_url: string }

const emptyForm = (): Form => ({ status: 'eaten', content: '', note: '', photo_url: '' })

export default function MealLogPage() {
  const toast = useToast()
  const { memberId, memberName } = useSession()
  const { friends } = useFriends()
  const [day, setDay] = useState(todayStr())
  const [records, setRecords] = useState<Meal[]>([])
  /** 对方这一天的打卡：只读，用来回答「TA 明明打卡了，我这边却看不到」 */
  const [peerMeals, setPeerMeals] = useState<Meal[]>([])
  const [forms, setForms] = useState<Record<string, Form>>({})
  const [saving, setSaving] = useState<MealSlot | null>(null)
  const [uploading, setUploading] = useState<MealSlot | null>(null)
  /** 刚提交成功的那一餐：按钮停在「对勾」状态 1 秒，再恢复成常态按钮 */
  const [savedSlot, setSavedSlot] = useState<MealSlot | null>(null)
  const flashTimer = useRef<number | null>(null)

  /**
   * 对方是谁：真实好友优先；管理员本人（memberId 为空）的「对方」就是成员，
   * 而成员如果只绑了管理员，好友列表里只有 '__admin__' 这一条哨兵记录。
   */
  const partner = friends.find((f) => f.memberId !== '__admin__' && f.memberId !== memberId)
  const adminFriend = memberId ? friends.find((f) => f.memberId === '__admin__') : undefined
  const partnerId = partner?.memberId ?? adminFriend?.memberId ?? null
  const partnerName = partner?.shownName ?? adminFriend?.shownName ?? 'TA'
  const peerDone = useMemo(() => peerMeals.filter((r) => r.slot !== 'snack').length, [peerMeals])

  useEffect(
    () => () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
    },
    []
  )

  const load = useCallback(async () => {
    try {
      const [list, peer] = await Promise.all([
        // memberId 为空（管理员）时传 null：自己的记录是「无归属」那批，不能把成员的行也拉进来
        listMealsRange([day], memberId ?? null),
        partnerId ? listMealsRange([day], partnerId) : Promise.resolve([] as Meal[]),
      ])
      setRecords(list)
      setPeerMeals(peer)
      setForms(() => {
        const next: Record<string, Form> = {}
        for (const r of list) {
          next[r.slot] = { status: r.status, content: r.content, note: r.note, photo_url: r.photo_url }
        }
        for (const s of SLOTS) if (!next[s.key]) next[s.key] = emptyForm()
        return next
      })
    } catch (e) {
      toast.show((e as Error).message, 'err')
    }
  }, [day, toast, memberId, partnerId])

  useEffect(() => {
    void load()
  }, [load])

  /** 只刷新对方那一栏，不能走 load()：那会把正在输入的表单重置掉 */
  const loadPeer = useCallback(async () => {
    if (!partnerId) {
      setPeerMeals([])
      return
    }
    try {
      setPeerMeals(await listMealsRange([day], partnerId))
    } catch {
      // 拉不到就保持原样，别弹错打断输入
    }
  }, [day, partnerId])

  useRealtime('meal-log-peer', [{ table: 'meals', on: () => void loadPeer() }], {
    enabled: Boolean(partnerId),
    onPoll: () => void loadPeer(),
  })

  const recorded = useMemo(() => records.filter((r) => r.slot !== 'snack').length, [records])

  const patch = (slot: MealSlot, p: Partial<Form>) =>
    setForms((f) => ({ ...f, [slot]: { ...(f[slot] ?? emptyForm()), ...p } }))

  const save = async (slot: MealSlot) => {
    const f = forms[slot] ?? emptyForm()
    if (!f.content.trim() && f.status === 'eaten') return toast.show('写点吃了什么吧～', 'err')
    setSaving(slot)
    try {
      await upsertMeal({ day, slot, ...f, member_id: memberId })
      const label = SLOTS.find((s) => s.key === slot)!.label
      const who = memberName || '她'
      await pushEmail(
        `🍚 ${who}记录了${label}：${f.content || MEAL_STATUS[f.status].label}`,
        `<div style="font-family:sans-serif;line-height:1.7">
           <h3>${day} ${label}</h3>
           <p>${MEAL_STATUS[f.status].emoji} ${MEAL_STATUS[f.status].label}</p>
           <p>${f.content || '（没写内容）'}</p>
           ${f.note ? `<p>备注：${f.note}</p>` : ''}
           ${f.photo_url ? `<p><img src="${f.photo_url}" width="240"/></p>` : ''}
         </div>`
      )
      // 自动同步一条动态到饭圈（带照片），同一天同一餐次只发一条
      const post = `${MEAL_STATUS[f.status].emoji} ${label}：${f.content || MEAL_STATUS[f.status].label}${
        f.note ? `\n${f.note}` : ''
      }`
      let posted = false
      try {
        await publishMealPost({ member_id: memberId, day, slot, content: post, photo_url: f.photo_url })
        posted = true
      } catch {
        // 饭圈没开通（没跑迁移脚本）也不影响记录本身
      }

      toast.show(posted ? '已提交，饭圈也更新啦 ❤️' : '已提交，他能看到啦 ❤️')
      // 局部更新：只把当前餐的提交结果写进本地状态，不重新拉取全天记录——
      // 其他餐的表单内容与 DOM 保持原样，也省一次全天数据的 REST 往返
      setRecords((list) => {
        const prev = list.find((r) => r.slot === slot)
        const rec: Meal = {
          id: prev?.id ?? `local-${slot}`,
          day,
          slot,
          status: f.status,
          content: f.content,
          photo_url: f.photo_url,
          note: f.note,
          created_at: prev?.created_at ?? new Date().toISOString(),
          read_at: prev?.read_at ?? null,
          member_id: memberId,
        }
        return [...list.filter((r) => r.slot !== slot), rec]
      })
      setForms((fs) => ({
        ...fs,
        [slot]: { status: f.status, content: f.content, note: f.note, photo_url: f.photo_url },
      }))
      // 提交成功后按钮先变成对勾，1 秒后恢复常态
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
      setSavedSlot(slot)
      flashTimer.current = window.setTimeout(() => setSavedSlot(null), 1000)
    } catch (e) {
      toast.show((e as Error).message, 'err')
    } finally {
      setSaving(null)
    }
  }

  const pickPhoto = async (slot: MealSlot, file: File) => {
    setUploading(slot)
    try {
      const photo = await uploadMealPhoto(file)
      patch(slot, { photo_url: photo.url })
      toast.show(`图片已上传（${sizeText(photo.originalSize)} → ${sizeText(photo.size)}）`)
    } catch (e) {
      toast.show((e as Error).message, 'err')
    } finally {
      setUploading(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="card flex items-center justify-between gap-2">
        <button className="btn-ghost px-3" onClick={() => setDay(shiftDay(day, -1))}>
          ‹
        </button>
        <div className="text-center">
          <div className="text-sm font-medium">{prettyDay(day)}</div>
          <div className="text-2xs text-slate-400">
            {day} {weekdayCn(day)} · 已记录 {recorded}/3
          </div>
          {/* 自绘日历：点开在下方展开月历，选中即收回并更新上面的文字 */}
          <DateField value={day} onChange={setDay} compact floating className="mt-1" />
        </div>
        <button className="btn-ghost px-3" onClick={() => setDay(shiftDay(day, 1))}>
          ›
        </button>
      </div>

      {/* 对方的打卡：不加这一栏，「TA 明明打卡了但我看不到」就只能靠猜 */}
      {partnerId && (
        <div className="card space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 truncate text-sm font-semibold">
              🍽️ {partnerName}
              {day === todayStr() ? ' 今天' : ' 这天'}吃了什么
            </h3>
            <span className="chip shrink-0 border-brand-200 bg-brand-50 text-brand-600">
              {peerDone}/3 已打卡
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {SLOTS.filter((s) => s.key !== 'snack').map((s) => {
              const r = peerMeals.find((m) => m.slot === s.key)
              return (
                <div
                  key={s.key}
                  className={`rounded-xl border px-2 py-1.5 ${
                    r ? 'border-ok-200 bg-ok-50' : 'border-line bg-surface-muted'
                  }`}
                >
                  <div className="text-[11px] text-ink-sub">
                    {s.emoji} {s.label}
                  </div>
                  <div
                    className={`mt-0.5 truncate text-[11px] ${r ? 'text-ok-600' : 'text-slate-400'}`}
                    title={r ? `${MEAL_STATUS[r.status].label}：${r.content || '（没写内容）'}` : ''}
                  >
                    {r ? `${MEAL_STATUS[r.status].emoji} ${r.content || MEAL_STATUS[r.status].label}` : '还没打卡'}
                  </div>
                </div>
              )
            })}
          </div>
          {peerDone === 0 && (
            <p className="text-[10px] leading-relaxed text-slate-400">
              这天 TA 还没有打卡记录，或者 TA 登录用的是另一个账号。
            </p>
          )}
        </div>
      )}

      {SLOTS.map((s) => {
        const f = forms[s.key] ?? emptyForm()
        const saved = records.find((r) => r.slot === s.key)
        return (
          <div key={s.key} className="card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {s.emoji} {s.label}
              </h3>
              {saved && <span className="text-2xs text-slate-400">已保存</span>}
            </div>

            <div className="flex gap-2">
              {(Object.keys(MEAL_STATUS) as MealStatus[]).map((k) => (
                <button
                  key={k}
                  onClick={() => patch(s.key, { status: k })}
                  className={`chip flex-1 justify-center ${
                    f.status === k ? MEAL_STATUS[k].cls + ' ring-1 ring-offset-1 ring-brand-200' : 'border-slate-200 text-slate-400'
                  }`}
                >
                  {MEAL_STATUS[k].emoji} {MEAL_STATUS[k].label}
                </button>
              ))}
            </div>

            <textarea
              className="input min-h-[64px]"
              placeholder={`${s.label}吃了什么？（比如：小米粥 + 鸡蛋 + 半个肉包）`}
              value={f.content}
              onChange={(e) => patch(s.key, { content: e.target.value })}
            />
            <input
              className="input"
              placeholder="备注（可留空：胃口一般 / 外面吃的）"
              value={f.note}
              onChange={(e) => patch(s.key, { note: e.target.value })}
            />

            <div className="flex items-center gap-2">
              {f.photo_url ? (
                <BlurImage src={f.photo_url} alt="餐食" aspect="aspect-square" className="h-16 w-16 rounded-lg" />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-slate-50 text-xl">📷</div>
              )}
              <label className="btn-soft cursor-pointer text-xs">
                {uploading === s.key ? '上传中…' : f.photo_url ? '换张图' : '上传照片'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void pickPhoto(s.key, file)
                    e.target.value = ''
                  }}
                />
              </label>
              {f.photo_url && (
                <button className="text-xs text-slate-400" onClick={() => patch(s.key, { photo_url: '' })}>
                  移除
                </button>
              )}
            </div>

            <MorphButton
              phase={saving === s.key ? 'loading' : savedSlot === s.key ? 'done' : 'idle'}
              onClick={() => void save(s.key)}
            >
              提交{s.label}记录
            </MorphButton>
          </div>
        )
      })}
    </div>
  )
}
