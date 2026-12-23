import { useEffect, useMemo, useRef, useState } from 'react'
import { createLoveTree3D, loadThreeModules, type LoveTree3DHandle, type WeatherId } from '../lib/loveTree3d'
import { loveTreeVisual } from '../lib/loveTree'
import { weatherForWarmth } from '../lib/loveTreeWeather'
import { useWarmth } from '../lib/queries'
import LoveTreeFallback from './LoveTreeFallback'

/**
 * 3D 爱心树：加载 Three.js CDN 后自动播放，支持触屏旋转。
 * 天气不提供手动按钮，而是由「关系温度」与当前时间自动决定：
 * 温度高偏晴 / 星空夜，温度低偏阴雨雪，昼夜随实时时钟切换。
 * 网络不可用 / 浏览器不支持 WebGL 时自动回退到 SVG 插画版，不留白屏。
 */
export default function LoveTree({
  streak,
  water,
  wateredMine,
  wateredPeer,
  memberId,
  friendId,
}: {
  streak: number
  water: number
  wateredMine: boolean
  wateredPeer: boolean
  memberId: string | null
  friendId: string | null
}) {
  const v = loveTreeVisual(streak, water)
  const { data: warmth } = useWarmth(memberId, friendId)
  /** 每分钟推进一次时钟，跨过 6:00 / 18:00 时昼夜天气自动切换 */
  const [now, setNow] = useState(() => new Date())
  const weather: WeatherId = useMemo(() => weatherForWarmth(warmth?.temp, now), [warmth?.temp, now])
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const hostRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<LoveTree3DHandle | null>(null)
  const weatherRef = useRef(weather)
  weatherRef.current = weather

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const growth = useMemo(
    () => ({ size: v.size, canopy: v.canopy, dormant: v.dormant, seed: v.seed }),
    [v.size, v.canopy, v.dormant, v.seed]
  )
  const growthRef = useRef(growth)
  growthRef.current = growth

  useEffect(() => {
    let alive = true
    loadThreeModules()
      .then((modules) => {
        const host = hostRef.current
        if (!alive || !host) return
        handleRef.current = createLoveTree3D(host, modules, weatherRef.current, growthRef.current)
        setReady(true)
      })
      .catch((error: unknown) => {
        console.error('3D 爱心树加载失败，回退到插画版', error)
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
      handleRef.current?.destroy()
      handleRef.current = null
    }
  }, [])

  useEffect(() => {
    handleRef.current?.setGrowth(growth)
  }, [growth])

  useEffect(() => {
    handleRef.current?.setWeather(weather)
  }, [weather])

  const visible = ready && !failed

  return (
    <div className="relative overflow-hidden rounded-2xl">
      <div className="relative h-[300px] w-full sm:h-[340px]">
        <div
          ref={hostRef}
          role="img"
          aria-label={`3D 爱心树，累计浇水 ${water} 次，可滑动旋转视角`}
          className={`absolute inset-0 touch-pan-y transition-opacity duration-700 ${visible ? 'opacity-100' : 'opacity-0'}`}
        />
        {!visible && (
          <div className="absolute inset-0 flex items-center justify-center [&>div]:w-full">
            <LoveTreeFallback streak={streak} water={water} wateredMine={wateredMine} wateredPeer={wateredPeer} />
          </div>
        )}
      </div>
    </div>
  )
}
