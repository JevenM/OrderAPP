import { makeConfettiBits } from '../../lib/confetti'
import type { QuizViewModel } from './QuizModule'

/** 双方作答完成后的全屏揭晓庆祝（quizReveal） */
export default function QuizRevealOverlay({ vm }: { vm: QuizViewModel }) {
  const matched = vm.quiz.myChoice === vm.quiz.peerChoice
  // 参数固定在一次挂载内，避免每次渲染跳动
  const bits = makeConfettiBits()
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-hidden p-6">
      <div className={`absolute inset-0 ${matched ? 'bg-gradient-to-br from-rose-400 via-pink-500 to-fuchsia-500' : 'bg-gradient-to-br from-emerald-400 via-teal-500 to-cyan-500'} opacity-95`} />
      {bits.map((b, i) => (
        <span key={`quiz-${i}`} className="animate-confetti pointer-events-none absolute -top-6" style={{ left: b.left, animationDelay: b.delay, animationDuration: b.duration, fontSize: b.size }}>
          {b.emoji}
        </span>
      ))}
      <div className="animate-pop-in relative w-full max-w-sm rounded-3xl bg-white/95 p-7 text-center shadow-2xl">
        <div className="animate-heart text-5xl">{matched ? '💖' : '🌿'}</div>
        <div className={`mt-2 text-xs font-medium tracking-widest ${matched ? 'text-rose-500' : 'text-emerald-500'}`}>
          {matched ? '默契满分，答案一致' : '答案不同，也各有想法'}
        </div>
        <p className="mt-4 text-lg font-semibold text-slate-700">同步抉择结果已揭晓</p>
        <button className="btn-primary mt-5 w-full" onClick={() => vm.setQuizReveal(false)}>查看结果</button>
      </div>
    </div>
  )
}
