import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { sfx } from '../lib/sfx'
import {
  CELL_REVEAL_RATIO,
  SCRATCH_ZODIAC,
  SCRATCH_ZODIAC_EMOJI,
  playOf,
  ruleOf,
  type ScratchCell,
  type ScratchPlay,
  type ScratchTheme,
  type ScratchTier,
} from '../lib/scratchThemes'

/**
 * 单张刮刮乐票面（参考国内福利彩票刮刮乐票面样式）：
 * - 外层：主题背景（配了图用图，没配图用渐变 + 暗纹兜底）+ 纸质纤维纹理
 * - 票头：主题名、副标题、彩票编号
 * - 多格玩法：票面印着目标（号码 / 图符 / 目标分数 / 目标和），刮奖区 3×3 小涂层格；
 *   号码对对碰、图符匹配、三图同款、大小比拼、相加凑数共用这套格面，规则由票面目标条说明
 * - 单格玩法（老票兼容）：一整块涂层，刮开 35% 自动整张揭晓
 * - 票尾：纯娱乐提示（没有任何充值 / 兑奖入口）
 *
 * 涂层只存在于前端；「是否已揭晓」由父组件按数据库状态决定，所以刷新后依然是揭开的票面。
 */

/** 大涂层逻辑坐标系（16:9），由 CSS 拉伸到容器，不关心设备像素比 */
const COVER_W = 640
const COVER_H = 360
/** 小涂层（每格）逻辑坐标系 */
const CELL_W = 200
const CELL_H = 150
/** 刮开比例达到这个值就自动揭晓 */
const REVEAL_RATIO = 0.35

const TIER_META: Record<ScratchTier, { icon: string; label: string }> = {
  big: { icon: '🏆', label: '甜蜜大奖' },
  small: { icon: '🎁', label: '甜蜜小奖' },
  none: { icon: '😅', label: '谢谢参与' },
}

/**
 * 纸纤维 + 印刷网点 + 极细斜纹：三层叠在一起才像实体彩票的涂布纸，
 * 不是一块纯色渐变。全部是 CSS 渐变，不新增图片资源。
 */
const PAPER_TEXTURE_STYLE = {
  backgroundImage: [
    'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 1px, transparent 1px 3px)',
    'repeating-linear-gradient(90deg, rgba(0,0,0,0.05) 0 1px, transparent 1px 4px)',
    'radial-gradient(circle, rgba(15,23,42,0.055) 0 0.6px, transparent 0.8px)',
    'repeating-linear-gradient(45deg, rgba(255,255,255,0.035) 0 1px, transparent 1px 5px)',
  ].join(', '),
  backgroundSize: 'auto, auto, 5px 5px, auto',
  backgroundPosition: '0 0, 0 0, 1px 2px, 0 0',
}

/** hex → rgba：纸牌与刮开的格面带透明度，看起来像印在底图上而不是一块白底 */
const withAlpha = (hex: string, alpha: number): string => {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!m) return hex
  const v = parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`
}

/* ------------------------------ 银粉涂层 ------------------------------ */

/**
 * 铺一层磨砂银粉涂层。
 * hint=false 时（小格子）不画提示文字，格子太小放不下；纸面观感一致。
 */
function paintCover(ctx: CanvasRenderingContext2D, w: number, h: number, hint = true) {
  // 1) 斜向金属渐变打底
  const grad = ctx.createLinearGradient(0, 0, w, h)
  grad.addColorStop(0, '#b6bfcb')
  grad.addColorStop(0.32, '#e9edf2')
  grad.addColorStop(0.55, '#ccd4de')
  grad.addColorStop(0.78, '#e2e7ee')
  grad.addColorStop(1, '#a4aebc')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  // 2) 银色颗粒：随机深浅小点，做出磨砂银粉的颗粒感
  const grains = Math.round((w * h) / (COVER_W * COVER_H) * 1100)
  for (let i = 0; i < grains; i += 1) {
    const x = Math.random() * w
    const y = Math.random() * h
    const r = Math.random() * 1.7 + 0.3
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = Math.random() > 0.48 ? 'rgba(255,255,255,0.55)' : 'rgba(118,130,148,0.3)'
    ctx.fill()
  }

  // 3) 斜向拉丝：涂层被压平时留下的细纹
  ctx.strokeStyle = 'rgba(255,255,255,0.16)'
  ctx.lineWidth = 1
  for (let x = -h; x < w; x += 7) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x + h, h)
    ctx.stroke()
  }

  // 4) 折光斑：银粉在灯下有明暗流动，不是一块均匀灰
  const sheen = ctx.createRadialGradient(w * 0.28, h * 0.18, 0, w * 0.28, h * 0.18, Math.max(w, h) * 0.85)
  sheen.addColorStop(0, 'rgba(255,255,255,0.46)')
  sheen.addColorStop(0.38, 'rgba(255,255,255,0.12)')
  sheen.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, w, h)

  // 5) 不规则压痕：亮线下方垫一条暗边，像指甲刮过银粉留下的划痕
  const scratches = Math.round((w * h) / (COVER_W * COVER_H) * 26)
  ctx.lineCap = 'round'
  for (let i = 0; i < scratches; i += 1) {
    const x = Math.random() * w
    const y = Math.random() * h
    const len = (0.03 + Math.random() * 0.12) * w
    const angle = -0.35 + Math.random() * 0.7
    const dx = Math.cos(angle) * len
    const dy = Math.sin(angle) * len
    ctx.strokeStyle = 'rgba(72,84,102,0.20)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(x, y + 1)
    ctx.lineTo(x + dx, y + dy + 1)
    ctx.stroke()
    ctx.strokeStyle = 'rgba(255,255,255,0.42)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + dx, y + dy)
    ctx.stroke()
  }

  // 6) 涂层边缘：上左高光、下右暗边，像压实的银粉边
  ctx.strokeStyle = 'rgba(255,255,255,0.38)'
  ctx.lineWidth = 2
  ctx.strokeRect(1, 1, w - 2, h - 2)
  ctx.strokeStyle = 'rgba(86,98,116,0.22)'
  ctx.lineWidth = 1
  ctx.strokeRect(2, 2, w - 4, h - 4)

  if (!hint) return
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(84,96,114,0.88)'
  ctx.font = '600 24px system-ui,-apple-system,sans-serif'
  ctx.fillText('🎫  刮开涂层', w / 2, h / 2 - 12)
  ctx.fillStyle = 'rgba(104,116,134,0.72)'
  ctx.font = '500 13px system-ui,-apple-system,sans-serif'
  ctx.fillText('刮开 35% 自动揭晓', w / 2, h / 2 + 20)
}

/**
 * 一个独立的涂层块：大涂层（整块刮奖区）或小涂层（多格玩法的一格）共用这套手势逻辑。
 * 刮开面积达到 ratio 自动回调 onClear（只回调一次）。
 */
function ScratchLayer({
  width,
  height,
  ratio,
  hint,
  radiusScale,
  onClear,
  sound,
}: {
  width: number
  height: number
  ratio: number
  hint: boolean
  /** 擦除笔触按涂层宽度等比缩放 */
  radiusScale: number
  onClear: () => void
  /** 每次刮擦播放的音效 */
  sound: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const toolRef = useRef<HTMLDivElement | null>(null)
  const flakesRef = useRef<HTMLDivElement | null>(null)
  const drawingRef = useRef(false)
  const doneRef = useRef(false)
  const lastRef = useRef<{ x: number; y: number } | null>(null)
  const lastClientXRef = useRef<number | null>(null)
  const lastCheckRef = useRef(0)
  const lastSoundRef = useRef(0)
  const lastFlakeRef = useRef(0)
  const lastFlakePointRef = useRef<{ x: number; y: number } | null>(null)
  const flakeTimersRef = useRef(new Set<number>())

  /** 小铲子直接改 DOM transform：pointermove 不触发 React 重渲染，跟手更稳 */
  const moveTool = (clientX: number, clientY: number, dx = 0) => {
    const tool = toolRef.current
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!tool || !rect) return
    const scale = Math.min(1, Math.max(0.72, radiusScale))
    const tilt = Math.max(-16, Math.min(16, dx * 0.55))
    tool.style.transform = `translate3d(${clientX - rect.left}px, ${clientY - rect.top}px, 0) translate(-50%, -72%) rotate(${-18 + tilt}deg) scale(${scale})`
    tool.style.opacity = '1'
  }

  const hideTool = () => {
    if (toolRef.current) toolRef.current.style.opacity = '0'
  }

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (ctx) paintCover(ctx, width, height, hint)
  }, [width, height, hint])

  useEffect(
    () => () => {
      flakeTimersRef.current.forEach((timer) => window.clearTimeout(timer))
      flakeTimersRef.current.clear()
    },
    []
  )

  /** 按 8px 步长采样 alpha 通道，算刮开比例 */
  const checkCleared = () => {
    if (doneRef.current) return
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    const data = ctx.getImageData(0, 0, width, height).data
    let cleared = 0
    let total = 0
    const step = 8
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        total += 1
        // alpha < 90 视为这一块已被刮掉
        if (data[(y * width + x) * 4 + 3] < 90) cleared += 1
      }
    }
    if (total > 0 && cleared / total >= ratio) {
      doneRef.current = true
      hideTool()
      onClear()
    }
  }

  /** 银粉碎屑：按时间 + 距离双节流，单图层最多 24 个节点，动画结束自动回收 */
  const spawnFlakes = (clientX: number, clientY: number) => {
    const box = flakesRef.current
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!box || !rect || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const now = performance.now()
    if (now - lastFlakeRef.current < 50) return
    const px = clientX - rect.left
    const py = clientY - rect.top
    const last = lastFlakePointRef.current
    if (last && Math.hypot(px - last.x, py - last.y) < 8) return
    lastFlakeRef.current = now
    lastFlakePointRef.current = { x: px, y: py }

    for (let i = 0; i < 3 && box.childElementCount < 24; i += 1) {
      const flake = document.createElement('span')
      const size = 2 + Math.random() * 3
      flake.className = 'st-scratch-flake'
      flake.style.left = `${px + (Math.random() - 0.5) * 12}px`
      flake.style.top = `${py + (Math.random() - 0.5) * 8}px`
      flake.style.width = `${size}px`
      flake.style.height = `${size}px`
      flake.style.background = Math.random() > 0.5 ? 'rgba(255,255,255,0.95)' : 'rgba(148,163,184,0.9)'
      flake.style.setProperty('--flake-dx', `${((Math.random() - 0.5) * 28).toFixed(1)}px`)
      flake.style.setProperty('--flake-dy', `${(8 + Math.random() * 18).toFixed(1)}px`)
      flake.style.setProperty('--flake-spin', `${Math.round((Math.random() - 0.5) * 180)}deg`)
      box.appendChild(flake)
      const timer = window.setTimeout(() => {
        flake.remove()
        flakeTimersRef.current.delete(timer)
      }, 760)
      flakeTimersRef.current.add(timer)
    }
  }

  const eraseAt = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas || doneRef.current) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = ((clientX - rect.left) / rect.width) * width
    const y = ((clientY - rect.top) / rect.height) * height

    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    // 从上一点连到当前点，快速滑动也不会断成一串圆点；刮痕加宽后刮开速度明显更快
    const last = lastRef.current
    if (last) {
      ctx.lineWidth = 58 * radiusScale
      ctx.beginPath()
      ctx.moveTo(last.x, last.y)
      ctx.lineTo(x, y)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(x, y, 29 * radiusScale, 0, Math.PI * 2)
    ctx.fill()
    lastRef.current = { x, y }
    spawnFlakes(clientX, clientY)

    const now = performance.now()
    // 刮擦声按 60ms 节流：太密会糊成一片噪音
    if (now - lastSoundRef.current > 60) {
      lastSoundRef.current = now
      sound()
    }
    // 覆盖率检查比较重（要读整张位图），120ms 一次足够跟手
    if (now - lastCheckRef.current > 120) {
      lastCheckRef.current = now
      checkCleared()
    }
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        className="absolute inset-0 h-full w-full cursor-pointer select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={(event) => {
          drawingRef.current = true
          lastRef.current = null
          lastClientXRef.current = event.clientX
          event.currentTarget.setPointerCapture(event.pointerId)
          moveTool(event.clientX, event.clientY)
          eraseAt(event.clientX, event.clientY)
        }}
        onPointerMove={(event) => {
          if (!drawingRef.current) return
          const dx = lastClientXRef.current === null ? 0 : event.clientX - lastClientXRef.current
          lastClientXRef.current = event.clientX
          moveTool(event.clientX, event.clientY, dx)
          eraseAt(event.clientX, event.clientY)
        }}
        onPointerUp={() => {
          drawingRef.current = false
          lastRef.current = null
          lastClientXRef.current = null
          hideTool()
          checkCleared()
        }}
        onPointerCancel={() => {
          drawingRef.current = false
          lastRef.current = null
          lastClientXRef.current = null
          hideTool()
        }}
        onPointerLeave={() => {
          drawingRef.current = false
          lastRef.current = null
          lastClientXRef.current = null
          hideTool()
        }}
      />

      {/* 小铲子与银粉只活在涂层这一层，3×3 多格不会串位；整层不吃指针事件 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div ref={flakesRef} className="absolute inset-0" />
        <div ref={toolRef} className="st-scratch-tool absolute left-0 top-0 opacity-0">
          <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden>
            <g transform="rotate(-12 24 24)">
              <rect x="21.5" y="3" width="5" height="24" rx="2.5" fill="#92400e" />
              <rect x="22.5" y="4" width="2" height="22" rx="1" fill="#d97706" opacity="0.85" />
              <path
                d="M13.5 26.5h21l-3.2 12.2c-0.45 1.75-2.05 3-3.85 3h-6.9c-1.8 0-3.4-1.25-3.85-3z"
                fill="#cbd5e1"
                stroke="#64748b"
                strokeWidth="1.4"
              />
              <path d="M16.5 29h15.5l-1.4 5.5H17.9z" fill="#f1f5f9" opacity="0.85" />
              <path d="M19.6 27h8.8" stroke="#94a3b8" strokeWidth="1" opacity="0.7" />
            </g>
          </svg>
        </div>
      </div>
    </>
  )
}

/** 多格玩法的本地进度：已刮开的格子下标。刮一半刷新不用重头再来 */
const openKey = (cardId: string) => `couple-scratch-open-${cardId}`

function readOpenCells(cardId: string): number[] {
  try {
    const raw = localStorage.getItem(openKey(cardId))
    if (!raw) return []
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)) : []
  } catch {
    return []
  }
}

function saveOpenCells(cardId: string, list: number[]) {
  try {
    localStorage.setItem(openKey(cardId), JSON.stringify(list))
  } catch {
    // 写不进去最多是刷新后重刮
  }
}

/* ------------------------------ 票面 ------------------------------ */

interface Props {
  theme: ScratchTheme
  ticketNo: string
  tier: ScratchTier
  prize: string
  revealed: boolean
  onReveal: () => void
  /** 只能看不能刮（对方的票）：涂层照常盖着，但不响应手势 */
  locked?: boolean
  /** 多格玩法：每个涂层格的内容；老卡没有这个字段，走单格涂层模式 */
  cells?: ScratchCell[]
  /** 多格玩法：印在票面上的目标号码 / 目标分数 / 目标和 */
  lucky?: number
  /** 玩法：老票没有，按数字碰碰渲染 */
  play?: ScratchPlay
  /** 玩法规则文案：老票没有，按数字碰碰兜底 */
  rule?: string
  /** 图符玩法印在票面上的目标图符 */
  targetSymbol?: string
}

export default function ScratchTicket({
  theme,
  ticketNo,
  tier,
  prize,
  revealed,
  onReveal,
  locked = false,
  cells,
  lucky,
  play,
  rule,
  targetSymbol,
}: Props) {
  const meta = TIER_META[tier]
  const zodiac = theme.id === 'shengxiao' ? SCRATCH_ZODIAC : ''
  const zodiacEmoji = zodiac ? (SCRATCH_ZODIAC_EMOJI[zodiac] ?? '🐉') : ''
  const multi = Array.isArray(cells) && cells.length > 0
  const resolvedPlay = playOf({ play })
  const symbolPlay = resolvedPlay === 'symbol-one' || resolvedPlay === 'symbol-three'
  const targetLabel = symbolPlay
    ? resolvedPlay === 'symbol-three'
      ? '集齐图符'
      : '指定图符'
    : resolvedPlay === 'compare'
      ? '目标分数'
      : resolvedPlay === 'sum'
        ? '目标和'
        : '中奖号码'
  const targetValue = symbolPlay ? targetSymbol ?? '?' : lucky ?? '?'
  const playRule = ruleOf({ play, rule })

  /* 多格玩法：本地已刮开的格子。整票（数据库）揭晓后全部视为已开 */
  const [openSet, setOpenSet] = useState<Set<number>>(() => {
    if (!multi || revealed) return new Set(multi ? cells!.map((_, i) => i) : [])
    return new Set(readOpenCells(ticketNo + prize))
  })

  /* ------------------------------ 中奖礼盒特效 ------------------------------ */

  /** 整票刮完且中奖时弹出全屏开礼盒庆祝（谢谢参与不弹，避免扫兴） */
  const [celebrate, setCelebrate] = useState(false)

  /** 彩带粒子参数固定在会话内，避免每次渲染跳动 */
  const bits = useMemo(
    () =>
      Array.from({ length: 20 }, (_, i) => ({
        emoji: ['✨', '🎉', '💝', '⭐', '🎊', '💖'][i % 6],
        left: `${3 + Math.random() * 94}%`,
        delay: `${(Math.random() * 1.2).toFixed(2)}s`,
        duration: `${(1.6 + Math.random() * 1.2).toFixed(2)}s`,
        size: `${14 + Math.random() * 14}px`,
      })),
    []
  )

  useEffect(() => {
    if (!celebrate) return
    const timer = window.setTimeout(() => setCelebrate(false), 3200)
    return () => window.clearTimeout(timer)
  }, [celebrate])

  /** 刮开一格：记录进度、轻音效；全部格子都开了才整票揭晓（上报数据库） */
  const openCell = (index: number, total: number) => {
    sfx.cellReveal()
    const next = new Set(openSet)
    next.add(index)
    saveOpenCells(ticketNo + prize, [...next])
    setOpenSet(next)
    if (next.size >= total) {
      sfx.reveal()
      if (tier !== 'none') setCelebrate(true)
      onReveal()
    }
  }

  const isOpen = (index: number) => revealed || openSet.has(index)
  // 只在多格模式用：老票（单格涂层）没有 cells，直接读会炸
  const openCount = multi && revealed ? cells!.length : openSet.size

  // 底图的中央留白刮奖窗；刮奖格只落在窗内，四周装饰花边完整露出，不遮盖、不压边
  const win = theme.window ?? { left: 20, right: 20, top: 27, bottom: 27 }
  const windowStyle = {
    left: `${win.left + 2}%`,
    right: `${win.right + 2}%`,
    top: `${win.top + 2}%`,
    bottom: `${win.bottom + 2}%`,
  }
  // 上下纸牌：带透明度并轻微模糊，隐约透出底图颜色，不抢刮奖区的视觉焦点
  const plaqueStyle = {
    background: withAlpha(theme.panel, 0.55),
    color: theme.panelInk,
    backdropFilter: 'blur(3px)',
    WebkitBackdropFilter: 'blur(3px)',
    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.34), 0 4px 14px rgba(0,0,0,0.14)',
  }
  // 刮开后格面透明：号码与文字看起来印在底图上；格框用票面墨色低透明度描边
  const cellBorder = `inset 0 0 0 1px ${withAlpha(theme.panelInk, 0.26)}`

  return (
    <div className="mx-auto w-full max-w-[360px] space-y-2">
      {/* 票头 + 玩法目标合并成一张纸牌：首行是印章/主题/编号，第二行是目标标签 / 数值 / 规则 */}
      <div className="space-y-1.5 rounded-xl px-3 py-2" style={plaqueStyle}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-sm font-black shadow-sm"
              style={{ color: theme.sealInk, background: theme.accent }}
            >
              {theme.seal}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-black leading-tight tracking-wide">
                {theme.name}
                {zodiac ? ` · ${zodiac}` : ''}
              </div>
              <div className="truncate text-[9px] leading-tight opacity-70">{theme.slogan}</div>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[8px] leading-none opacity-70">彩票编号</div>
            <div className="mt-0.5 font-mono text-[9px] leading-none tabular-nums tracking-tight">
              {ticketNo}
            </div>
          </div>
        </div>

        {multi && (
          <div className="flex items-center gap-2 border-t border-black/10 pt-1.5">
            <span className="shrink-0 text-[10px] font-semibold opacity-80">{targetLabel}</span>
            <span
              className={`grid shrink-0 place-items-center rounded-full px-1 text-sm font-black shadow-sm ${symbolPlay ? 'h-7' : 'h-6'}`}
              style={{ color: theme.sealInk, background: theme.accent }}
            >
              {targetValue}
            </span>
            {/* 规则与目标同一行，靠右对齐；过长时截断并可悬浮看全文 */}
            <span className="ml-auto min-w-0 truncate text-right text-[9px] leading-snug opacity-70" title={playRule}>
              {playRule}
            </span>
          </div>
        )}
      </div>

      {/* 票面：底图 2:3 同比例不裁切，中央大留白全部留给刮奖区 */}
      <div
        className="relative aspect-[2/3] w-full overflow-hidden rounded-2xl shadow-[0_12px_28px_-14px_rgba(15,23,42,0.55)] ring-1 ring-black/10"
        style={{ background: theme.fallback }}
      >
      {/* 背景图：2:3 与卡片同比例，object-cover 不裁切中央留白窗；
          图加载失败时隐藏 img，露出容器的主题渐变兜底，不会留下破图图标 */}
      {theme.image && (
        <img
          src={theme.image}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          aria-hidden
          onError={(event) => {
            event.currentTarget.style.display = 'none'
          }}
        />
      )}

      {/* 没有背景图时的暗纹兜底：两层点阵，位置错开一点更像印花 */}
      {!theme.image && (
        <div
          className="absolute inset-0"
          aria-hidden
          style={{
            backgroundImage: `radial-gradient(circle, ${theme.motif} 0 2px, transparent 2px), radial-gradient(circle, ${theme.motif} 0 1.5px, transparent 1.5px)`,
            backgroundSize: '26px 26px, 34px 34px',
            backgroundPosition: '0 0, 13px 17px',
          }}
        />
      )}

      {/* 纸质纤维 + 印刷网点 + 压痕裁切边：让票面不像纯色块 */}
      <div className="absolute inset-0 opacity-70" aria-hidden style={PAPER_TEXTURE_STYLE} />
      <div className="st-paper-edge absolute inset-0" aria-hidden />

      {/* 刮奖区：精确落在底图中央大留白窗内，3×3 格子均分，涂层内缩 3px 不压格框 */}
      <div className="absolute flex items-center justify-center" style={windowStyle}>
        {multi ? (
          <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-1.5">
            {cells!.map((cell, i) => {
              const open = isOpen(i)
              return (
                <div
                  key={i}
                  className="relative overflow-hidden rounded-lg"
                  style={
                    open && cell.win
                      ? { boxShadow: `0 0 0 2px ${theme.accent}, 0 0 10px ${theme.accent}66` }
                      : { boxShadow: cellBorder }
                  }
                >
                  {/* 格面透明：刮开后号码与文字像直接印在底图上；中奖格只叠一层半透明金 */}
                  <div
                    className="flex h-full w-full flex-col items-center justify-center gap-0.5 px-0.5 text-center"
                    style={{
                      background: open && cell.win
                        ? 'linear-gradient(160deg, rgba(255,243,214,0.78), rgba(255,230,173,0.62))'
                        : 'transparent',
                    }}
                  >
                    {open && cell.win && (
                      <span className="absolute right-1 top-1 text-[9px] leading-none">🎉</span>
                    )}
                    <span
                      className={`${cell.symbol ? 'text-lg' : 'text-sm'} font-black leading-none`}
                      style={{ color: open && cell.win ? '#b8860b' : theme.panelInk }}
                    >
                      {cell.symbol ?? cell.n}
                    </span>
                    <span
                      className={`max-w-full text-[8px] font-medium leading-tight ${
                        cell.prize.length > 8 ? 'line-clamp-2' : 'truncate'
                      }`}
                      style={{ color: open && cell.win ? '#8a6400' : theme.panelInk, opacity: 0.85 }}
                    >
                      {cell.prize}
                    </span>
                  </div>

                  {/* 涂层：四周留 3px 呼吸边，不贴格框；对方的票锁手势 */}
                  {!open && (
                    <div className={`absolute inset-[3px] overflow-hidden rounded-[6px] ${locked ? 'pointer-events-none' : ''}`}>
                      <ScratchLayer
                        width={CELL_W}
                        height={CELL_H}
                        ratio={CELL_REVEAL_RATIO}
                        hint={false}
                        radiusScale={CELL_W / COVER_W}
                        sound={() => sfx.scratch()}
                        onClear={() => !locked && openCell(i, cells!.length)}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          /* 单格（老票兼容）：一整块涂层，刮开 35% 自动整张揭晓；底面透明像印在底图上 */
          <div
            className="relative h-full w-full overflow-hidden rounded-xl"
            style={{ background: 'transparent', boxShadow: cellBorder }}
          >
            <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 px-3 text-center">
              {zodiacEmoji && <div className="text-lg leading-none opacity-80">{zodiacEmoji}</div>}
              <div className="text-xl leading-none">{meta.icon}</div>
              <div className="text-sm font-black tracking-wide" style={{ color: theme.panelInk }}>
                {meta.label}
              </div>
              <div className="text-[11px] font-medium leading-snug" style={{ color: theme.panelInk }}>
                {prize}
              </div>
            </div>

            {!revealed && (
              <div className={`absolute inset-[3px] overflow-hidden rounded-[9px] ${locked ? 'pointer-events-none' : ''}`}>
                <ScratchLayer
                  width={COVER_W}
                  height={COVER_H}
                  ratio={REVEAL_RATIO}
                  hint
                  radiusScale={1}
                  sound={() => sfx.scratch()}
                  onClear={() => {
                    sfx.reveal()
                    if (tier !== 'none') setCelebrate(true)
                    onReveal()
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>
      </div>

      {/* 票尾汇总与提示：放在卡片下方独立纸牌，不压底图花边 */}
      <div className="space-y-1 rounded-xl px-3 py-1.5" style={plaqueStyle}>
        {multi && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9px] font-semibold opacity-70">
              {openCount === cells!.length ? '我的奖品' : '刮奖进度'}
            </span>
            {openCount === cells!.length ? (
              <span className="truncate text-[10px] font-black">
                {meta.icon} {prize}
              </span>
            ) : (
              <span className="text-[10px] font-bold tabular-nums opacity-80">
                {openCount} / {cells!.length} 格
              </span>
            )}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-[8px] opacity-65">
          <span className="truncate">仅供情侣娱乐 · 不设充值 / 兑奖</span>
          <span className="shrink-0">
            {revealed ? '已开奖' : multi ? `已刮 ${openCount}/${cells!.length} 格` : '刮开涂层'}
          </span>
        </div>
      </div>

      {/* 中奖礼盒庆祝：Portal 挂到 body——票面外层有阴影/圆角/transform 的祖先，
          内联 fixed 会受 :active 变形影响（回声洞窟教训）；点击任意处或 3.2 秒后自动关闭 */}
      {celebrate &&
        createPortal(
          <div
            className="fixed inset-0 z-[75] flex touch-none items-center justify-center overflow-hidden bg-gradient-to-br from-rose-500/90 via-pink-500/90 to-orange-400/90 p-6"
            onPointerDown={() => setCelebrate(false)}
          >
            {bits.map((b, i) => (
              <span
                key={i}
                className="animate-confetti pointer-events-none absolute -top-6"
                style={{ left: b.left, animationDelay: b.delay, animationDuration: b.duration, fontSize: b.size }}
              >
                {b.emoji}
              </span>
            ))}
            <div className="animate-pop-in relative text-center">
              <div className="animate-bounce text-7xl drop-shadow-lg">🎁</div>
              <div className="mt-3 text-lg font-black tracking-widest text-white drop-shadow">
                {tier === 'big' ? '🏆 恭喜中大奖！' : '🎉 恭喜中奖！'}
              </div>
              <div className="mt-2 inline-block rounded-xl bg-white/20 px-4 py-2 text-sm font-bold text-white backdrop-blur-sm">
                {meta.icon} {prize}
              </div>
              <div className="mt-3 text-[11px] text-white/70">点击任意处关闭</div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
