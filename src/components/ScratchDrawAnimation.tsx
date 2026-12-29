import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { ScratchTheme } from '../lib/scratchThemes'

/**
 * 刮刮乐抽卡动画（参考常见开源抽卡特效：扇形展牌 → 3D 翻牌揭晓 → 光环与星屑爆发）。
 * 纯 CSS 3D + Portal 实现，不新增依赖；结果早已在出票时定死，这里只做视觉反馈。
 * 点击任意处可跳过；系统开启「减弱动态效果」时自动缩短时长。
 */
export default function ScratchDrawAnimation({
  open,
  theme,
  ticketNo,
  onDone,
}: {
  open: boolean
  theme: ScratchTheme
  ticketNo?: string
  onDone: () => void
}) {
  const [phase, setPhase] = useState<'shuffle' | 'flip'>('shuffle')

  useEffect(() => {
    if (!open) return
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    setPhase('shuffle')
    const flipTimer = window.setTimeout(() => setPhase('flip'), reduced ? 120 : 900)
    const doneTimer = window.setTimeout(onDone, reduced ? 700 : 2100)
    return () => {
      window.clearTimeout(flipTimer)
      window.clearTimeout(doneTimer)
    }
  }, [open, onDone])

  if (!open) return null

  const accentStyle = { '--draw-accent': theme.accent, '--draw-ink': theme.panelInk } as CSSProperties

  return createPortal(
    <div className="scratch-draw-overlay" role="dialog" aria-modal="true" aria-label="刮刮乐抽卡动画" onClick={onDone}>
      <div className="scratch-draw-glow" style={accentStyle} aria-hidden />
      {phase === 'flip' && <div className="scratch-draw-burst" style={accentStyle} aria-hidden />}
      <div className="scratch-draw-sparks" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * Math.PI * 2
          const radius = 120 + (i % 3) * 34
          return (
            <span
              key={i}
              className="scratch-draw-spark"
              style={
                {
                  '--spark-x': `${Math.round(Math.cos(angle) * radius)}px`,
                  '--spark-y': `${Math.round(Math.sin(angle) * radius)}px`,
                  animationDelay: `${0.85 + i * 0.045}s`,
                } as CSSProperties
              }
            >
              {i % 3 === 0 ? '✦' : '✨'}
            </span>
          )
        })}
      </div>

      <div className="scratch-draw-stage" onClick={(e) => e.stopPropagation()}>
        <div className="scratch-draw-deck" style={accentStyle}>
          <div className="scratch-draw-card scratch-draw-card--left" aria-hidden>
            <div className="scratch-draw-face scratch-draw-face--back">
              <span className="scratch-draw-seal">{theme.seal}</span>
            </div>
          </div>
          <div className="scratch-draw-card scratch-draw-card--right" aria-hidden>
            <div className="scratch-draw-face scratch-draw-face--back">
              <span className="scratch-draw-seal">{theme.seal}</span>
            </div>
          </div>
          <div className="scratch-draw-card scratch-draw-card--main">
            <div className={`scratch-draw-flipper${phase === 'flip' ? ' is-flipped' : ''}`}>
              <div className="scratch-draw-face scratch-draw-face--back">
                <span className="scratch-draw-seal">{theme.seal}</span>
                <span className="scratch-draw-back-title">{theme.name}</span>
              </div>
              <div className="scratch-draw-face scratch-draw-face--front" style={{ background: theme.fallback }}>
                <span className="scratch-draw-front-decor">{theme.decor}</span>
                <strong className="scratch-draw-front-name" style={{ color: theme.ink }}>
                  {theme.name}
                </strong>
                <span className="scratch-draw-front-tag" style={{ color: theme.accent }}>
                  出票啦
                </span>
                {ticketNo && (
                  <span className="scratch-draw-front-no" style={{ color: theme.inkSoft }}>
                    {ticketNo}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <p className="scratch-draw-caption">
          {phase === 'shuffle' ? '正在洗牌出票…' : `「${theme.name}」出票啦，开刮！`}
        </p>
        <p className="scratch-draw-hint">点任意处继续</p>
      </div>
    </div>,
    document.body
  )
}
