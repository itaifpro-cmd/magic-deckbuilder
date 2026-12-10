import { describe, expect, it } from 'vitest'
import { defaultFilters } from '@/lib/searchQuery'
import type { ScryfallCard } from '@/lib/scryfall'
import { germanMonths, groupItems, matchesFilters, serverOnlyFilters, sortItems, typalSingular, type LibItem } from './libraryModel'

const sc = (p: Partial<ScryfallCard> & { name: string }): ScryfallCard =>
  ({ object: 'card', id: p.name, layout: 'normal', cmc: 0, type_line: 'Artifact', color_identity: [], set: 'tst', set_name: 'Test', collector_number: '1', rarity: 'rare', ...p }) as ScryfallCard

const solRing = sc({ name: 'Sol Ring', cmc: 1, type_line: 'Artifact', oracle_text: '{T}: Add {C}{C}.', rarity: 'uncommon', prices: { eur: '1.50' }, legalities: { commander: 'legal' }, game_changer: false })
const llanowar = sc({ name: 'Llanowar Elves', cmc: 1, type_line: 'Creature — Elf Druid', colors: ['G'], color_identity: ['G'], oracle_text: '{T}: Add {G}.', rarity: 'common', prices: { eur: '0.20' }, legalities: { commander: 'legal' } })
const forest = sc({ name: 'Command Tower', cmc: 0, type_line: 'Land', rarity: 'common', legalities: { commander: 'legal' } })
const rhystic = sc({ name: 'Rhystic Study', cmc: 3, type_line: 'Enchantment', colors: ['U'], color_identity: ['U'], oracle_text: 'Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.', prices: { eur: '30' }, game_changer: true, legalities: { commander: 'legal' } })
const dragon = sc({ name: 'Niv-Mizzet', cmc: 6, type_line: 'Legendary Creature — Dragon Wizard', colors: ['U', 'R'], color_identity: ['U', 'R'], rarity: 'mythic' })

const item = (card: ScryfallCard, rank: number, extra: Partial<LibItem> = {}): LibItem => ({ card, lists: [], rank, ...extra })

describe('matchesFilters (EDHREC lists filtered in the browser)', () => {
  const f = defaultFilters()
  it('full text over name, type and rules text', () => {
    expect(matchesFilters(solRing, { ...f, text: 'add' })).toBe(true)
    expect(matchesFilters(llanowar, { ...f, text: 'elf druid' })).toBe(true)
    expect(matchesFilters(rhystic, { ...f, text: 'elf' })).toBe(false)
  })
  it('colour identity is a subset check, colours have modes', () => {
    expect(matchesFilters(llanowar, { ...f, identity: ['G', 'B'] })).toBe(true)
    expect(matchesFilters(dragon, { ...f, identity: ['U'] })).toBe(false)
    expect(matchesFilters(solRing, { ...f, identity: [] })).toBe(true)
    expect(matchesFilters(dragon, { ...f, colors: ['U'], colorMode: 'include' })).toBe(true)
    expect(matchesFilters(dragon, { ...f, colors: ['U'], colorMode: 'exact' })).toBe(false)
    expect(matchesFilters(dragon, { ...f, colors: ['U', 'R', 'B'], colorMode: 'atMost' })).toBe(true)
    expect(matchesFilters(solRing, { ...f, colorless: true })).toBe(true)
    expect(matchesFilters(llanowar, { ...f, colorless: true })).toBe(false)
  })
  it('mana value, types, rarity, game changer, price', () => {
    expect(matchesFilters(dragon, { ...f, mv: [7] })).toBe(false)
    expect(matchesFilters(dragon, { ...f, mv: [6] })).toBe(true)
    expect(matchesFilters(llanowar, { ...f, types: ['creature'] })).toBe(true)
    expect(matchesFilters(solRing, { ...f, types: ['creature', 'land'] })).toBe(false)
    expect(matchesFilters(dragon, { ...f, rarities: ['mythic'] })).toBe(true)
    expect(matchesFilters(rhystic, { ...f, gameChanger: true })).toBe(true)
    expect(matchesFilters(solRing, { ...f, gameChanger: true })).toBe(false)
    expect(matchesFilters(solRing, { ...f, priceMax: '2' })).toBe(true)
    expect(matchesFilters(rhystic, { ...f, priceMax: '2' })).toBe(false)
    expect(matchesFilters(dragon, { ...f, priceMin: '1' })).toBe(false) // no price → excluded
  })
  it('reports filters that only Scryfall can answer', () => {
    expect(serverOnlyFilters({ ...f, sets: ['mh3'], text: 't:elf' })).toEqual(['Set', 'Scryfall-Syntax'])
    expect(serverOnlyFilters(f)).toEqual([])
  })
})

describe('grouping and sorting', () => {
  const items = [item(rhystic, 0, { numDecks: 500, inclusion: 40 }), item(solRing, 1, { numDecks: 900, inclusion: 80 }), item(llanowar, 2, { numDecks: 300 }), item(forest, 3), item(dragon, 4)]

  it('groups by type in deck-editor order', () => {
    expect(groupItems(items, 'type').map((g) => g.label)).toEqual(['Kreaturen', 'Artefakte', 'Verzauberungen', 'Länder'])
  })
  it('groups by mana value (lands separate) and colour', () => {
    expect(groupItems(items, 'cmc').map((g) => g.label)).toEqual(['Manawert 1', 'Manawert 3', 'Manawert 6', 'Länder'])
    expect(groupItems(items, 'color').map((g) => g.label)).toEqual(['Blau', 'Grün', 'Mehrfarbig', 'Farblos', 'Länder'])
  })
  it("'list' puts a card into every EDHREC list, in page order", () => {
    const l = [item(solRing, 0, { lists: ['Mana-Artefakte'], pos: 3 }), item(rhystic, 1, { lists: ['Top-Karten', 'Verzauberungen'], pos: 0 })]
    const g = groupItems(l, 'list')
    expect(g.map((x) => x.label)).toEqual(['Top-Karten', 'Verzauberungen', 'Mana-Artefakte'])
  })
  it("'none' is one unlabeled group", () => {
    expect(groupItems(items, 'none')).toHaveLength(1)
    expect(groupItems([], 'none')).toHaveLength(0)
  })
  it('sorts by inclusion, decks, name, mana value', () => {
    expect(sortItems(items, 'inclusion', 'desc')[0].card.name).toBe('Sol Ring')
    expect(sortItems(items, 'decks', 'desc').map((i) => i.card.name).slice(0, 3)).toEqual(['Sol Ring', 'Rhystic Study', 'Llanowar Elves'])
    expect(sortItems(items, 'name', 'asc')[0].card.name).toBe('Command Tower')
    expect(sortItems(items, 'cmc', 'desc')[0].card.name).toBe('Niv-Mizzet')
  })
})

describe('helpers', () => {
  const types = new Set(['Elf', 'Wolf', 'Faerie', 'Sphinx', 'Zombie', 'Dragon', 'Mouse'])
  it('detects typal EDHREC themes', () => {
    expect(typalSingular('Elves', types)).toBe('Elf')
    expect(typalSingular('Wolves', types)).toBe('Wolf')
    expect(typalSingular('Faeries', types)).toBe('Faerie')
    expect(typalSingular('Sphinxes', types)).toBe('Sphinx')
    expect(typalSingular('Zombies', types)).toBe('Zombie')
    expect(typalSingular('Mice', types)).toBe('Mouse')
    expect(typalSingular('Tokens', types)).toBeUndefined()
    expect(typalSingular('Lifegain', types)).toBeUndefined()
  })
  it('translates month names of ban dates', () => {
    expect(germanMonths('June 2020')).toBe('Juni 2020')
    expect(germanMonths('September 2024')).toBe('September 2024')
    expect(germanMonths('April 2005 Power 9 (except Timetwister)')).toBe('April 2005 Power 9 (except Timetwister)')
  })
})
