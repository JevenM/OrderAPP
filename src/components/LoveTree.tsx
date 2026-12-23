import { useEffect, useMemo, useRef, useState } from 'react'
import {
  WEATHER_PRESETS,
  createLoveTree3D,
  loadThreeModules,
  type LoveTree3DHandle,
  type WeatherId,
} from '../lib/loveTree3d'
import { loveTreeVisual } from '../lib/loveTree'
import LoveTreeFallback from './LoveTreeFallback'

/**
 * 3D 爱心树：加载 Three.js CDN 后自动播放，支持触屏旋转与天气切换。
 * 网络不可用 / 浏览器不支持 WebGL 时自动回退到 SVG 插画版，不留白屏。
 */
export default function LoveTree({
  streak,
  water,
  wateredMine,
  wateredPeer,
}: {
  streak: number
  water: number
  wateredMine: boolean
  wateredPeer: boolean
}) {
  const v = loveTreeVisual(streak, water)
  const [weather, setWeather] = useState<WeatherId>('night')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const hostRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<LoveTree3DHandle | null>(null)
  const weatherRef = useRef(weather)
  weatherRef.current = weather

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

      {visible && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap justify-end gap-1 p-2">
            {WEATHER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setWeather(preset.id)}
                className={`chip pointer-events-auto border-white/15 bg-black/25 text-[10px] text-white/90 backdrop-blur-sm ${
                  weather === preset.id ? '!border-rose-300/70 !bg-rose-500/40 !text-white' : ''
                }`}
                title={`${preset.label}背景`}
              >
                {preset.icon} {preset.label}
              </button>
            ))}
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] backdrop-blur-sm ${
                wateredMine ? 'bg-sky-500/35 text-white' : 'bg-black/25 text-white/60'
              }`}
            >
              💧 我{wateredMine ? '已浇水' : '待浇水'}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] backdrop-blur-sm ${
                wateredPeer ? 'bg-sky-500/35 text-white' : 'bg-black/25 text-white/60'
              }`}
            >
              💧 TA{wateredPeer ? '已浇水' : '待浇水'}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
