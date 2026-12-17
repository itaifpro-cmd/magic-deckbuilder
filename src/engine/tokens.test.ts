import { describe, it, expect } from 'vitest'
import { newGame, act, run, place, find, ALL_DEFS, defFromScript } from './testkit'
import { tokenDefFromText, tokenScriptFor } from './tokens'
import { getPlayable } from './playable'
import { hasKeyword } from './views'
import type { GameState } from './types'

const TREASURE = [
  'Name:Treasure Token',
  'ManaCost:no cost',
  'Types:Artifact Treasure',
  'A:AB$ Mana | Cost$ T Sac<1/CARDNAME/this token> | Produced$ Any | Amount$ 1 | SpellDescription$ Add one mana of any color.',
].join('\n')
ALL_DEFS['token:c_a_treasure_sac'] = tokenDefFromText('c_a_treasure_sac', TREASURE)
ALL_DEFS['Treasure Maker'] = defFromScript([
  'Name:Treasure Maker', 'ManaCost:G', 'Types:Creature Elf', 'PT:1/1',
  'T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ TrigTreasure | TriggerDescription$ When CARDNAME enters, create a Treasure token.',
  'SVar:TrigTreasure:DB$ Token | TokenScript$ c_a_treasure_sac | TokenAmount$ 1',
].join('\n'))
ALL_DEFS['Blue Fish'] = defFromScript(['Name:Blue Fish', 'ManaCost:U', 'Types:Creature Fish', 'PT:1/1'].join('\n'))

const tokens = (s: GameState) => s.battlefield.filter((id) => s.cards[id].isToken)

function game() {
  let s = newGame({ p1: { Forest: 30, 'Treasure Maker': 1, 'Blue Fish': 1 }, p2: { Island: 30 } })
  s = place(s, 'p1', 'Forest', 'battlefield')
  s = place(s, 'p1', 'Treasure Maker', 'hand')
  s = place(s, 'p1', 'Blue Fish', 'hand')
  return s
}

describe('treasure tokens', () => {
  it('a treasure from an effect pays for a spell of another colour', () => {
    let s = game()
    s = run(act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Treasure Maker', 'hand') }))
    expect(tokens(s)).toHaveLength(1)
    s = run(act(s, { type: 'cast', playerId: 'p1', cardId: find(s, 'p1', 'Blue Fish', 'hand') }))
    expect(find(s, 'p1', 'Blue Fish', 'battlefield')).toBeTruthy()
    expect(tokens(s)).toHaveLength(0) // sacrificed
  })

  it('a treasure made by hand has its mana ability, and tapping it offers every colour', () => {
    let s = game()
    s = act(s, { type: 'createToken', playerId: 'p1', name: 'Treasure', types: 'Token Artifact — Treasure' })
    const [t] = tokens(s)
    const opts = getPlayable(s, 'p1')[t].filter((o) => o.kind === 'mana')
    expect(opts.map((o) => o.color)).toEqual(['W', 'U', 'B', 'R', 'G'])
    s = act(s, { type: 'tapForMana', playerId: 'p1', cardId: t, color: 'U' })
    expect(s.players[0].manaPool.U).toBe(1)
    expect(tokens(s)).toHaveLength(0)
  })

  it('knows the well-known token scripts by name', () => {
    expect(tokenScriptFor('Treasure')).toBe('c_a_treasure_sac')
    expect(tokenScriptFor('Clue Token')).toBe('c_a_clue_draw')
    expect(tokenScriptFor('Elf Warrior')).toBeUndefined()
  })
})

describe('flying tokens', () => {
  it('from a script name, from a preset and from a custom token', () => {
    let s = game()
    s = act(s, { type: 'createToken', playerId: 'p1', name: 'Spirit', power: 1, toughness: 1, types: 'Token Creature — Spirit', script: 'w_1_1_spirit_flying' })
    s = act(s, { type: 'createToken', playerId: 'p1', name: 'Bat', power: 1, toughness: 1, types: 'Token Creature — Bat', keywords: ['Flying'] })
    const ts = tokens(s)
    expect(ts).toHaveLength(2)
    for (const id of ts) expect(hasKeyword(s, id, 'flying')).toBe(true)
  })
})
