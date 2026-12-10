import { describe, expect, it } from 'vitest'
import { computeLayout, cropMarks, paginate, printItems, slotRect, type PrintEntry } from './printLayout'

describe('print layout', () => {
  it('fits 3×3 standard cards on A4 without bleed', () => {
    const l = computeLayout({ paper: 'a4', cardSize: 'standard', gap: 0, bleed: 0 })
    expect([l.cols, l.rows]).toEqual([3, 3])
    expect(l.originX).toBeCloseTo(10.5)
    expect(l.originY).toBeCloseTo(16.5)
    expect(slotRect(l, 4)).toMatchObject({ x: 10.5 + 63, y: 16.5 + 88 })
  })
  it('keeps bleeds from overlapping (spacing ≥ 2 × bleed)', () => {
    const l = computeLayout({ paper: 'a4', cardSize: 'standard', gap: 0, bleed: 3 })
    expect(l.spacing).toBe(6)
    expect([l.cols, l.rows]).toEqual([3, 3])
    const letter = computeLayout({ paper: 'letter', cardSize: 'standard', gap: 0, bleed: 3 })
    expect([letter.cols, letter.rows]).toEqual([3, 2])
  })
  it('creates crop marks only in the margins', () => {
    const l = computeLayout({ paper: 'a4', cardSize: 'standard', gap: 0, bleed: 0 })
    const marks = cropMarks(l, 9)
    // 4 vertical cut lines × top/bottom + 4 horizontal × left/right
    expect(marks.length).toBe(16)
    for (const m of marks) {
      const inGrid = (x: number, y: number) => x > l.originX && x < l.originX + 189 && y > l.originY && y < l.originY + 264
      expect(inGrid(m.x1, m.y1) || inGrid(m.x2, m.y2)).toBe(false)
    }
  })
  it('expands quantities and DFC backs', () => {
    const entries: PrintEntry[] = [
      { key: 'main:a', board: 'main', deckQty: 2, card: { id: 'a', name: 'Forest', qty: 2, typeLine: 'Basic Land — Forest', cmc: 0, colorIdentity: [], set: 'blb', rarity: 'common' } },
      { key: 'main:b', board: 'main', deckQty: 1, card: { id: 'b', name: 'Delver of Secrets // Insectile Aberration', qty: 1, typeLine: 'Creature', cmc: 1, colorIdentity: ['U'], set: 'isd', rarity: 'common', backImage: 'x' } },
    ]
    expect(printItems(entries, {}, true).map((i) => i.key)).toEqual(['main:a#0', 'main:a#1', 'main:b#0', 'main:b#0b'])
    expect(printItems(entries, { 'main:a': 0 }, false).length).toBe(1)
    expect(paginate([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})
