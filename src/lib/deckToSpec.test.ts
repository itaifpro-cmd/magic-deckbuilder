import { describe, expect, it } from 'vitest'
import { deckToSpec } from './deckOps'
import { usePrints } from '@/store/prints'
import { useSettings } from '@/store/settings'
import { createGame } from '@/engine'
import { tokenDefFromText } from '@/engine/tokens'
import { createTokens } from '@/engine/core'
import { produce } from 'immer'
import { ALL_DEFS } from '@/engine/testkit'
import type { Deck, DeckCard } from '@/store/decks'

const url = (size: string, id: string) => `https://cards.scryfall.io/${size}/front/a/b/${id}.jpg?1`
const dc = (name: string, id: string, qty = 1): DeckCard =>
  ({ id, name, qty, image: url('normal', id), art: url('art_crop', id), typeLine: '', cmc: 0, colorIdentity: [], set: 'x', rarity: 'common' }) as DeckCard

const deck = {
  id: 'd',
  name: 'Test',
  commanders: [dc('Grizzly Bears', 'cmd-print')],
  cards: [dc('Forest', 'forest-a', 2), dc('Forest', 'forest-b', 3), dc('Colossal Dreadmaw', 'deck-print')],
} as unknown as Deck

describe('deckToSpec', () => {
  it('keeps the deck printings and prefers favourite prints', () => {
    useSettings.setState({ favArtEverywhere: true })
    usePrints.setState({ favs: { 'colossal dreadmaw': [{ ...dc('Colossal Dreadmaw', 'fav-print'), addedAt: 1 }] } })
    const spec = deckToSpec(deck)
    expect(spec.commanderPrints?.[0]?.image.normal).toBe(url('normal', 'cmd-print'))
    const forests = spec.cards.filter((c) => c.name === 'Forest')
    expect(forests.map((c) => [c.print?.id, c.qty])).toEqual([['forest-a', 2], ['forest-b', 3]])
    expect(forests[0].print?.image.small).toBe(url('small', 'forest-a'))
    expect(forests[0].print?.image.artCrop).toBe(url('art_crop', 'forest-a'))
    expect(spec.cards.find((c) => c.name === 'Colossal Dreadmaw')?.print?.id).toBe('fav-print')

    useSettings.setState({ favArtEverywhere: false })
    expect(deckToSpec(deck).cards.find((c) => c.name === 'Colossal Dreadmaw')?.print?.id).toBe('deck-print')
  })

  it('game cards carry their printing', () => {
    useSettings.setState({ favArtEverywhere: true })
    usePrints.setState({ favs: {} })
    const spec = deckToSpec(deck)
    const other = { name: 'B', commanders: [], cards: [{ name: 'Island', qty: 30 }] }
    const s = createGame({ seed: 1, startingPlayer: 0, players: [
      { id: 'p1', name: 'A', isHuman: true, color: '#f00', deck: spec },
      { id: 'p2', name: 'B', isHuman: true, color: '#00f', deck: other },
    ] }, ALL_DEFS)
    const mine = Object.values(s.cards).filter((c) => c.owner === 'p1')
    expect(mine.find((c) => c.isCommander)?.print?.id).toBe('cmd-print')
    const forestIds = mine.filter((c) => s.defs[c.defKey].name === 'Forest').map((c) => c.print?.id)
    expect(forestIds.filter((i) => i === 'forest-a')).toHaveLength(2)
    expect(forestIds.filter((i) => i === 'forest-b')).toHaveLength(3)
    expect(Object.values(s.cards).filter((c) => c.owner === 'p2').every((c) => !c.print)).toBe(true)
  })

  it('tokens a player creates use the token printings of the deck', () => {
    useSettings.setState({ favArtEverywhere: false })
    const tok = (id: string, power: string) => ({ ...dc('Soldier', id), typeLine: 'Token Creature — Soldier', power, toughness: power })
    const spec = deckToSpec({ ...deck, tokens: [tok('soldier-11', '1'), tok('soldier-22', '2')] } as Deck)
    expect(spec.tokenPrints?.map((t) => t.print.id)).toEqual(['soldier-11', 'soldier-22'])
    const s = createGame({ seed: 1, startingPlayer: 0, players: [
      { id: 'p1', name: 'A', isHuman: true, color: '#f00', deck: spec },
      { id: 'p2', name: 'B', isHuman: true, color: '#00f', deck: { name: 'B', commanders: [], cards: [{ name: 'Island', qty: 30 }] } },
    ] }, ALL_DEFS)
    const def = (power: string) => tokenDefFromText(`w_${power}_${power}_soldier`, null)
    const ids: string[] = []
    const g = produce(s, (d) => {
      ids.push(...createTokens(d, 'p1', def('2'), 1, { noReplacement: true }))
      ids.push(...createTokens(d, 'p1', def('1'), 1, { noReplacement: true }))
      ids.push(...createTokens(d, 'p2', def('1'), 1, { noReplacement: true }))
    })
    expect(ids.map((id) => g.cards[id].print?.id)).toEqual(['soldier-22', 'soldier-11', undefined])
  })
})
