import { beforeEach, describe, expect, it } from 'vitest'
import { useDecks, type DeckCard } from './decks'
import { usePrints } from './prints'

const tok = (id: string, oracleId: string, name: string, extra: Partial<DeckCard> = {}): DeckCard =>
  ({ id, oracleId, name, qty: 1, typeLine: `Token Creature — ${name}`, layout: 'token', cmc: 0, colorIdentity: [], set: 't', rarity: 'common', image: `img-${id}`, ...extra }) as DeckCard

const deckOf = () => useDecks.getState().decks.find((d) => d.id === 'd')!

beforeEach(() => {
  usePrints.setState({ favs: {} })
  useDecks.setState({ decks: [], deleted: [], trash: [] })
  useDecks.getState().createDeck({ id: 'd', name: 'Test' })
})

describe('syncTokens', () => {
  it('adds the tokens the cards make as automatic entries', () => {
    useDecks.getState().syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure'), tok('soldier-1', 'o-soldier', 'Soldier')])
    expect(deckOf().tokens?.map((t) => [t.id, t.auto])).toEqual([['treasure-1', true], ['soldier-1', true]])
  })

  it('keeps chosen prints and own artworks, removes tokens no card makes any more, never touches own tokens', () => {
    const s = useDecks.getState()
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure'), tok('soldier-1', 'o-soldier', 'Soldier')])
    // player picks another Treasure print with an own artwork and adds an own token
    s.swapPrint('d', 'treasure-1', tok('treasure-2', 'o-treasure', 'Treasure'), 'tokens')
    s.setCustomArt('d', 'tokens', 'treasure-2', 'art-1')
    s.addCard('d', tok('clue-1', 'o-clue', 'Clue'), { board: 'tokens' })
    // the card making Soldiers left the deck; the Treasure maker is still there (pointing to its own print)
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure')])
    const t = deckOf().tokens!
    expect(t.map((x) => x.id).sort()).toEqual(['clue-1', 'treasure-2'])
    expect(t.find((x) => x.id === 'treasure-2')).toMatchObject({ auto: true, custom: 'art-1', chosen: true })
    expect(t.find((x) => x.id === 'clue-1')?.auto).toBeUndefined()
  })

  it('does not bring back an automatic token the player removed – until asked to', () => {
    const s = useDecks.getState()
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure')])
    s.removeCard('d', 'treasure-1', 'tokens')
    expect(deckOf().hiddenTokens).toEqual(['o-treasure'])
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure')])
    expect(deckOf().tokens).toEqual([])
    s.unhideTokens('d')
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure')])
    expect(deckOf().tokens?.map((t) => t.id)).toEqual(['treasure-1'])
  })

  it('uses the favourite print of the very same token only (token names repeat)', () => {
    usePrints.setState({ favs: { soldier: [{ ...tok('soldier-fav', 'o-soldier-lifelink', 'Soldier'), addedAt: 1 }] } })
    useDecks.getState().syncTokens('d', [tok('soldier-1', 'o-soldier', 'Soldier'), tok('soldier-2', 'o-soldier-lifelink', 'Soldier')])
    expect(deckOf().tokens?.map((t) => t.id)).toEqual(['soldier-1', 'soldier-fav'])
  })

  it('writes nothing when the tokens already match', () => {
    const s = useDecks.getState()
    s.syncTokens('d', [tok('treasure-1', 'o-treasure', 'Treasure')])
    const before = deckOf()
    s.syncTokens('d', [tok('treasure-9', 'o-treasure', 'Treasure')])
    expect(deckOf()).toBe(before)
  })
})
