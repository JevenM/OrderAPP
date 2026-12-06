import { describe, expect, it } from 'vitest'
import {
  PUZZLE_COLS,
  PUZZLE_PIECES,
  canPlacePiece,
  isPuzzleComplete,
  pieceBackground,
  pieceGrid,
  placePiece,
  remainingPieces,
  seededOrder,
} from './puzzle'

describe('拼图接力', () => {
  it('编号换算行列（3 列 4 行）', () => {
    expect(pieceGrid(0)).toEqual({ row: 0, col: 0 })
    expect(pieceGrid(2)).toEqual({ row: 0, col: 2 })
    expect(pieceGrid(PUZZLE_COLS)).toEqual({ row: 1, col: 0 })
    expect(pieceGrid(11)).toEqual({ row: 3, col: 2 })
  })

  it('剩余碎片与完成判定', () => {
    expect(remainingPieces([])).toHaveLength(PUZZLE_PIECES)
    expect(remainingPieces([0, 1])).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(isPuzzleComplete(Array.from({ length: PUZZLE_PIECES }, (_, i) => i))).toBe(true)
    expect(isPuzzleComplete([0, 1])).toBe(false)
  })

  it('同一块不能放两次，非法编号直接忽略', () => {
    expect(canPlacePiece([0], 0)).toBe(false)
    expect(canPlacePiece([], 99)).toBe(false)
    expect(placePiece([0], 0)).toEqual([0])
    expect(placePiece([], 5)).toEqual([5])
    expect(placePiece([3], 1)).toEqual([1, 3])
  })

  it('洗牌是确定性的：同种子同顺序，且是原集合的排列', () => {
    const items = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    expect(seededOrder(items, 'photo-a')).toEqual(seededOrder(items, 'photo-a'))
    expect(seededOrder(items, 'photo-a').slice().sort((a, b) => a - b)).toEqual(items)
  })

  it('切图定位：四角分别是 0% / 100%', () => {
    expect(pieceBackground(0)).toEqual({ x: 0, y: 0 })
    expect(pieceBackground(2)).toEqual({ x: 100, y: 0 })
    expect(pieceBackground(11)).toEqual({ x: 100, y: 100 })
  })
})
