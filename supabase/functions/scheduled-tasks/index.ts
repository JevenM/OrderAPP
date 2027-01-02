/**
 * 服务端定时任务（Supabase Edge Function）：
 * 1. 三餐报告：周期结束后按情侣对生成一次站内通知，服务端按 post_id 去重
 * 2. 同在会话：过期未接受 / 超时的 pending、accepted 会话惰性回落到 idle
 * 3. 时光胶囊：到 openAt 当天（北京时间零点触发，UTC 16:00）给收信方写一次铃铛提醒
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
  const text = await res.text()
  if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${text.slice(0, 120)}`)
  // 网关 / 自定义域名偶发 204 或空 body：不抛 SyntaxError，按空列表处理并留日志
  if (!text.trim()) {
    console.warn(`[scheduled-tasks] ${table} 返回空响应（HTTP ${res.status}），按空列表处理`)
    return []
  }
  try {
    return JSON.parse(text) as T[]
  } catch {
    throw new Error(`${table}: 无法解析响应 JSON：${text.slice(0, 120)}`)
  }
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
type WeddingRowForCapsule = {
  member_a: string
  member_b: string
  state: { capsules?: { id: string; author?: string; authorName?: string; title?: string; openAt?: string }[] } | null
}
type Friendship = { requester_id: string; addressee_id: string; status: string }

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
      // 与前端 mealReport.makePeriod 的大写 H 对齐，避免前后端生成两条半年报
      key: `${hy}-H${half}`,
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
      const meals = await rest<Meal>(
        'meals',
        `select=day,slot,status,content&member_id=in.(${ids.join(',')})&day=gte.${p.start}&day=lt.${p.end}&limit=6000`
      )
      if (!meals.length) continue
      const days = new Set(meals.map((m) => m.day)).size
      const title = `🍚 三餐${kind === 'month' ? '月报' : kind === 'half' ? '半年报' : '年报'}已生成 · ${p.label}`
      const body = `共打卡 ${meals.length} 次，覆盖 ${days} 天（${p.start} ~ ${p.end}）`
      // 开关过滤与按收件人去重都在 RPC + 唯一索引内原子完成，失败重跑不会重复推送
      const inserted = await rpc<number>('insert_meal_report_notice', {
        p_recipients: ids,
        p_post_id: postId,
        p_title: title,
        p_body: body,
        p_kind: kind,
      })
      pushed += inserted ?? 0
    }
  }
  return pushed
}

/** 北京零点开封提醒：只处理 openAt 恰好是今天（北京时间）的胶囊，收件人为非作者方（B） */
async function pushCapsuleReminders(now: Date): Promise<number> {
  const beijingNow = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  const today = dateStr(beijingNow)
  const rows = await rest<WeddingRowForCapsule>('couple_wedding', 'select=member_a,member_b,state&limit=2000')
  let pushed = 0
  for (const row of rows) {
    const list = Array.isArray(row.state?.capsules) ? row.state.capsules : []
    for (const c of list) {
      if (!c || typeof c.id !== 'string' || c.openAt !== today) continue
      const pair = [row.member_a, row.member_b]
      const others = pair.filter((id) => id && id !== c.author)
      const recipients = others.length ? others : pair
      const title = `💌 时光胶囊开封 · ${c.title || '有一封信到约定了'}`
      const body = `${c.authorName || 'TA'} 写给你的信到了约定开封日，点击去拆信吧`
      const inserted = await rpc<number>('insert_capsule_open_notice', {
        p_recipients: recipients,
        p_post_id: c.id,
        p_title: title,
        p_body: body,
      })
      pushed += inserted ?? 0
    }
  }
  return pushed
}

Deno.serve(async () => {
  try {
    const now = new Date()
    const expired = await expireTogetherSessions()
    const reports = await pushMealReports(now)
    // 胶囊读取失败不影响已执行成功的会话清理与三餐报告返回，单独记录以便排查
    let capsules = 0
    try {
      capsules = await pushCapsuleReminders(now)
    } catch (error) {
      console.error('[scheduled-tasks] 时光胶囊开封提醒失败', error)
    }
    return new Response(JSON.stringify({ ok: true, expired, reports, capsules }), {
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
