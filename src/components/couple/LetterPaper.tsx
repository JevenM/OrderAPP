/**
 * 时光胶囊 · 拟真信纸
 * 点击展开时信纸从三折叠态沿 3D 透视缓缓展开，两道折痕阴影随之淡出，
 * 文字随展开轻微浮现；信纸用米色纸纹 + 横格线 + 左侧红线排版。
 * 每次挂载重新播放动画（收起再展开即重新折一封再展开）。
 */
export default function LetterPaper({
  title,
  content,
  authorName,
  friendName,
  openAtCn,
}: {
  title: string
  content: string
  authorName: string
  friendName: string
  openAtCn: string
}) {
  return (
    <div className="letter-perspective mt-3" role="article" aria-label={`信纸：${title}`}>
      <div
        className="letter-unfold-paper relative overflow-hidden rounded-sm border border-[#eadfce] shadow-[0_10px_28px_-12px_rgba(120,53,15,0.28)]"
        style={{ backgroundColor: '#fdfbf5' }}
      >
        {/* 信纸顶端与底端的邮戳风眉脚 */}
        <div className="flex items-center justify-between border-b border-rose-100/70 bg-[#fbf3ea]/90 px-4 py-2 text-[10px] tracking-[0.2em] text-rose-400">
          <span>TIME CAPSULE</span>
          <span>✉ 约定开封 · {openAtCn}</span>
        </div>

        <div
          className="letter-ink relative px-5 pb-6 pt-4"
          style={{
            backgroundImage: [
              'linear-gradient(to right, transparent 30px, rgba(244,63,94,0.16) 30px, rgba(244,63,94,0.16) 31px, transparent 31px)',
              'repeating-linear-gradient(to bottom, transparent 0px, transparent 31px, rgba(120,113,108,0.09) 31px, rgba(120,113,108,0.09) 32px)',
            ].join(', '),
          }}
        >
          <h5 className="letter-serif break-words text-base font-bold text-stone-800">{title}</h5>
          <p className="letter-serif mt-3 text-[13px] text-stone-600">致 {friendName || '亲爱的你'}：</p>
          <p className="letter-serif mt-2 whitespace-pre-wrap break-words text-[14px] leading-[32px] text-stone-700">
            {content}
          </p>
          <div className="letter-serif mt-5 pr-1 text-right text-xs text-stone-500">
            <p>—— {authorName || '我'} 亲笔</p>
            <p className="mt-0.5 text-[11px] text-stone-400">于 {openAtCn} 启封</p>
          </div>
        </div>

        {/* 两道折痕：信纸展开后缓慢消退，模拟纸张压痕 */}
        <div aria-hidden className="letter-crease pointer-events-none absolute inset-x-0 top-1/3 h-px bg-gradient-to-r from-transparent via-stone-400/30 to-transparent" />
        <div aria-hidden className="letter-crease pointer-events-none absolute inset-x-0 top-[66.67%] h-px bg-gradient-to-r from-transparent via-stone-400/25 to-transparent" />
      </div>
    </div>
  )
}
