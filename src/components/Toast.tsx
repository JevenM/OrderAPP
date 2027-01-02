import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

type ToastKind = 'ok' | 'err'
type ToastAction = { label: string; onClick: () => void }
export type ToastValue = { show: (msg: string, kind?: ToastKind, action?: ToastAction) => void }
type ToastItem = { id: number; text: string; kind: ToastKind; action?: ToastAction }

const ToastContext = createContext<ToastValue>({ show: () => {} })
const TOAST_MS = 2600
const UNDO_TOAST_MS = 5000
const MAX_VISIBLE = 3

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const timers = useRef<number[]>([])

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const show = useCallback((text: string, kind: ToastKind = 'ok', action?: ToastAction) => {
    const id = nextId.current++
    // 队列化：并发提示各自独立、按 id 精确移除，不会互相覆盖或提前消失
    setItems((prev) => [...prev, { id, text, kind, action }].slice(-MAX_VISIBLE))
    const timer = window.setTimeout(() => {
      dismiss(id)
      timers.current = timers.current.filter((t) => t !== timer)
    }, action ? UNDO_TOAST_MS : TOAST_MS)
    timers.current.push(timer)
  }, [dismiss])

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t))
      timers.current = []
    },
    []
  )

  const value = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4">
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className={`animate-fade-down pointer-events-auto flex max-w-full items-center gap-3 rounded-xl px-4 py-2 text-center text-sm text-white shadow-lg ${
              item.kind === 'ok' ? 'bg-ok-600' : 'bg-danger-600'
            }`}
          >
            <span>{item.text}</span>
            {item.action && (
              <button
                type="button"
                className="shrink-0 rounded-lg bg-white/20 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/30"
                onClick={() => {
                  dismiss(item.id)
                  item.action?.onClick()
                }}
              >
                {item.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastValue {
  return useContext(ToastContext)
}
