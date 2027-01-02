import { useState } from 'react'

export interface DrawnWish {
  drawer: string
  owner: string
  text: string
}

export interface WishModuleProps {
  moduleFocus: boolean
  wishes: { id: string; text: string; owner: string }[]
  drawn: DrawnWish | null
  onAddWish: (text: string) => Promise<boolean>
  onDrawWish: () => void
}

/** 秘密心愿池：好友双方共享，抽签结果双方同步 */
export default function WishModule({ moduleFocus, wishes, drawn, onAddWish, onDrawWish }: WishModuleProps) {
  const [text, setText] = useState('')
  const submit = async () => {
    if (await onAddWish(text)) setText('')
  }

  return (
    <section id="couple-active-module" className={`card space-y-3${moduleFocus ? ' module-focus' : ''}`}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold">🎁秘密心愿抽签</h3>
          <p className="text-[11px] text-slate-400">专属心愿池，抽到对方的心愿自己来完成</p>
        </div>
        <span className="chip border-brand-200 bg-brand-50 text-brand-600">{wishes.length} 个❤</span>
      </div>
      {drawn && (
        <div className="animate-pop-in rounded-2xl border border-brand-200 bg-brand-50 p-4 text-center">
          <div className="text-xs text-brand-500">
            「{drawn.drawer}」抽中了「{drawn.owner}」的心愿
          </div>
          <div className="mt-1 break-words text-lg font-semibold text-brand-700">“{drawn.text}”</div>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-2 min-[420px]:flex-row">
        <input
          className="input min-w-0 flex-1"
          placeholder="比如：给我捏肩"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
        <button className="btn-soft shrink-0 px-4" onClick={() => void submit()}>
          放入心愿池
        </button>
      </div>
      <button className="btn-primary w-full" onClick={onDrawWish}>
        开始抽签
      </button>
    </section>
  )
}
