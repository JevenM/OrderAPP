/**
 * 服务端定时任务（Supabase Edge Function）：
 * 1. 三餐报告：周期结束后按情侣对生成一次站内通知，服务端按 post_id 去重
 * 2. 同在会话：过期未接受 / 超时的 pending、accepted 会话惰性回落到 idle
 *
 * 部署：supabase functions deploy scheduled-tasks
 * 调用：POST https://<project>/functions/v1/scheduled-tasks
 *      Authorization: Bearer <SERVICE_ROLE_KEY>
 */

type Headers = Record<string, string>

const url = Deno.env.get('SUPABASE_URL') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
if (!url || !serviceKey) throw new Error('缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')

const headers: Headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
}

async function rest<T>(table: string, query: string): Promise<T[]> {
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers })
  if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
  return await res.json() as T[]
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  })
  if (!res.ok) throw new Error(`${fn}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
  // 清理 / 写入类 RPC 返回 void，PostgREST 是 204 空 body；直接 res.json() 会误报解析失败
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

type Meal = { day: string; slot: string; status: string; content: string }
type Friendship = { requester_id: string; addressee_id: string; status: string }
type Notice = { id: string }

const pad = (n: number) => String(n).padStart(2, '0')
const dateStr = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`

/** 与前端 mealReport.lastClosedPeriod 对齐：返回刚结束周期的起止（end 不含） */
function period(kind: 'month' | 'half' | 'year', now: Date) {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  if (kind === 'year') return { key: `${y - 1}`, start: `${y - 1}-01-01`, end: `${y}-01-01`, label: `${y - 1} 年` }
  if (kind === 'half') {
    const first = m < 6
    const hy = first ? y - 1 : y
    const half = first ? 2 : 1
    return {
      key: `${hy}-h${half}`,
      start: `${hy}-${half === 1 ? '01' : '07'}-01`,
      end: half === 1 ? `${hy}-07-01` : `${hy + 1}-01-01`,
      label: `${hy} 年${half === 1 ? '上' : '下'}半年`,
    }
  }
  const pm = m === 0 ? 12 : m
  const py = m === 0 ? y - 1 : y
  const nextY = pm === 12 ? py + 1 : py
  const nextM = pm === 12 ? 1 : pm + 1
  return {
    key: `${py}-${pad(pm)}`,
    start: `${py}-${pad(pm)}-01`,
    end: `${nextY}-${pad(nextM)}-01`,
    label: `${py} 年 ${pm} 月`,
  }
}

async function expireTogetherSessions(): Promise<number> {
  const rows = await rest<{ member_a: string; member_b: string }>(
    'couple_location_visibility',
    'select=member_a,member_b&together_expires_at=lt.' + new Date().toISOString()
  )
  let n = 0
  for (const row of rows) {
    await rpc('clear_together_session', { p_a: row.member_a, p_b: row.member_b })
    n += 1
  }
  return n
}

async function pushMealReports(now: Date): Promise<number> {
  const friendships = await rest<Friendship>('friendships', 'select=requester_id,addressee_id,status&status=eq.accepted')
  let pushed = 0
  const kinds: ('month' | 'half' | 'year')[] = ['month', 'half', 'year']
  for (const f of friendships) {
    const ids = [f.requester_id, f.addressee_id].sort()
    for (const kind of kinds) {
      const p = period(kind, now)
      const postId = `meal-report:${kind}:${p.key}:${ids.join(':')}`
      const existing = await rest<Notice>('feed_notifications', `select=id&post_id=eq.${encodeURIComponent(postId)}&limit=1`)
      if (existing.length) continue
      const meals = await rest<Meal>(
        'meals',
        `select=day,slot,status,content&member_id=in.(${ids.join(',')})&day=gte.${p.start}&day=lt.${p.end}&limit=6000`
      )
      if (!meals.length) continue
      const days = new Set(meals.map((m) => m.day)).size
      const title = `🍚 三餐${kind === 'month' ? '月报' : kind === 'half' ? '半年报' : '年报'}已生成 · ${p.label}`
      const body = `共打卡 ${meals.length} 次，覆盖 ${days} 天（${p.start} ~ ${p.end}）`
      await rpc('insert_meal_report_notice', {
        p_recipients: ids,
        p_post_id: postId,
        p_title: title,
        p_body: body,
      })
      pushed += 1
    }
  }
  return pushed
}

Deno.serve(async () => {
  try {
    const now = new Date()
    const expired = await expireTogetherSessions()
    const reports = await pushMealReports(now)
    return new Response(JSON.stringify({ ok: true, expired, reports }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (error) {
    return new Response(JSON.stringify({ ok: false, error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
