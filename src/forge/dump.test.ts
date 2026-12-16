import { describe, expect, it } from 'vitest'
import { GameDump, adjustEntryCounter, offBattlefield, tokenEntry, withMod, withoutMod } from './dump'

const TEXT = ['humanlife=40', 'p0life=40', 'p0battlefield=Grizzly Bears|Set:M10|Id:7|Tapped|Counters:P1P1=1', 'p0hand=Forest|Id:8;Plains|Id:9', 'p1life=38'].join('\n')

describe('Forge game dump', () => {
  it('reads and writes zones and values', () => {
    const d = new GameDump(TEXT)
    expect(d.zone(0, 'hand')).toEqual(['Forest|Id:8', 'Plains|Id:9'])
    d.set('p1life', '30')
    d.setZone(0, 'hand', ['Forest|Id:8'])
    const again = new GameDump(d.toString())
    expect(again.get('p1life')).toBe('30')
    expect(again.zone(0, 'hand')).toEqual(['Forest|Id:8'])
    expect(again.zone(0, 'graveyard')).toEqual([])
  })

  it('edits card entries', () => {
    const bear = new GameDump(TEXT).zone(0, 'battlefield')[0]
    expect(withoutMod(bear, 'Tapped')).not.toContain('Tapped')
    expect(withMod('Forest|Id:8', 'Tapped')).toBe('Forest|Id:8|Tapped')
    expect(adjustEntryCounter(bear, 'P1P1', 2)).toContain('P1P1=3')
    expect(adjustEntryCounter(bear, 'P1P1', -1)).not.toContain('Counters')
    // leaving the battlefield drops tapped state and counters
    const off = offBattlefield(bear)
    expect(off).not.toMatch(/Tapped|Counters/)
    expect(off).toContain('Id:7')
  })

  it('always writes a keyword part for tokens (Forge needs it)', () => {
    expect(tokenEntry({ name: 'Soldier', power: 1, toughness: 1, types: 'Creature — Soldier', colors: ['W'] })).toContain('Keywords:')
    expect(tokenEntry({ name: 'Soldier', keywords: ['Vigilance'] })).toContain('Keywords:Vigilance')
  })
})
