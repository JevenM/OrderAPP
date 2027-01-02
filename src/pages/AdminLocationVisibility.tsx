import { useCallback, useEffect, useMemo, useState } from 'react'
import { EmptyState, SkeletonList } from '../components/States'
import { useToast } from '../components/Toast'
import {
  listAllFriendships,
  listAllPairLocationSettings,
  savePairLocationVisibility,
  type PairLocationSettings,
} from '../lib/db'
import { orderedPair } from '../lib/pairGuard'
import { POLL, useRealtime } from '../lib/realtime'
import { useMembers } from '../store/members'

type Pair = { a: string; b: string; label: string }

const blankSettings = (a: string, b: string): PairLocationSettings => ({
  member_a: a,
  member_b: b,
  a_sees_b: false,
  b_sees_a: false,
  together_state: 'idle',
  together_requester: null,
  together_expires_at: null,
  together_updated_at: new Date().toISOString(),
})

/** 管理端：按情侣对配置「谁的当天登录轨迹可以被对方看到」，两个方向独立，默认全关 */
export default function AdminLocationVisibility() {
  const toast = useToast()
  const { members, loading: membersLoading } = useMembers()
  const [pairs, setPairs] = useState<Pair[]>([])
  const [settings, setSettings] = useState<PairLocationSettings[]>([])
  const [selected, setSelected] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<'a_sees_b' | 'b_sees_a' | null>(null)

  const memberNames = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members])
  const pair = pairs.find((p) => `${p.a}|${p.b}` === selected) ?? null

  const reloadPairs = useCallback(async () => {
    try {
      const relations = await listAllFriendships()
      const accepted = relations
        .filter((r) => r.status === 'accepted')
        .map((r) => {
          const [a, b] = orderedPair(r.requester_id, r.addressee_id)
          return { a, b, label: `${memberNames.get(a) ?? '未知成员'} ↔ ${memberNames.get(b) ?? '未知成员'}` }
        })
      setPairs(accepted)
      setSelected((current) => current || (accepted[0] ? `${accepted[0].a}|${accepted[0].b}` : ''))
    } catch (error) {
      toast.show((error as Error).message, 'err')
    }
  }, [memberNames, toast])

  const reloadSettings = useCallback(async () => {
    try {
      setSettings(await listAllPairLocationSettings())
    } catch (error) {
      toast.show((error as Error).message, 'err')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { void reloadPairs() }, [reloadPairs])
  useEffect(() => { void reloadSettings() }, [reloadSettings])

  // 管理员看全站配置，不传 pair 是预期行为
  useRealtime(
    'admin-location-visibility',
    [{ table: 'couple_location_visibility', on: () => void reloadSettings() }],
    { pollMs: POLL.cool, onPoll: () => void reloadSettings() }
  )

  const current: PairLocationSettings | null = pair
    ? settings.find((s) => s.member_a === pair.a && s.member_b === pair.b) ?? blankSettings(pair.a, pair.b)
    : null

  const toggle = async (field: 'a_sees_b' | 'b_sees_a', next: boolean) => {
    if (!pair || !current || saving) return
    setSaving(field)
    const previous = settings
    setSettings((rows) => {
      const index = rows.findIndex((row) => row.member_a === pair.a && row.member_b === pair.b)
      if (index < 0) return [...rows, { ...blankSettings(pair.a, pair.b), [field]: next }]
      return rows.map((row) =>
        row.member_a === pair.a && row.member_b === pair.b ? { ...row, [field]: next } : row
      )
    })
    try {
      await savePairLocationVisibility(pair.a, pair.b, { [field]: next })
      toast.show('已保存，对方下次进入即可看到入口')
    } catch (error) {
      setSettings(previous)
      toast.show((error as Error).message, 'err')
    } finally {
      setSaving(null)
    }
  }

  const rows: { key: 'a_sees_b' | 'b_sees_a'; viewer: string; owner: string }[] = pair && current ? [
    { key: 'a_sees_b', viewer: memberNames.get(pair.a) ?? pair.a, owner: memberNames.get(pair.b) ?? pair.b },
    { key: 'b_sees_a', viewer: memberNames.get(pair.b) ?? pair.b, owner: memberNames.get(pair.a) ?? pair.a },
  ] : []

  return (
    <div className="space-y-4">
      <section className="card space-y-2">
        <h2 className="font-semibold">🗺️ 位置通知可见设置</h2>
        <p className="text-xs leading-relaxed text-slate-500">
          按情侣对配置单向可见：开启后，查看方在互动模块中会出现「位置轨迹」入口，可看到对方登录期间每小时记录的位置，按天连线实时更新。
        </p>
        <p className="text-2xs leading-relaxed text-slate-400">
          默认双向关闭，只采「被查看方」的位置：例如只开「A 可见 B」时，B 会在登录、每小时以及 A 打开轨迹页请求刷新时定位一次；A 自己使用软件不会因该开关调用定位，节省流量和电量（50 米内视为同一个点）。查看方还能在轨迹页点「刷新 TA 位置」请对方立即补采。地图密钥已配置，新部署域名需同步加入高德白名单。
        </p>
      </section>

      {loading || membersLoading ? (
        <section className="card"><SkeletonList rows={2} variant="row" /></section>
      ) : pairs.length === 0 ? (
        <EmptyState icon="🤝" title="还没有已绑定的情侣对" hint="请先在「好友关系管理」中确认一对绑定关系" />
      ) : (
        <section className="card space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs text-slate-500">选择情侣对</span>
            <select className="input" value={selected} onChange={(e) => setSelected(e.target.value)}>
              {pairs.map((p) => <option key={`${p.a}|${p.b}`} value={`${p.a}|${p.b}`}>{p.label}</option>)}
            </select>
          </label>

          {current && (
            <div className="space-y-2">
              {rows.map((row) => (
                <label
                  key={row.key}
                  className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition active:scale-[0.99]"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 accent-rose-500"
                    checked={current[row.key]}
                    disabled={saving !== null}
                    onChange={(e) => void toggle(row.key, e.target.checked)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-700">
                      {row.viewer} 可见 {row.owner} 当天轨迹
                    </span>
                    <span className="mt-0.5 block text-2xs text-slate-400">关闭时对方底栏不会出现轨迹入口</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
