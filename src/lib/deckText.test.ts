import { describe, expect, it } from 'vitest'
import { commanderCandidates, detectDeckUrl, parseDeckText } from './deckText'

describe('parseDeckText', () => {
  it('parses Moxfield "Copy for Moxfield" with tags, foils and sections', () => {
    const t = `1 Atraxa, Praetors' Voice (CM2) 10 *F*

1 Sol Ring (C21) 263 #Ramp
1 Fire // Ice (MH2) 290
10 Island (UNF) 236

SIDEBOARD:
1 Swords to Plowshares (C21) 102`
    const l = parseDeckText(t)
    expect(l.find((x) => x.name === 'Sol Ring')).toMatchObject({ qty: 1, set: 'c21', collector: '263', section: 'main' })
    expect(l.find((x) => x.name === 'Fire // Ice')).toBeTruthy()
    expect(l.find((x) => x.name === 'Island')?.qty).toBe(10)
    expect(l.find((x) => x.name === 'Swords to Plowshares')?.section).toBe('side')
  })

  it('parses Archidekt export with categories and commander tag', () => {
    const t = `Commander (1)
1x Atraxa, Praetors' Voice (cm2) 10 [Commander{top}]
Ramp (2)
1x Sol Ring (c21) 263 [Ramp] ^Have,#37d67a^
1x Arcane Signet (c21) 233 [Ramp]
Land
1x Command Tower (c21) 284 [Land]`
    const l = parseDeckText(t)
    expect(l).toHaveLength(4)
    expect(l[0]).toMatchObject({ name: "Atraxa, Praetors' Voice", section: 'commander' })
    expect(l[1]).toMatchObject({ name: 'Sol Ring', category: 'Ramp', section: 'main' })
    expect(l.some((x) => x.name === 'Land' || x.name.startsWith('Ramp'))).toBe(false)
  })

  it('parses MTG Arena format', () => {
    const t = `Commander
1 Krenko, Mob Boss (DDT) 52

Deck
1 Sol Ring (C21) 263
30 Mountain (ANB) 115`
    const l = parseDeckText(t)
    expect(l[0]).toMatchObject({ name: 'Krenko, Mob Boss', section: 'commander' })
    expect(l[2]).toMatchObject({ name: 'Mountain', qty: 30, section: 'main' })
  })

  it('guesses MTGO-style commander from the last block', () => {
    const t = `1 Sol Ring
1 Arcane Signet
30 Mountain

1 Krenko, Mob Boss`
    const l = parseDeckText(t)
    expect(commanderCandidates(l)[0]).toBe('Krenko, Mob Boss')
  })

  it('accepts plain names without quantities', () => {
    const l = parseDeckText('Sol Ring\nArcane Signet')
    expect(l.map((x) => x.name)).toEqual(['Sol Ring', 'Arcane Signet'])
  })
})

describe('detectDeckUrl', () => {
  it('detects Moxfield and Archidekt URLs', () => {
    expect(detectDeckUrl('https://moxfield.com/decks/abc123')?.site).toBe('moxfield')
    expect(detectDeckUrl('archidekt.com/decks/123456/my_deck')?.site).toBe('archidekt')
    expect(detectDeckUrl('1 Sol Ring')).toBeNull()
  })
  it('extracts EDHREC average deck slugs', () => {
    expect(detectDeckUrl('https://edhrec.com/average-decks/krenko-mob-boss/budget')?.edhrec).toEqual({ slug: 'krenko-mob-boss', variant: 'budget' })
  })
})

describe('exportDeck round trip', () => {
  it('keeps printings and commanders', async () => {
    const { exportDeck } = await import('./deckText')
    const txt = exportDeck({ commanders: [{ name: 'Krenko, Mob Boss', qty: 1, set: 'ddt', collector: '52' }], cards: [{ name: 'Forest', qty: 2, set: 'unf', collector: '239' }, { name: 'Forest', qty: 2, set: 'neo', collector: '292', foil: true }] })
    const l = parseDeckText(txt)
    expect(l[0]).toMatchObject({ name: 'Krenko, Mob Boss', section: 'commander', set: 'ddt', collector: '52' })
    expect(l.filter((x) => x.name === 'Forest')).toHaveLength(2)
    expect(l[2]).toMatchObject({ set: 'neo', foil: true })
  })
})

describe('bare foil marker after set + number', () => {
  it('parses "1 Sol Ring (SLD) 913 F" and dated promo numbers', () => {
    const r = parseDeckText('1 Sol Ring (SLD) 913 F\n1 Aven Interrupter (PWCS) 2024-08 F\n1 Forest (TLA) 291\n1 フェイタリズム (RFIN) J2')
    const l = r
    expect(l[0]).toMatchObject({ name: 'Sol Ring', set: 'sld', collector: '913', foil: true })
    expect(l[1]).toMatchObject({ name: 'Aven Interrupter', set: 'pwcs', collector: '2024-08', foil: true })
    expect(l[2]).toMatchObject({ name: 'Forest', collector: '291' })
    expect(l[3]).toMatchObject({ name: 'フェイタリズム', set: 'rfin', collector: 'J2' })
  })
})

describe('tokens section', () => {
  it('puts a Tokens block on the tokens board', () => {
    const lines = parseDeckText('Commander\n1 Prosper, Tome-Bound\n\nDeck\n1 Sol Ring\n\nTokens\n2 Treasure (TFDN) 23')
    expect(lines.map((l) => [l.name, l.section])).toEqual([['Prosper, Tome-Bound', 'commander'], ['Sol Ring', 'main'], ['Treasure', 'tokens']])
  })
})
