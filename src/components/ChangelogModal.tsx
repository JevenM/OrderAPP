import { useState } from 'react'
import { CHANGELOG, KIND_LABEL, type ChangelogKind } from '../lib/changelog'
import { useChangelog } from '../store/changelog'
import { Modal } from './Modal'

const KIND_CLASS: Record<ChangelogKind, string> = {
  new: 'border-ok-200 bg-ok-50 text-ok-700',
  improve: 'border-brand-200 bg-brand-50 text-brand-600',
  fix: 'border-warn-200 bg-warn-50 text-warn-700',
}

export default function ChangelogModal() {
  const { latest, shouldShow, manual, dismiss } = useChangelog()
  const [showAll, setShowAll] = useState(false)

  const open = !!latest && (shouldShow || manual)
  // 自动弹出时只展示本次更新，手动打开时展示全部历史；
  // 版本号 / 日期 / 标题只在每个版本卡片头部出现一次，不再在标题和信息条重复
  const list = showAll || manual ? CHANGELOG : CHANGELOG.slice(0, 1)

  return (
    <Modal open={open} onClose={dismiss} title="🎉 更新日志">
      <div className="max-h-[62vh] space-y-3 overflow-y-auto px-4 py-3">
        {list.map((entry, i) => (
          <section
            key={entry.version}
            className={`rounded-2xl border p-3 ${
              i === 0 ? 'border-brand-200 bg-brand-50/40' : 'border-slate-100 bg-slate-50/60'
            }`}
          >
            <div className="mb-1.5 flex items-center gap-2">
              <span className="rounded-md bg-brand-500/10 px-1.5 py-0.5 text-xs font-bold tabular-nums text-brand-600">
                v{entry.version}
              </span>
              {i === 0 && <span className="badge px-2">最新</span>}
              <span className="ml-auto text-2xs tabular-nums text-slate-400">{entry.date}</span>
            </div>
            {entry.title && <div className="mb-2 text-xs font-medium leading-4 text-slate-600">{entry.title}</div>}
            <ul className="space-y-1.5">
              {entry.items.map((it, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span
                    className={`mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-2xs font-medium ${
                      KIND_CLASS[it.kind]
                    }`}
                  >
                    {KIND_LABEL[it.kind]}
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] leading-5 text-slate-600">{it.text}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {!manual && CHANGELOG.length > 1 && (
          <button className="w-full text-xs text-slate-400 underline" onClick={() => setShowAll((v) => !v)}>
            {showAll ? '只看本次更新' : `查看更早的 ${CHANGELOG.length - 1} 个版本`}
          </button>
        )}
      </div>

      <div className="border-t border-brand-100 px-4 pb-safe py-3">
        <button className="btn-primary w-full" onClick={dismiss}>
          知道啦
        </button>
      </div>
    </Modal>
  )
}
