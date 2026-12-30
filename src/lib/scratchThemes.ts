/**
 * ============================================================================
 *  情侣刮刮乐 · 主题 & 奖池配置
 * ============================================================================
 *
 * 【换票面背景图】
 *   1. 准备一张竖版图（建议 1024 × 1536，中间留一块干净的空白区域放刮奖区）
 *   2. 丢进 public/scratch-themes/ 目录，例如 public/scratch-themes/xixiangfeng.webp
 *   3. 把路径填到下面主题的 image 字段：image: '/scratch-themes/xixiangfeng.webp'
 *   留空不要紧，会自动用 fallback 渐变 + 内置纹样兜底，画面一样完整。
 *
 * 【改中奖概率】
 *   改 SCRATCH_ODDS。三个数字加起来必须等于 1（代码里没有做归一化，写错了概率会偏）。
 *
 * 【改奖品文案】
 *   改 SCRATCH_POOL 对应档位的数组，想加多少条都行，抽奖时等概率随机。
 *
 * 【换生肖】
 *   改 SCRATCH_ZODIAC 即可（'龙' / '蛇' / '马' …），票面文字会跟着变。
 *
 * 说明：全部是情侣之间可兑现的虚拟奖励，不涉及任何真实金钱；
 *      没有充值、支付、提现入口，纯休闲娱乐。
 */

export type ScratchThemeId = 'xixiangfeng' | 'haoyunshibei' | 'dianshichengjin' | 'shengxiao'

export interface ScratchTheme {
  id: ScratchThemeId
  /** 票面主标题 */
  name: string
  /** 主题代号，用来生成彩票编号 */
  code: string
  /** 票头小印章里的字 */
  seal: string
  /** 票面副标题 */
  slogan: string
  /** 背景图 URL；留空走 CSS 兜底 */
  image: string
  /** 兜底背景（没有图时用） */
  fallback: string
  /** 票面主文字色 */
  ink: string
  /** 票面次要文字色 */
  inkSoft: string
  /** 主色：编号、边线、强调 */
  accent: string
  /** 刮奖区底色 */
  panel: string
  /** 刮奖区文字色（深色票面如点石成金要用浅字） */
  panelInk: string
  /** 无图时的暗纹配色 */
  motif: string
  /** 票面装饰符号 */
  decor: string
  /** 票头印章的文字色（印章底色用 accent） */
  sealInk: string
  /** 背景图中央留白刮奖窗（百分比）：把刮奖格精确放进框内，不压装饰花边 */
  window: { left: number; right: number; top: number; bottom: number }
}

/* ------------------------------ 主题配置区 ------------------------------ */

export const SCRATCH_THEMES: ScratchTheme[] = [
  {
    id: 'xixiangfeng',
    name: '喜相逢',
    code: 'XXF',
    seal: '喜',
    slogan: '喜鹊登枝 · 好事成双',
    // 路径必须拼在 BASE_URL 后面：部署在 GitHub Pages 子路径（--base=/仓库/）时，
    // 写死的 /scratch-themes/... 会 404，这里跟着 base 走在本地和部署环境都成立
    image: `${import.meta.env.BASE_URL}scratch-themes/xixiangfeng-wide.webp`,
    fallback: 'linear-gradient(158deg,#a91b2a 0%,#d93636 34%,#f0746a 58%,#c0222f 100%)',
    ink: '#fff6e8',
    inkSoft: 'rgba(255,246,232,0.72)',
    accent: '#ffd98a',
    panel: '#fff8ec',
    panelInk: '#9a2230',
    motif: 'rgba(255,217,138,0.16)',
    decor: '🏮',
    sealInk: '#7a1420',
    window: { left: 13, right: 13, top: 15, bottom: 14 },
  },
  {
    id: 'haoyunshibei',
    name: '好运十倍',
    code: 'HYX',
    seal: '运',
    slogan: '金光满堂 · 好运翻倍',
    image: `${import.meta.env.BASE_URL}scratch-themes/haoyunshibei-clean.webp`,
    fallback: 'linear-gradient(158deg,#f7c948 0%,#eda01f 42%,#f8d777 66%,#cf8410 100%)',
    ink: '#5a2c00',
    inkSoft: 'rgba(90,44,0,0.62)',
    accent: '#8a4a00',
    panel: '#fffaf0',
    panelInk: '#8a4a00',
    motif: 'rgba(255,255,255,0.34)',
    decor: '🎉',
    sealInk: '#fff7e6',
    window: { left: 12, right: 12, top: 14, bottom: 13 },
  },
  {
    id: 'dianshichengjin',
    name: '点石成金',
    code: 'DSJ',
    seal: '金',
    slogan: '黑金鎏光 · 点石成金',
    image: `${import.meta.env.BASE_URL}scratch-themes/dianshichengjin-wide.webp`,
    fallback: 'linear-gradient(158deg,#0e0d10 0%,#221b11 40%,#4b3618 70%,#0b0a0c 100%)',
    ink: '#c39f11',
    inkSoft: 'rgba(174, 168, 156, 0.62)',
    accent: '#f0c466',
    panel: '#1b1712',
    panelInk: '#3ae24a',
    motif: 'rgba(240,196,102,0.18)',
    decor: '✨',
    sealInk: '#2a1c05',
    window: { left: 13, right: 13, top: 15, bottom: 17 },
  },
  {
    id: 'shengxiao',
    name: '生肖系列',
    code: 'SXL',
    seal: '肖',
    slogan: '祥云纳福 · 岁岁平安',
    image: `${import.meta.env.BASE_URL}scratch-themes/shengxiao-wide.webp`,
    fallback: 'linear-gradient(158deg,#8f1616 0%,#cf302c 40%,#efa13c 76%,#951d1d 100%)',
    ink: '#fff5e8',
    inkSoft: 'rgba(255,245,232,0.7)',
    accent: '#ffe0a3',
    panel: '#fff7ea',
    panelInk: '#a01f1f',
    motif: 'rgba(255,224,163,0.18)',
    decor: '🐉',
    sealInk: '#7a1414',
    window: { left: 14, right: 14, top: 14, bottom: 14 },
  },
]

/** 生肖系列当前生肖：换成 '蛇' / '马' / '羊' … 票面文字跟着变（图也可以换） */
export const SCRATCH_ZODIAC = '龙'

/** 生肖票面展示的生肖图案：换生肖时同步改这里 */
export const SCRATCH_ZODIAC_EMOJI: Record<string, string> = {
  鼠: '🐭', 牛: '🐮', 虎: '🐯', 兔: '🐰', 龙: '🐉', 蛇: '🐍',
  马: '🐴', 羊: '🐑', 猴: '🐵', 鸡: '🐔', 狗: '🐶', 猪: '🐷',
}

export const DEFAULT_THEME_ID: ScratchThemeId = 'xixiangfeng'

/** 按 id 取主题；旧卡没存主题时回落到第一套 */
export function themeOf(id?: string | null): ScratchTheme {
  return SCRATCH_THEMES.find((t) => t.id === id) ?? SCRATCH_THEMES[0]
}

/* ------------------------------ 奖池配置区 ------------------------------ */

export type ScratchTier = 'big' | 'small' | 'none'

/** 刮刮乐玩法：数字对比 / 图符匹配 / 大小比拼 / 相加凑数 */
export type ScratchPlay = 'match-number' | 'symbol-one' | 'symbol-three' | 'compare' | 'sum'
export type ScratchPlayChoice = ScratchPlay | 'random'

export const SCRATCH_PLAYS: { id: ScratchPlay; name: string; hint: string }[] = [
  { id: 'match-number', name: '数字碰碰', hint: '刮出与目标相同的号码' },
  { id: 'symbol-one', name: '图符匹配', hint: '刮出指定图符' },
  { id: 'symbol-three', name: '三图同款', hint: '集齐 3 个相同图符' },
  { id: 'compare', name: '大小比拼', hint: '我的分数大于目标分数' },
  { id: 'sum', name: '相加凑数', hint: '3 个数字相加等于目标和' },
]

export const SCRATCH_PLAY_RULES: Record<ScratchPlay, string> = {
  'match-number': '刮出相同号码即得该格奖励',
  'symbol-one': '刮出指定图符即得该格奖励',
  'symbol-three': '集齐 3 个指定图符即中奖',
  compare: '刮出的分数大于目标分数即中奖',
  sum: '3 个数字相加等于目标和即中奖',
}

/** 图符玩法用的图案池，10 个足够给三图同款做「中奖 3 个 + 其余不重复」 */
export const SCRATCH_SYMBOLS = ['🍓', '🍊', '🍇', '🍒', '🌸', '⭐', '💎', '🐉', '🧧', '🎁']

/** 老票没有 play 字段时按数字碰碰展示；异常值也收敛到它，避免票面规则对不上格子 */
export function playOf(card: { play?: ScratchPlay }): ScratchPlay {
  return SCRATCH_PLAYS.some((p) => p.id === card.play) ? (card.play as ScratchPlay) : 'match-number'
}

/** 票面规则：优先用出票时存下的文案，老票 / 脏数据回落到该玩法的默认规则 */
export function ruleOf(card: { play?: ScratchPlay; rule?: string }): string {
  return card.rule || SCRATCH_PLAY_RULES[playOf(card)]
}

/**
 * 默认中奖概率（三者之和 = 1）：大奖 1% / 小奖 30% / 谢谢参与 69%。
 * 老票没有出票人信息时按这套默认口径展示。
 */
export const SCRATCH_ODDS: ScratchOdds = {
  big: 0.01,
  small: 0.3,
  none: 0.69,
}

export interface ScratchOdds {
  big: number
  small: number
  none: number
}

/**
 * 概率档位只认成员 ID 上持久化的 scratch_luck（管理端设置），
 * 不认昵称——昵称随时可改，档位跟随成员 ID 永远不变。
 */
export type ScratchLuck = 'high' | 'low'

export const SCRATCH_ODDS_BY_LUCK: Record<ScratchLuck, ScratchOdds> = {
  /** 高中奖率档：大奖 1% / 小奖 36% / 谢谢参与 63%（合计 37%） */
  high: { big: 0.01, small: 0.36, none: 0.63 },
  /** 低中奖率档：大奖 1% / 小奖 24% / 谢谢参与 75%（合计 25%） */
  low: { big: 0.01, small: 0.24, none: 0.75 },
}

/** 出票时按档位取概率；未设置或旧会话（迁移 0056 未跑）回退默认 31% */
export function oddsOf(luck?: string | null): ScratchOdds {
  return luck === 'high' || luck === 'low' ? SCRATCH_ODDS_BY_LUCK[luck] : SCRATCH_ODDS
}

/**
 * 奖池：只有红包奖励，没有实物。
 * ⚠ 维护规则：所有奖项（big + small）金额互不重复——同一金额只允许出现一次，
 * 加新奖项前先检查这边已有的数字。
 */
export const SCRATCH_POOL: Record<ScratchTier, string[]> = {
  /** 大奖：大额红包，30.00 ~ 1000.00（精确到分） */
  big: [
    '红包 1000.00 ¥',
    '红包 888.88 ¥',
    '红包 666.66 ¥',
    '红包 520.00 ¥',
    '红包 400.00 ¥',
    '红包 300.00 ¥',
    '红包 200.00 ¥',
    '红包 150.00 ¥',
    '红包 100.00 ¥',
    '红包 80.00 ¥',
    '红包 50.00 ¥',
    '红包 30.00 ¥',
  ],
  /** 小奖：小额红包，20.00 ~ 28.88，与大奖金额互不重复（精确到分） */
  small: [
    '红包 28.88 ¥',
    '红包 26.60 ¥',
    '红包 25.25 ¥',
    '红包 23.33 ¥',
    '红包 22.22 ¥',
    '红包 21.00 ¥',
    '红包 20.50 ¥',
    '红包 20.00 ¥',
  ],
  /** 谢谢参与（默认 69%）：也要说得甜一点，别让人扫兴 */
  none: [
    '谢谢惠顾，再接再厉～',
    '谢谢惠顾，刮个寂寞～',
    '谢谢惠顾，下次一定～',
    '谢谢惠顾，甜蜜正在路上～',
    '谢谢惠顾，今日好运攒下啦～',
    '谢谢惠顾，差一点点～',
    '谢谢惠顾，留到明天吧～',
    '谢谢惠顾，空手也是一种浪漫～',
    '谢谢惠顾，下张会更甜～',
    '谢谢惠顾，好运正在排队～',
  ],
}

const pickOne = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]

// 开发期兜底：万一有人在奖池里写了重复金额，控制台直接喊出来，别等到线上才发现
if (import.meta.env.DEV) {
  const all = [...SCRATCH_POOL.big, ...SCRATCH_POOL.small]
  const dup = all.filter((v, i) => all.indexOf(v) !== i)
  if (dup.length) console.warn('[刮刮乐] 奖池存在重复奖项（违反「不重复」规则）：', dup)
}

/** 抽一个结果：先按出票人档位掷奖级，再在对应奖池里等概率选文案 */
export function drawScratchResult(luck?: string | null): { tier: ScratchTier; prize: string } {
  const odds = oddsOf(luck)
  const roll = Math.random()
  if (roll < odds.big) return { tier: 'big', prize: pickOne(SCRATCH_POOL.big) }
  if (roll < odds.big + odds.small) return { tier: 'small', prize: pickOne(SCRATCH_POOL.small) }
  return { tier: 'none', prize: pickOne(SCRATCH_POOL.none) }
}

/** 旧卡没有 tier 字段时，用文案兜底推断（历史数据兼容） */
export function tierOf(card: { tier?: ScratchTier; prize: string }): ScratchTier {
  if (card.tier === 'big' || card.tier === 'small' || card.tier === 'none') return card.tier
  return card.prize.startsWith('谢谢惠顾') ? 'none' : 'small'
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 彩票编号：代号-日期-4 位随机，和真票的游戏编号观感一致 */
export function makeTicketNo(theme: ScratchTheme, at = new Date()): string {
  const date = `${at.getFullYear()}${pad2(at.getMonth() + 1)}${pad2(at.getDate())}`
  const tail = String(Math.floor(Math.random() * 9000) + 1000)
  return `${theme.code}-${date}-${tail}`
}

/** 旧卡没存编号时，用卡 id 派生一个稳定编号（刷新不会变） */
export function fallbackTicketNo(cardId: string, theme: ScratchTheme): string {
  const digits = cardId.replace(/[^0-9]/g, '').slice(0, 4) || '0000'
  return `${theme.code}-${digits}`
}

/* ============================================================================
 *  多格刮奖配置区（仿纸质刮刮乐的「对号码」玩法）
 * ----------------------------------------------------------------------------
 *  玩法：票面上印着一个「中奖号码」（0-9），刮奖区是 3×3 个小涂层格，
 *  每格下面藏着一组「号码 + 文字」；刮开后号码 == 中奖号码的那格就是奖励，
 *  其余格子是安慰小字。全部格子刮开，整票才揭晓并记入历史。
 * ========================================================================== */

export interface ScratchCell {
  /** 印在这格涂层下的号码 / 分数；图符玩法里不用 */
  n: number
  /** 涂层下的文字：中奖格是奖品，其余是安慰话 */
  prize: string
  /** 这一格是否中奖（可能有多格同时中奖，如三图同款 / 相加凑数） */
  win: boolean
  /** 图符玩法下这格藏的图案；数字玩法没有 */
  symbol?: string
}

/** 刮奖区格子数量（3×3）。改成 12 就会自动排成 4×3，布局自适应 */
export const SCRATCH_CELL_COUNT = 9

/** 号码取值范围：0 ~ SCRATCH_CELL_MAX（含） */
export const SCRATCH_CELL_MAX = 9

/** 单格刮开多少比例算「这格刮开了」：35% 即揭晓 */
export const CELL_REVEAL_RATIO = 0.35

/** 相加凑数：目标和范围；所有刮开数字严格小于目标和，目标和绝不小于任何已刮开的数字 */
export const SCRATCH_SUM_TARGET_MIN = 15
export const SCRATCH_SUM_TARGET_MAX = 24

/** 没中奖的格子里刮出来的安慰小字（等概率随机，尽量不重复） */
export const SCRATCH_CELL_FILLER: string[] = [
  '好运攒一攒', '差一点点～', '再接再厉', '甜蜜在路上', '下次一定',
  '谢谢惠顾', '继续刮刮看', '好运排队中', '小小的遗憾', '甜味预告',
]

/**
 * 出一整张票：先按出票人档位掷奖级，再按所选玩法摆格子。
 * - 老票没有 play 字段，票面按「数字碰碰」渲染，历史记录不变样
 * - 中奖格可能不止一个（三图同款 / 相加凑数），但整票只记一个奖品
 * - prize 是整票结果（历史记录、通知里显示的就是它）
 */
export function drawScratchCells(
  luck?: string | null,
  choice: ScratchPlayChoice = 'random'
): {
  tier: ScratchTier
  prize: string
  lucky: number
  play: ScratchPlay
  rule: string
  targetSymbol?: string
  cells: ScratchCell[]
} {
  const odds = oddsOf(luck)
  const roll = Math.random()
  const tier: ScratchTier = roll < odds.big ? 'big' : roll < odds.big + odds.small ? 'small' : 'none'
  const play: ScratchPlay =
    choice === 'random' ? SCRATCH_PLAYS[Math.floor(Math.random() * SCRATCH_PLAYS.length)].id : choice
  const won = tier !== 'none'
  const winPrize = won ? pickOne(tier === 'big' ? SCRATCH_POOL.big : SCRATCH_POOL.small) : ''

  const rand = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1))
  const shuffled = <T,>(list: readonly T[]): T[] => {
    const a = [...list]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
  }
  const pickSlots = (count: number) =>
    shuffled(Array.from({ length: SCRATCH_CELL_COUNT }, (_, i) => i)).slice(0, count)

  const cells: ScratchCell[] = Array.from({ length: SCRATCH_CELL_COUNT }, () => ({ n: 0, prize: '', win: false }))
  let lucky = 0
  let targetSymbol: string | undefined

  if (play === 'match-number') {
    lucky = rand(0, SCRATCH_CELL_MAX)
    const otherNumbers = Array.from({ length: SCRATCH_CELL_MAX + 1 }, (_, i) => i).filter((n) => n !== lucky)
    for (const cell of cells) cell.n = pickOne(otherNumbers)
    if (won) {
      const idx = pickSlots(1)[0]
      cells[idx] = { n: lucky, prize: winPrize, win: true }
    }
  } else if (play === 'symbol-one') {
    targetSymbol = pickOne(SCRATCH_SYMBOLS)
    const others = SCRATCH_SYMBOLS.filter((s) => s !== targetSymbol)
    for (const cell of cells) cell.symbol = pickOne(others)
    if (won) {
      const idx = pickSlots(1)[0]
      cells[idx] = { n: 0, symbol: targetSymbol, prize: winPrize, win: true }
    }
  } else if (play === 'symbol-three') {
    targetSymbol = pickOne(SCRATCH_SYMBOLS)
    const others = shuffled(SCRATCH_SYMBOLS.filter((s) => s !== targetSymbol))
    if (won) {
      pickSlots(3).forEach((idx) => {
        cells[idx] = { n: 0, symbol: targetSymbol, prize: winPrize, win: true }
      })
      let oi = 0
      for (const cell of cells) if (!cell.win) cell.symbol = others[oi++ % others.length]
    } else {
      // 非中奖票：其余 9 个图符各用一次，再把其中 2 格换成指定图符。
      // 这样既不会凑出 3 个指定图符，也不会出现 3 个别的相同图符却没中奖。
      const pool = shuffled(others)
      cells.forEach((cell, i) => {
        cell.symbol = pool[i]
      })
      pickSlots(2).forEach((idx) => {
        cells[idx].symbol = targetSymbol
      })
    }
  } else if (play === 'compare') {
    lucky = rand(3, 8)
    for (const cell of cells) cell.n = rand(0, lucky)
    if (won) {
      const idx = pickSlots(1)[0]
      cells[idx] = { n: lucky + rand(1, 5), prize: winPrize, win: true }
    }
  } else {
    // 相加凑数：所有数字严格小于目标和，目标和绝不会小于任何已刮开的数字。
    // 出局格取「略大于目标和一半」的区间：任意两个出局格之和必然大于目标和；
    // 再排除与中奖格相同的数字，使「1 个出局格 + 2 个中奖格」也不可能是目标和，
    // 于是全票只有唯一一组三数之和等于目标和；未中奖时任意三格都会超出目标和。
    lucky = rand(SCRATCH_SUM_TARGET_MIN, SCRATCH_SUM_TARGET_MAX)
    const winNums: number[] = []
    if (won) {
      let a = 0
      let b = 0
      let c = 0
      for (let i = 0; i < 50; i++) {
        a = rand(1, 9)
        b = rand(1, 9)
        c = lucky - a - b
        if (c >= 1 && c <= 9) break
      }
      if (c < 1 || c > 9) {
        a = Math.min(9, lucky - 2)
        b = Math.min(9, lucky - a - 1)
        c = lucky - a - b
      }
      winNums.push(a, b, c)
      const slots = pickSlots(3)
      ;[a, b, c].forEach((n, k) => {
        cells[slots[k]] = { n, prize: winPrize, win: true }
      })
    }
    const loserMin = Math.floor(lucky / 2) + 1
    const loserPool = Array.from({ length: lucky - loserMin }, (_, i) => loserMin + i).filter(
      (n) => !winNums.includes(n)
    )
    for (const cell of cells) if (!cell.win) cell.n = pickOne(loserPool)
  }

  const fillers = shuffled(SCRATCH_CELL_FILLER)
  let fi = 0
  for (const cell of cells) {
    if (cell.win) continue
    cell.prize = fillers[fi % fillers.length]
    fi += 1
  }

  return {
    tier,
    prize: won ? winPrize : pickOne(SCRATCH_POOL.none),
    lucky,
    play,
    rule: SCRATCH_PLAY_RULES[play],
    targetSymbol,
    cells,
  }
}
