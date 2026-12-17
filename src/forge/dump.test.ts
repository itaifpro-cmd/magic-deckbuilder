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

describe('tokens in Forge game states', () => {
  it('rebuilds tokens from their script so they keep their abilities', async () => {
    const { scriptedTokenEntry, withScriptedTokens } = await import('./dump')
    const treasure = 't:Treasure Token,P:0,T:0,Cost:no cost,Color:C,Types:Artifact-Treasure,Keywords:,Image:c_a_treasure_sac%7CNEO%7C12%7C1|Id:41|Tapped'
    expect(scriptedTokenEntry(treasure)).toBe('T:c_a_treasure_sac|Set:NEO|Id:41|Tapped')
    // X-sized tokens and token copies of cards keep their description
    const spirit = 't:Spirit Token,P:3,T:3,Cost:no cost,Color:W,Types:Creature-Spirit,Keywords:,Image:w_x_x_spirit%7CMH3|Id:2'
    expect(scriptedTokenEntry(spirit)).toBe(spirit)
    const copy = 't:Grizzly Bears,P:2,T:2,Cost:1 G,Color:G,Types:Creature-Bear,Keywords:,Image:null|Id:3'
    expect(scriptedTokenEntry(copy)).toBe(copy)
    const text = `p0life=40\np0battlefield=Forest|Set:M10;${treasure}\n`
    expect(withScriptedTokens(text)).toBe('p0life=40\np0battlefield=Forest|Set:M10;T:c_a_treasure_sac|Set:NEO|Id:41|Tapped\n')
  })

  it('writes known tokens made by hand as their script', () => {
    expect(tokenEntry({ name: 'Treasure', script: 'c_a_treasure_sac' })).toBe('T:c_a_treasure_sac')
  })
})
