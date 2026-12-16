import { describe, expect, it } from 'vitest'
import { analyzePlaystyle, meterLevel, playstyleCard, summarizePlaystyle, PLAYSTYLE_VERSION, type PlaystyleCard } from './playstyle'
import type { ScryfallCard } from './scryfall'

let n = 0
const sc = (p: Partial<ScryfallCard> & { name?: string }): ScryfallCard =>
  ({ id: `id-${++n}`, name: p.name ?? `Card ${n}`, type_line: 'Creature — Beast', cmc: 3, oracle_text: '', keywords: [], color_identity: [], set: 'tst', rarity: 'common', ...p }) as ScryfallCard
const card = (p: Partial<ScryfallCard> & { name?: string }, qty = 1, commander = false): PlaystyleCard => playstyleCard(sc(p), qty, commander)
const many = (k: number, p: Partial<ScryfallCard>) => Array.from({ length: k }, () => card(p))
const lands = (k: number) => [card({ name: 'Forest', type_line: 'Basic Land — Forest', cmc: 0, oracle_text: '({T}: Add {G}.)' }, k)]

describe('playstyleCard', () => {
  it('replaces the own name (and the short name of legends) with "this"', () => {
    const c = card({ name: 'Geordi La Forge, Innovator', oracle_text: 'Whenever Geordi La Forge deals combat damage to a player, draw a card.' })
    expect(c.text).toBe('whenever this deals combat damage to a player, draw a card.')
  })
  it('reads both faces of double-faced cards', () => {
    const c = playstyleCard(sc({ oracle_text: undefined, card_faces: [{ name: 'A', oracle_text: 'Flying' }, { name: 'B', oracle_text: 'Create a 1/1 white Spirit creature token.' }] as ScryfallCard['card_faces'] }))
    expect(c.text).toContain('flying')
    expect(c.text).toContain('spirit creature token')
  })
})

describe('analyzePlaystyle', () => {
  it('cheap creatures with haste and attack triggers → Aggro, fast', () => {
    const deck = [
      card({ name: 'Boss', type_line: 'Legendary Creature — Goblin Warrior', cmc: 3, oracle_text: 'Haste\nWhenever Boss attacks, create a 1/1 red Goblin creature token that is tapped and attacking.', keywords: ['Haste'] }, 1, true),
      ...many(30, { type_line: 'Creature — Goblin', cmc: 2, oracle_text: 'Haste\nWhenever this creature attacks, it gets +1/+0 until end of turn.', keywords: ['Haste'] }),
      ...many(15, { type_line: 'Creature — Goblin', cmc: 1, oracle_text: 'Menace', keywords: ['Menace'] }),
      ...many(10, { type_line: 'Instant', cmc: 1, oracle_text: 'Lightning deals 3 damage to any target.' }),
      ...lands(34),
    ]
    const p = analyzePlaystyle(deck)
    expect(p.archetype.id).toBe('aggro')
    expect(p.speed.label).toBe('Schnell')
    expect(p.themes.map((t) => t.label)).toContain('Goblins')
  })

  it('removal, counterspells, wipes and few creatures → Kontrolle with much interaction', () => {
    const deck = [
      card({ name: 'Wizard Lord', type_line: 'Legendary Creature — Human Wizard', cmc: 4, oracle_text: 'Flying' }, 1, true),
      ...many(14, { type_line: 'Instant', cmc: 2, oracle_text: 'Counter target spell.' }),
      ...many(12, { type_line: 'Instant', cmc: 2, oracle_text: 'Exile target creature. Its controller gains life equal to its power.' }),
      ...many(5, { type_line: 'Sorcery', cmc: 4, oracle_text: 'Destroy all creatures. They can\'t be regenerated.' }),
      ...many(14, { type_line: 'Sorcery', cmc: 3, oracle_text: 'Draw three cards.' }),
      ...many(8, { type_line: 'Creature — Sphinx', cmc: 5, oracle_text: 'Flying' }),
      ...lands(37),
    ]
    const p = analyzePlaystyle(deck)
    expect(p.archetype.id).toBe('control')
    expect(p.interaction.label).toBe('Viel')
  })

  it('+1/+1 counter commander → counters theme first, marked as the commander\'s', () => {
    const deck = [
      card({ name: 'Counter Queen', type_line: 'Legendary Creature — Elf Druid', oracle_text: 'At the beginning of your end step, put a +1/+1 counter on each creature you control.' }, 1, true),
      ...many(14, { oracle_text: 'This creature enters with two +1/+1 counters on it.' }),
      ...many(4, { type_line: 'Instant', oracle_text: 'Proliferate. Draw a card.' }),
      ...many(42, { oracle_text: 'Trample', keywords: ['Trample'] }),
      ...lands(38),
    ]
    const p = analyzePlaystyle(deck)
    expect(p.themes[0].id).toBe('counters')
    expect(p.themes[0].commander).toBe(true)
    expect(p.themes[0].cards[0].name).toBe('Counter Queen')
    expect(p.summary).toContain('+1/+1-Marken')
  })

  it('lots of ramp and expensive spells → Ramp', () => {
    const deck = [
      card({ name: 'Big Boss', type_line: 'Legendary Creature — Dragon', cmc: 7, oracle_text: 'Flying' }, 1, true),
      ...many(18, { type_line: 'Sorcery', cmc: 2, oracle_text: 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' }),
      ...many(25, { type_line: 'Creature — Wurm', cmc: 7, oracle_text: 'Trample', keywords: ['Trample'] }),
      ...many(17, { type_line: 'Creature — Giant', cmc: 5, oracle_text: '' }),
      ...lands(38),
    ]
    expect(analyzePlaystyle(deck).archetype.id).toBe('ramp')
  })

  it('combos and tutors → Combo', () => {
    const deck = [
      card({ name: 'Kin', type_line: 'Legendary Creature — Human Druid', cmc: 2, oracle_text: '' }, 1, true),
      ...many(8, { type_line: 'Sorcery', cmc: 2, oracle_text: 'Search your library for a card, put it into your hand, then shuffle.' }),
      ...many(52, { cmc: 3, oracle_text: '' }),
      ...lands(38),
    ]
    expect(analyzePlaystyle(deck, { combos: 3 }).archetype.id).toBe('combo')
    expect(analyzePlaystyle(deck).archetype.id).not.toBe('combo')
  })

  it('mana rocks that sacrifice themselves are no aristocrats theme', () => {
    const deck = [
      card({ name: 'Plain Lord', type_line: 'Legendary Creature — Bear', oracle_text: '' }, 1, true),
      ...many(12, { type_line: 'Artifact', cmc: 2, oracle_text: '{T}: Add {C}.\n{1}, {T}, Sacrifice this artifact: Draw a card.' }),
      ...many(48, { oracle_text: '' }),
      ...lands(38),
    ]
    expect(analyzePlaystyle(deck).themes.map((t) => t.id)).not.toContain('aristocrats')
  })
})

describe('summarizePlaystyle', () => {
  it('keeps archetype, theme ids/labels and meters in percent', () => {
    const deck = [
      card({ name: 'Counter Queen', type_line: 'Legendary Creature — Elf Druid', oracle_text: 'At the beginning of your end step, put a +1/+1 counter on each creature you control.' }, 1, true),
      ...many(14, { oracle_text: 'This creature enters with two +1/+1 counters on it.' }),
      ...many(46, { oracle_text: '' }),
      ...lands(38),
    ]
    const p = analyzePlaystyle(deck)
    const s = summarizePlaystyle(p)
    expect(s.a).toBe(p.archetype.id)
    expect(s.t[0]).toEqual(['counters', '+1/+1-Marken'])
    expect(s.s).toBe(Math.round(p.speed.value * 100))
    expect(meterLevel(s.c / 100)).toBe(meterLevel(p.complexity.value))
  })
})

describe('precomputed precon playstyles', () => {
  it('cover the precons and use known archetypes', async () => {
    const data = (await import('@/data/preconPlaystyles.json')).default as unknown as { version: number; decks: Record<string, { a: string; t: [string, string][] }> }
    expect(data.version).toBe(PLAYSTYLE_VERSION)
    const decks = Object.values(data.decks)
    expect(decks.length).toBeGreaterThan(100)
    for (const d of decks) {
      expect(['aggro', 'midrange', 'control', 'ramp', 'combo']).toContain(d.a)
      expect(d.t.length).toBeLessThanOrEqual(4)
    }
  })
})
