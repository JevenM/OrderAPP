import { describe, expect, it } from 'vitest'
import { ALL_QUESTIONS, choiceLabel, getManagedQuestionsCache, setManagedQuestionsCache } from './questions'
import type { Question } from './types'

const q: Question = { id: 'q1', title: '周末', a: '宅家', b: '出门', kind: '轻松版' }

describe('同步抉择 · 选项文案', () => {
  it('A/B 选项映射为题面原文，自定义回答原样返回', () => {
    expect(choiceLabel(null, q)).toBe('')
    expect(choiceLabel('A', q)).toBe('宅家')
    expect(choiceLabel('B', q)).toBe('出门')
    expect(choiceLabel('一起去看电影', q)).toBe('一起去看电影')
  })
})

describe('同步抉择 · 题库完整性', () => {
  it('题库 id 唯一、kind 合法', () => {
    const ids = new Set(ALL_QUESTIONS.map((x) => x.id))
    expect(ids.size).toBe(ALL_QUESTIONS.length)
    for (const item of ALL_QUESTIONS) {
      expect(['轻松版', '走心版', '深度版', '自定义']).toContain(item.kind)
      expect(item.title.length).toBeGreaterThan(0)
      expect(item.a.length).toBeGreaterThan(0)
      expect(item.b.length).toBeGreaterThan(0)
    }
  })
})

describe('同步抉择 · 题库缓存单例', () => {
  it('setter/getter 原地更新缓存', () => {
    const previous = getManagedQuestionsCache()
    const next: Question[] = [{ id: 'm-1', title: '题', a: '甲', b: '乙', kind: '轻松版' }]
    setManagedQuestionsCache(next)
    expect(getManagedQuestionsCache()).toBe(next)
    setManagedQuestionsCache(previous)
    expect(getManagedQuestionsCache()).toBe(previous)
  })
})
