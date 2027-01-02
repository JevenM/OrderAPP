import { useState } from 'react'
import Pager from '../../components/Pager'
import type { ChatItem } from '../../lib/types'

const HISTORY_PAGE_SIZE = 10

export interface ChatModuleProps {
  moduleFocus: boolean
  messages: ChatItem[]
  myId: string
  friendName: string
  historyPage: number
  onHistoryPageChange: (page: number) => void
  onSendMessage: (text: string) => Promise<boolean>
  onClearMessages: () => void
}

/** 甜蜜留言板：入库持久化，双方实时可见 */
export default function ChatModule({
  moduleFocus,
  messages,
  myId,
  friendName,
  historyPage,
  onHistoryPageChange,
  onSendMessage,
  onClearMessages,
}: ChatModuleProps) {
  const [text, setText] = useState('')
  const submit = async () => {
    if (await onSendMessage(text)) setText('')
  }

  return (
    <section id="couple-active-module" className={`card space-y-3${moduleFocus ? ' module-focus' : ''}`}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-semibold">💬甜蜜聊天留言板</h3>
          <p className="text-[11px] text-slate-400">仅你们双方可见，留言实时同步</p>
        </div>
        <button className="text-xs text-brand-600" onClick={onClearMessages}>
          清空
        </button>
      </div>
      <div className="space-y-2 rounded-xl bg-slate-50 p-3">
        {messages.length === 0 && (
          <div className="py-5 text-center text-xs text-slate-400">发一句“今天也要开心”吧</div>
        )}
        {messages.slice(historyPage * HISTORY_PAGE_SIZE, (historyPage + 1) * HISTORY_PAGE_SIZE).map((m) => {
          const isMine = m.sender_id === myId
          const name = isMine ? '我' : friendName
          return (
            <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
              <span className="px-1 text-[10px] text-slate-400">
                {name} · {new Date(m.created_at).toLocaleString('zh-CN', {
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: false,
                })}
              </span>
              <span
                className={`max-w-[80%] break-words rounded-2xl px-3 py-2 text-sm ${
                  isMine ? 'bg-brand-500 text-white' : 'bg-white text-slate-600 shadow-sm'
                }`}
              >
                {m.content}
              </span>
            </div>
          )
        })}
      </div>
      <Pager page={historyPage} total={messages.length} pageSize={HISTORY_PAGE_SIZE} onChange={onHistoryPageChange} prevLabel="← 更新" nextLabel="更早 →" />
      <div className="flex min-w-0 flex-col gap-2 min-[420px]:flex-row">
        <input
          className="input min-w-0 flex-1"
          placeholder="如：想你啦 🥰"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
        <button className="btn-primary shrink-0 px-4" onClick={() => void submit()}>
          发送
        </button>
      </div>
    </section>
  )
}
