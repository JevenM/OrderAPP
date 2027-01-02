import { ALL_QUESTIONS, choiceLabel } from './questions'
import type { QuestionKind } from './types'
import type { useQuiz } from './useQuiz'

export type QuizViewModel = ReturnType<typeof useQuiz>

/** 同步抉择主界面：进度条、分类切换、作答与揭晓对比（题库提示条一并输出） */
export default function QuizModule({
  vm,
  friendName,
  moduleFocus,
}: {
  vm: QuizViewModel
  friendName: string
  moduleFocus: boolean
}) {
  const { quiz, questionKind, choiceMode, customAnswer, customTitle, customA, customB } = vm

  return (
    <>
      <section id="couple-active-module" className={`card space-y-3${moduleFocus ? ' module-focus' : ''}`}>
        <div>
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">💞同步抉择</h3>
              <p className="text-[11px] text-slate-400">题目与选择双方实时同步，一起在线玩更配哦</p>
            </div>
            <span className="chip shrink-0 border-brand-200 bg-brand-50 text-brand-600">
              已做 {vm.quizDoneCount}/{vm.quizTotalQuestions.length}
            </span>
          </div>
          {/* 做题进度条：双方每答完一题实时前进 */}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand-400 to-rose-400 transition-all duration-500"
              style={{ width: `${vm.quizTotalQuestions.length ? Math.min(100, (vm.quizDoneCount / vm.quizTotalQuestions.length) * 100) : 0}%` }}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-4">
          {(['轻松版', '走心版', '深度版', '自定义'] as QuestionKind[]).map((kind) => (
            <button
              key={kind}
              className={`min-w-0 rounded-xl border px-2 py-2 text-xs ${
                questionKind === kind ? 'border-brand-400 bg-brand-50 text-brand-600' : 'border-slate-200'
              } ${quiz.question && !quiz.revealed ? 'cursor-not-allowed opacity-40' : ''}`}
              disabled={Boolean(quiz.question) && !quiz.revealed}
              onClick={() => vm.pickQuestion(kind)}
            >
              {kind}
            </button>
          ))}
        </div>
        {quiz.question ? (
          <>
            <div className="rounded-2xl bg-orange-50 p-3">
              <span className="chip border-orange-200 bg-white text-orange-600">{quiz.question.kind}</span>
              <h4 className="mt-2 break-words font-semibold">{quiz.question.title}</h4>
            </div>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
              {(['A', 'B'] as const).map((opt) => {
                const answer = opt === 'A' ? quiz.question!.a : quiz.question!.b
                return (
                  <button
                    key={opt}
                    className={`min-w-0 break-words rounded-2xl border p-3 text-left text-sm ${
                      quiz.myChoice === opt || quiz.myChoice === answer
                        ? 'border-brand-400 bg-brand-50 text-brand-600'
                        : 'border-slate-200'
                    }`}
                    onClick={() => {
                      vm.setChoiceMode('preset')
                      vm.submitChoice(answer)
                    }}
                    disabled={quiz.revealed || Boolean(quiz.myChoice)}
                  >
                    <span className="mr-1 font-semibold">{opt}</span>
                    <span>{answer}</span>
                  </button>
                )
              })}
              <button
                className={`min-w-0 rounded-2xl border p-3 text-left text-sm ${
                  choiceMode === 'custom' ? 'border-brand-400 bg-brand-50 text-brand-600' : 'border-slate-200'
                }`}
                onClick={() => vm.setChoiceMode('custom')}
                disabled={quiz.revealed || Boolean(quiz.myChoice)}
              >
                <span className="mr-1 font-semibold">C</span>
                <span>自定义回答</span>
              </button>
            </div>
            {choiceMode === 'custom' && !quiz.revealed && (
              <div className="flex min-w-0 flex-col gap-2 min-[420px]:flex-row">
                <input
                  className="input min-w-0 flex-1"
                  placeholder="填写你自己的答案"
                  maxLength={120}
                  value={customAnswer}
                  disabled={Boolean(quiz.myChoice)}
                  onChange={(e) => vm.setCustomAnswer(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && vm.submitChoice(customAnswer)}
                />
                <button
                  className="btn-primary shrink-0 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => vm.submitChoice(customAnswer)}
                  disabled={Boolean(quiz.myChoice) || !customAnswer.trim()}
                >
                  提交回答
                </button>
              </div>
            )}

            {quiz.revealed && quiz.myChoice && quiz.peerChoice ? (
              <div
                key={`reveal-${quiz.question.id}`}
                className={`animate-pop-in space-y-1 rounded-2xl border p-4 text-center shadow-sm ${
                  quiz.myChoice === quiz.peerChoice
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                <div className="animate-heart text-2xl">{quiz.myChoice === quiz.peerChoice ? '💖' : '✨'}</div>
                <div className={`break-words text-sm font-semibold ${quiz.myChoice === quiz.peerChoice ? 'text-rose-700' : 'text-emerald-700'}`}>
                  我选了「{choiceLabel(quiz.myChoice, quiz.question)}」
                </div>
                <div className={`break-words text-sm ${quiz.myChoice === quiz.peerChoice ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {friendName} 选了「{choiceLabel(quiz.peerChoice, quiz.question)}」
                </div>
                <div className={`text-xs ${quiz.myChoice === quiz.peerChoice ? 'text-rose-500' : 'text-emerald-500'}`}>
                  {quiz.myChoice === quiz.peerChoice ? '默契满分 💖' : '各有想法也是浪漫 ✨'}
                </div>
              </div>
            ) : quiz.myChoice ? (
              <p className="text-center text-xs text-brand-600">
                你已选定，等 {friendName} 提交后同时揭晓 ⏳
              </p>
            ) : null}

            <button
              className="btn-ghost w-full disabled:cursor-not-allowed disabled:opacity-40"
              disabled={Boolean(quiz.question) && !quiz.revealed}
              onClick={() => vm.pickQuestion()}
            >
              {quiz.question && !quiz.revealed ? '等待对方作答，暂不能换题' : '换一道题'}
            </button>
          </>
        ) : (
          <button className="btn-primary w-full" onClick={() => vm.pickQuestion()}>
            开始{questionKind}
          </button>
        )}
        {questionKind === '自定义' && (
          <div className="space-y-2 rounded-2xl bg-slate-50 p-3">
            <input
              className="input"
              placeholder="题目，比如：下次一起去哪里？"
              value={customTitle}
              onChange={(e) => vm.setCustomTitle(e.target.value)}
            />
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              <input
                className="input min-w-0"
                placeholder="选项 A"
                maxLength={120}
                value={customA}
                onChange={(e) => vm.setCustomA(e.target.value)}
              />
              <input
                className="input min-w-0"
                placeholder="选项 B"
                maxLength={120}
                value={customB}
                onChange={(e) => vm.setCustomB(e.target.value)}
              />
            </div>
            <button className="btn-soft w-full" onClick={vm.addCustomQuestion}>
              加入自定义题库
            </button>
            <p className="text-center text-[11px] text-slate-400">
              已出过 {vm.customRevealedCount} 道自定义题
              {vm.customRevealedCount < vm.customQuestions.length ? ` · 待揭晓 ${vm.customQuestions.length - vm.customRevealedCount} 道` : ''}
            </p>
          </div>
        )}
      </section>
      <p className="px-1 text-center text-[11px] leading-relaxed text-slate-400">
        同步抉择题库共 {ALL_QUESTIONS.length} 道，每道题只会向你们出一次。
      </p>
    </>
  )
}
