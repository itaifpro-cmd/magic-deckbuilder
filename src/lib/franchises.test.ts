import { describe, expect, it } from 'vitest'
import { FRANCHISES, franchiseForSet, franchiseQuery, getFranchise, isSecretLairOnly } from './franchises'

describe('franchises', () => {
  it('maps Secret Lair collector numbers to crossover franchises', () => {
    expect(franchiseForSet('sld', undefined, '1597')?.id).toBe('hatsune-miku')
    expect(franchiseForSet('SLD', undefined, '1594★')?.id).toBe('hatsune-miku')
    expect(franchiseForSet('sld', undefined, '446')?.id).toBe('fortnite')
    expect(franchiseForSet('sld', undefined, '2168')?.id).toBe('the-office')
    expect(franchiseForSet('sld', undefined, '1730')?.id).toBe('marvel')
    expect(franchiseForSet('sld', undefined, '1')).toBeUndefined()
    expect(franchiseForSet('sld')).toBeUndefined()
  })

  it('still maps normal and child sets', () => {
    expect(franchiseForSet('fin')?.id).toBe('final-fantasy')
    expect(franchiseForSet('tfin', 'fin')?.id).toBe('final-fantasy')
  })

  it('has no overlapping Secret Lair ranges', () => {
    const ranges = FRANCHISES.flatMap((f) => (f.sld ?? []).map(([lo, hi]) => ({ id: f.id, lo, hi })))
    for (const r of ranges) expect(r.lo).toBeLessThanOrEqual(r.hi)
    ranges.sort((a, b) => a.lo - b.lo)
    for (let i = 1; i < ranges.length; i++) expect(ranges[i].lo, `${ranges[i - 1].id} / ${ranges[i].id}`).toBeGreaterThan(ranges[i - 1].hi)
  })

  it('builds Scryfall queries with number ranges', () => {
    expect(franchiseQuery(getFranchise('the-office')!)).toBe('((e:sld cn>=2165 cn<=2170))')
    expect(franchiseQuery(getFranchise('doctor-who')!)).toBe('(e:who or (e:sld cn:803) or (e:sld cn>=1372 cn<=1381) or (e:sld cn>=1580 cn<=1584))')
    expect(isSecretLairOnly(getFranchise('fortnite')!)).toBe(true)
    expect(isSecretLairOnly(getFranchise('marvel')!)).toBe(false)
  })
})
