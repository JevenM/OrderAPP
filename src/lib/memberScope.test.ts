import { describe, expect, it } from 'vitest'
import { ADMIN_MEMBER, scopeMemberIds } from './memberScope'

/** 最小假 builder：只记录被调用的过滤方法与参数 */
function fakeQuery() {
  const calls: string[] = []
  const q = {
    calls,
    in(column: string, values: string[]) {
      calls.push(`in:${column}=${values.join(',')}`)
      return q
    },
    is(column: string, value: null) {
      calls.push(`is:${column}=${String(value)}`)
      return q
    },
    or(filters: string) {
      calls.push(`or:${filters}`)
      return q
    },
  }
  return q
}

const A = '11111111-1111-1111-1111-111111111111'
const B = '22222222-2222-2222-2222-222222222222'

describe('scopeMemberIds', () => {
  it('只有一个真实成员时用 in', () => {
    const q = fakeQuery()
    scopeMemberIds(q, [A])
    expect(q.calls).toEqual([`in:member_id=${A}`])
  })

  it('重复成员只查一次', () => {
    const q = fakeQuery()
    scopeMemberIds(q, [A, A])
    expect(q.calls).toEqual([`in:member_id=${A}`])
  })

  it('管理员哨兵翻译成 member_id is null', () => {
    const q = fakeQuery()
    scopeMemberIds(q, [ADMIN_MEMBER])
    expect(q.calls).toEqual(['is:member_id=null'])
  })

  it('null 与空串同样视为管理员（无归属记录）', () => {
    const q1 = fakeQuery()
    scopeMemberIds(q1, [null])
    const q2 = fakeQuery()
    scopeMemberIds(q2, [''])
    expect(q1.calls).toEqual(['is:member_id=null'])
    expect(q2.calls).toEqual(['is:member_id=null'])
  })

  it('成员 + 管理员时用 or 合并，且先写 is null', () => {
    const q = fakeQuery()
    scopeMemberIds(q, [ADMIN_MEMBER, A, B])
    expect(q.calls).toEqual([`or:member_id.is.null,member_id.in.(${A},${B})`])
  })

  it('什么都不传时不加任何条件', () => {
    const q = fakeQuery()
    const same = scopeMemberIds(q, [])
    expect(q.calls).toEqual([])
    expect(same).toBe(q)
  })

  it('返回的仍是同一条链，可继续 order/limit', () => {
    const q = fakeQuery()
    expect(scopeMemberIds(q, [A])).toBe(q)
    expect(scopeMemberIds(q, [ADMIN_MEMBER])).toBe(q)
    expect(scopeMemberIds(q, [A, ADMIN_MEMBER])).toBe(q)
  })
})
