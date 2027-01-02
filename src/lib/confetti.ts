/** 全屏庆祝共用的彩带粒子参数：固定在一次会话内，避免每次渲染跳动 */
export interface ConfettiBit {
  emoji: string
  left: string
  delay: string
  duration: string
  size: string
}

const CONFETTI_EMOJIS = ['💖', '✨', '🌸', '🎉', '💝', '💕']

export function makeConfettiBits(count = 16): ConfettiBit[] {
  return Array.from({ length: count }, (_, i) => ({
    emoji: CONFETTI_EMOJIS[i % CONFETTI_EMOJIS.length],
    left: `${4 + Math.random() * 90}%`,
    delay: `${(Math.random() * 1.4).toFixed(2)}s`,
    duration: `${(2.2 + Math.random() * 1.8).toFixed(2)}s`,
    size: `${Math.round(16 + Math.random() * 16)}px`,
  }))
}
