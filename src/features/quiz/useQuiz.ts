import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  fetchCoupleQuiz,
  fetchCoupleQuizHistory,
  listCoupleQuizBank,
  listCoupleQuizHistory,
  listCoupleQuizPairQuestions,
  listCoupleQuizUsedIds,
  resetCoupleQuiz,
  saveCoupleQuizChoice,
  type CoupleQuizHistoryRow,
  type CoupleQuizRow,
} from '../../lib/db/core'
import { pairCacheKey, orderedPair, readSessionJson } from '../../lib/cacheKeys'
import { DEEP_COUPLE_QUESTIONS } from '../../lib/coupleQuestions'
import { ALL_QUESTIONS, getManagedQuestionsCache, setManagedQuestionsCache } from './questions'
import type { ChoiceMode, Question, QuestionKind, QuizView } from './types'

export type ToastLike = Pick<import('../../components/Toast').ToastValue, 'show'>

export interface UseQuizDeps {
  /** 登录者 id（sessionStorage 缓存键用） */
  myId: string | null
  /** 情侣成员身份 id（pair 校验与服务端写入用） */
  memberId: string | null
  friendId: string | null
  /** 当前打开的模块（决定是否拉取题目数据） */
  activeModule: string | null
  toast: ToastLike
}

/**
 * 同步抉择领域切片：会话状态、题库、抽题、作答与揭晓时序全部内聚在此。
 * realtime 行、轮询、切模块与铃铛兜底由 CouplePage 调用返回的 applyQuizRow / reloadQuiz 接线。
 */
export function useQuiz({ myId, memberId, friendId, activeModule, toast }: UseQuizDeps) {
  const [questionKind, setQuestionKind] = useState<QuestionKind>('轻松版')
  const [managedQuestions, setManagedQuestions] = useState<Question[] | null>(getManagedQuestionsCache())
  /* 深度版题目是否来自服务端题库表（0027 迁移入库），影响 pair 题目配置的过滤口径 */
  const [deepFromBank, setDeepFromBank] = useState(false)
  const [pairQuestionIds, setPairQuestionIds] = useState<string[] | null>(null)
  const [pairQuestionsLoaded, setPairQuestionsLoaded] = useState(false)
  const [usedQuestionIds, setUsedQuestionIds] = useState<Set<string>>(new Set())
  const [quiz, setQuiz] = useState<QuizView>({ question: null, myChoice: null, peerChoice: null, revealed: false })
  const [choiceMode, setChoiceMode] = useState<ChoiceMode>('preset')
  const [customAnswer, setCustomAnswer] = useState('')
  const [customTitle, setCustomTitle] = useState('')
  const [customA, setCustomA] = useState('')
  const [customB, setCustomB] = useState('')
  const [customQuestions, setCustomQuestions] = useState<Question[]>(() =>
    myId && friendId ? readSessionJson<Question[]>(pairCacheKey('questions', myId, friendId), []) : []
  )
  const revealedRef = useRef(false)
  const quizLoadedRef = useRef(false)
  const [quizReveal, setQuizReveal] = useState(false)
  const [noticeQuiz, setNoticeQuiz] = useState<CoupleQuizHistoryRow | null>(null)
  const [noticeQuizLoading, setNoticeQuizLoading] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const noticeQuizId = searchParams.get('quiz')

  const quizTotalQuestions = useMemo(
    () => [...(managedQuestions ?? ALL_QUESTIONS), ...customQuestions],
    [managedQuestions, customQuestions]
  )
  /* 自定义题在「被出到」之前不公开：新加的题不计入「已出过」的数量，
     等这道题真的被出到、双方都看到题面了才算数（抽题本身不受影响）。 */
  const customRevealedCount = useMemo(
    () => customQuestions.filter((question) => usedQuestionIds.has(question.id)).length,
    [customQuestions, usedQuestionIds]
  )
  const activeUnrevealedQuizId = quiz.question && !quiz.revealed ? quiz.question.id : null
  const quizDoneCount = useMemo(
    () => quizTotalQuestions.filter((question) => usedQuestionIds.has(question.id) && question.id !== activeUnrevealedQuizId).length,
    [quizTotalQuestions, usedQuestionIds, activeUnrevealedQuizId]
  )

  /** 应用远端同步抉择会话：双方永远基于同一行数据作答 */
  const applyQuizRow = useCallback(
    (row: CoupleQuizRow | null) => {
      if (!row) return
      if (memberId && friendId) {
        const [a, b] = orderedPair(memberId, friendId)
        if (row.member_a !== a || row.member_b !== b) return
      }
      const q = (row.question ?? null) as Question | null
      if (!q) return
      if (q.kind === '自定义') {
        // 对方出的自定义题也进本地题库，之后谁都能换到这道题
        setCustomQuestions((prev) => (prev.some((x) => x.id === q.id) ? prev : [...prev, q]))
      }
      if (managedQuestions && q.kind !== '自定义' && !managedQuestions.some((question) => question.id === q.id)) {
        setManagedQuestions((previous) => {
          const next = [...(previous ?? []), q]
          setManagedQuestionsCache(next)
          return next
        })
      }
      setQuestionKind(q.kind)
      const mine = row.member_a === memberId ? row.choice_a : row.choice_b
      const theirs = row.member_a === memberId ? row.choice_b : row.choice_a
      const nowRevealed = row.status === 'revealed'
      setQuiz({ question: q, myChoice: mine, peerChoice: theirs, revealed: nowRevealed })
      setChoiceMode(mine && mine !== q.a && mine !== q.b ? 'custom' : 'preset')
      setCustomAnswer(mine && mine !== q.a && mine !== q.b ? mine : '')
      if (!quizLoadedRef.current) {
        quizLoadedRef.current = true
      } else if (nowRevealed && !revealedRef.current) {
        setQuizReveal(true)
        toast.show('双方都选好啦，默契揭晓 🎉')
      }
      revealedRef.current = nowRevealed
    },
    [memberId, friendId, toast]
  )

  const reloadQuiz = useCallback(async () => {
    if (!memberId || !friendId) return
    try {
      applyQuizRow(await fetchCoupleQuiz(memberId, friendId))
    } catch (error) {
      console.warn('加载同步抉择失败', error)
    }
  }, [memberId, friendId, applyQuizRow])

  // 与原实现一致：普通函数，每次渲染重建（原代码未用 useCallback，避免引入额外依赖项告警）
  const pickQuestion = async (kind: QuestionKind = questionKind) => {
    // 一方已作答、另一方还没答完时，题目被锁定，不允许换题/切换分类
    if (quiz.question && !quiz.revealed) return
    // 先切分类：点「自定义」要能立刻看到出题表单（哪怕还没有自定义题）
    setQuestionKind(kind)
    if (kind === '自定义' && !customQuestions.length) {
      toast.show('还没有自定义题目，先在下方添加一道吧～')
      return
    }
    if (kind !== '自定义' && (!managedQuestions || !pairQuestionsLoaded)) {
      return toast.show('题库或情侣题目配置仍在加载，请稍后重试', 'err')
    }
    const pool = kind === '自定义'
      ? customQuestions
      : (managedQuestions ?? []).filter((question) =>
          question.kind === kind &&
          (pairQuestionIds === null ||
            pairQuestionIds.includes(question.id) ||
            // 深度版还是客户端合并来的（未入库）时，不受旧的 pair 题目配置限制
            (question.kind === '深度版' && !deepFromBank))
        )
    let usedIds = usedQuestionIds
    if (memberId && friendId) {
      try {
        const history = await listCoupleQuizHistory(memberId, friendId, 5000)
        usedIds = new Set(history.map((row) => row.question_id))
        const activeQuiz = await fetchCoupleQuiz(memberId, friendId)
        if (activeQuiz?.question?.id) usedIds.add(activeQuiz.question.id)
        if (quiz.question) usedIds.add(quiz.question.id)
        setUsedQuestionIds(usedIds)
      } catch {
        toast.show('无法读取已做题目记录，请稍后重试', 'err')
        return
      }
    }
    const normalizedUsedTitles = new Set(
      [...ALL_QUESTIONS, ...customQuestions]
        .filter((question) => usedIds.has(question.id))
        .map((question) => question.title.trim().toLocaleLowerCase())
    )
    const unused = pool.filter((question) =>
      !usedIds.has(question.id) && !normalizedUsedTitles.has(question.title.trim().toLocaleLowerCase())
    )
    if (!unused.length) {
      return toast.show(pool.length ? '这个分类的题目都做过啦' : kind === '自定义' ? '还没有自定义题目，先添加一道吧～' : '该分类暂无题目', 'err')
    }
    const nextQ = unused[Math.floor(Math.random() * unused.length)]
    revealedRef.current = false
    setQuestionKind(kind)
    setQuiz({ question: nextQ, myChoice: null, peerChoice: null, revealed: false })
    setUsedQuestionIds((previous) => new Set(previous).add(nextQ.id))
    setChoiceMode('preset')
    setCustomAnswer('')
    if (memberId && friendId) {
      // 保存题目历史成功后再显示，防止写入失败导致重复出题。
      try {
        await resetCoupleQuiz(memberId, friendId, nextQ)
      } catch (error) {
        setQuiz({ question: null, myChoice: null, peerChoice: null, revealed: false })
        setUsedQuestionIds((previous) => {
          const next = new Set(previous)
          next.delete(nextQ.id)
          return next
        })
        toast.show((error as Error).message, 'err')
      }
    }
  }

  const addCustomQuestion = () => {
    const title = customTitle.trim()
    const a = customA.trim()
    const b = customB.trim()
    if (!title || !a || !b) return toast.show('题目和两个选项都要填写哦', 'err')
    const item: Question = { id: `custom-${Date.now()}`, title, a, b, kind: '自定义' }
    setCustomQuestions((prev) => [...prev, item])
    setCustomTitle('')
    setCustomA('')
    setCustomB('')
    toast.show('自定义题目已加入专属题库')
  }

  const submitChoice = (val: string) => {
    const choice = val.trim()
    if (!quiz.question || quiz.revealed || quiz.myChoice || !choice) return
    const previousChoice = quiz.myChoice
    setCustomAnswer(choiceMode === 'custom' ? choice : '')
    setQuiz((prev) => ({ ...prev, myChoice: choice }))
    if (memberId && friendId) {
      void saveCoupleQuizChoice(memberId, friendId, memberId, choice)
        .then(() => fetchCoupleQuiz(memberId, friendId))
        .then((row) => applyQuizRow(row))
        .catch((error: Error) => {
          setQuiz((prev) => ({ ...prev, myChoice: previousChoice }))
          if (!previousChoice) setCustomAnswer('')
          toast.show(error.message, 'err')
        })
    }
  }

  const closeNoticeQuiz = () => {
    setNoticeQuiz(null)
    setSearchParams((params) => {
      params.delete('quiz')
      return params
    }, { replace: true })
  }

  useEffect(() => {
    let active = true
    // 深度版（是/否题）不参与首次播种：线上题库表可能还没跑 0027 迁移（kind 约束未放开），
    // 播种失败会拖垮整个题库初始化；深度版改由 0027 迁移入库，或在下方从客户端合并
    void listCoupleQuizBank(ALL_QUESTIONS.filter((question) => question.kind !== '深度版'))
      .then((rows) => {
        if (!active) return
        const enabledQuestions = rows.filter((row) => row.enabled).map((row) => ({
          id: row.id,
          title: row.title,
          a: row.a,
          b: row.b,
          kind: row.kind,
        }))
        // 题库表里还没有深度版（未跑迁移）时，从客户端直接并入，保证「深度版」可玩
        const bankHasDeep = rows.some((row) => row.kind === '深度版')
        const merged = bankHasDeep ? enabledQuestions : [...enabledQuestions, ...DEEP_COUPLE_QUESTIONS]
        setDeepFromBank(bankHasDeep)
        setManagedQuestionsCache(merged)
        setManagedQuestions(merged)
      })
      .catch(() => {
        if (active) setManagedQuestions(null)
      })
    return () => { active = false }
  }, [])

  // 同步抉择的数据（本题单 + 已做清单）只在进入该模块、或从铃铛深链回看某题时才拉
  const quizDataNeeded = activeModule === 'quiz' || !!noticeQuizId
  useEffect(() => {
    if (!memberId || !friendId) {
      setUsedQuestionIds(new Set())
      setPairQuestionIds(null)
      setPairQuestionsLoaded(true)
      return
    }
    if (!quizDataNeeded) return
    let active = true
    void listCoupleQuizPairQuestions(memberId, friendId)
      .then((rows) => {
        if (!active) return
        setPairQuestionIds(rows.length ? rows[0].question_ids : null)
        setPairQuestionsLoaded(true)
      })
      .catch(() => {
        if (!active) return
        setPairQuestionIds(null)
        setPairQuestionsLoaded(true)
      })
    return () => { active = false }
  }, [memberId, friendId, quizDataNeeded])

  // 已做题目清单：只取 question_id 一列（以前把整条答题记录含题面与双方答案全下载）
  useEffect(() => {
    if (!memberId || !friendId) {
      setUsedQuestionIds(new Set())
      return
    }
    if (!quizDataNeeded) return
    let active = true
    void listCoupleQuizUsedIds(memberId, friendId)
      .then((ids) => {
        if (active) setUsedQuestionIds(new Set(ids))
      })
      .catch((error) => console.warn('加载已做题目失败', error))
    return () => { active = false }
  }, [memberId, friendId, quizDataNeeded])

  // 双方都答完（揭晓）的那一刻，把这道题计入「已做」，让进度数字在两边实时 +1
  useEffect(() => {
    if (quiz.revealed && quiz.question) {
      const id = quiz.question.id
      setUsedQuestionIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
    }
  }, [quiz.revealed, quiz.question])

  useEffect(() => {
    if (!noticeQuizId || !memberId || !friendId) {
      setNoticeQuiz(null)
      return
    }
    let active = true
    setNoticeQuizLoading(true)
    void fetchCoupleQuizHistory(noticeQuizId)
      .then((row) => {
        if (!active) return
        const [memberA, memberB] = orderedPair(memberId, friendId)
        if (!row || row.member_a !== memberA || row.member_b !== memberB) {
          toast.show('找不到这道题的揭晓记录', 'err')
          setNoticeQuiz(null)
          return
        }
        setNoticeQuiz(row)
      })
      .catch((error) => {
        if (active) toast.show((error as Error).message, 'err')
      })
      .finally(() => {
        if (active) setNoticeQuizLoading(false)
      })
    return () => {
      active = false
    }
  }, [noticeQuizId, memberId, friendId, toast])

  // 自定义题库本地持久化（按互动对象隔离）
  useEffect(() => {
    if (!myId || !friendId) return
    try {
      sessionStorage.setItem(pairCacheKey('questions', myId, friendId), JSON.stringify(customQuestions))
    } catch {
      // 存储失败不影响使用
    }
  }, [customQuestions, myId, friendId])

  return {
    // 会话与表单状态
    memberId,
    quiz, questionKind, choiceMode, customAnswer, customQuestions,
    customTitle, customA, customB,
    // 进度
    quizTotalQuestions, quizDoneCount, customRevealedCount,
    // 揭晓动画与通知弹窗
    quizReveal, noticeQuiz, noticeQuizLoading, noticeQuizId,
    setQuizReveal,
    // 动作
    setQuestionKind, setChoiceMode, setCustomAnswer,
    setCustomTitle, setCustomA, setCustomB,
    pickQuestion, addCustomQuestion, submitChoice, closeNoticeQuiz,
    // 供 CouplePage 接线 realtime / 轮询 / 切模块 / 铃铛兜底
    applyQuizRow, reloadQuiz,
  }
}
