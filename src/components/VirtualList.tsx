import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, type ReactNode } from 'react'

type Props<T> = {
  items: readonly T[]
  getKey: (item: T, index: number) => string
  renderItem: (item: T, index: number) => ReactNode
  /** 滚动视口高度 */
  height?: number
  estimateSize?: number
  overscan?: number
  className?: string
}

/**
 * 定高滚动容器内的虚拟列表：只渲染视口附近的项，长列表不会一次生成上千个 DOM。
 * 行高由 measureElement 实测，卡片高度不一致也不会错位。
 */
export default function VirtualList<T>({
  items,
  getKey,
  renderItem,
  height = 320,
  estimateSize = 44,
  overscan = 6,
  className = '',
}: Props<T>) {
  const parentRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: (index) => getKey(items[index], index),
  })

  return (
    <div ref={parentRef} className={`overflow-y-auto overscroll-contain ${className}`} style={{ height }}>
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((row) => (
          <div
            key={row.key}
            data-index={row.index}
            ref={virtualizer.measureElement}
            className="absolute left-0 top-0 w-full"
            style={{ transform: `translateY(${row.start}px)` }}
          >
            {renderItem(items[row.index], row.index)}
          </div>
        ))}
      </div>
    </div>
  )
}
