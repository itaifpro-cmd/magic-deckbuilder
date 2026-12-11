import { describe, expect, it } from 'vitest'
import { splitBasics } from './franchiseDeck'

describe('splitBasics', () => {
  it('splits lands by mana symbols and keeps the total', () => {
    const r = splitBasics(20, { W: 30, U: 10 })
    expect(r.W + r.U).toBe(20)
    expect(r.W).toBeGreaterThan(r.U)
  })
  it('gives every colour at least one land', () => {
    const r = splitBasics(10, { W: 50, U: 0, B: 1 })
    expect(r.U).toBeGreaterThanOrEqual(1)
    expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(10)
  })
  it('splits evenly without symbols', () => {
    expect(splitBasics(4, { R: 0, G: 0 })).toEqual({ R: 2, G: 2 })
  })
})
