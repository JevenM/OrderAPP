import { choiceLabel } from './questions'
import type { QuestionKind } from './types'
import type { QuizViewModel } from './QuizModule'

/** 铃铛深链回看的揭晓结果弹窗（?quiz=<historyId>），加载中与空态内部自理 */
export default function NoticeQuizModal({ vm, friendName }: { vm: QuizViewModel; friendName: string }) {
  if (!vm.noticeQuizId || !(vm.noticeQuizLoading || vm.noticeQuiz)) return null
  const noticeQuiz = vm.noticeQuiz
  const memberId = vm.memberId
  const questionOf = (choice: string | null) =>
    choiceLabel(choice, {
      id: noticeQuiz!.question_id,
      title: noticeQuiz!.question_title,
      kind: noticeQuiz!.question_kind as QuestionKind,
      a: noticeQuiz!.option_a,
      b: noticeQuiz!.option_b,
    })

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4" onClick={vm.closeNoticeQuiz}>
      <section
        className="animate-pop-in max-h-[85vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {vm.noticeQuizLoading ? (
          <p className="py-8 text-center text-sm text-slate-400">正在加载揭晓结果…</p>
        ) : noticeQuiz ? (
          <>
            <div className="text-center text-3xl">{noticeQuiz.matched ? '💖' : '🌿'}</div>
            <p className={`mt-1 text-center text-xs font-medium ${noticeQuiz.matched ? 'text-rose-500' : 'text-emerald-600'}`}>
              {noticeQuiz.matched ? '默契满分，答案一致' : '答案不同，也各有想法'}
            </p>
            <h2 className="mt-3 break-words text-center text-base font-semibold text-slate-800">{noticeQuiz.question_title}</h2>
            <div className="mt-4 space-y-2">
              <div className={`break-words rounded-xl p-3 text-sm ${noticeQuiz.matched ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                我选了「{questionOf(noticeQuiz.member_a === memberId ? noticeQuiz.choice_a : noticeQuiz.choice_b)}」
              </div>
              <div className={`break-words rounded-xl p-3 text-sm ${noticeQuiz.matched ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
                {friendName} 选了「{questionOf(noticeQuiz.member_a === memberId ? noticeQuiz.choice_b : noticeQuiz.choice_a)}」
              </div>
            </div>
            <button className="btn-primary mt-5 w-full" onClick={vm.closeNoticeQuiz}>关闭</button>
          </>
        ) : null}
      </section>
    </div>
  )
}
