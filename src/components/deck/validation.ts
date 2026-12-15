import { allowsMultiple, deckColorIdentity, deckCount, type Deck, type DeckCard } from '@/store/decks'
import { cardStatusOf } from '@/lib/cardStatus'

export interface DeckWarning {
  id: string
  level: 'warn' | 'info'
  title: string
  detail?: string
  cards?: DeckCard[]
}

/** Non-blocking deck checks – nothing here ever prevents saving or printing. */
export function deckWarnings(deck: Deck): DeckWarning[] {
  const out: DeckWarning[] = []
  const n = deckCount(deck)
  if (!deck.commanders.length) out.push({ id: 'no-commander', level: 'info', title: 'Kein Commander gewählt', detail: 'Rechtsklick/Lang-Drücken auf eine Karte → „Als Commander“, oder im Commander-Bereich wählen.' })
  if (n !== 100) out.push({ id: 'count', level: n > 100 ? 'warn' : 'info', title: `${n} von 100 Karten`, detail: n < 100 ? `Es fehlen noch ${100 - n} Karten.` : `${n - 100} Karten zu viel für Commander.` })

  const byName = new Map<string, { qty: number; cards: DeckCard[] }>()
  for (const c of [...deck.commanders, ...deck.cards]) {
    const e = byName.get(c.name) ?? { qty: 0, cards: [] }
    e.qty += c.qty
    e.cards.push(c)
    byName.set(c.name, e)
  }
  const dupes = [...byName].filter(([name, e]) => e.qty > 1 && !allowsMultiple(name))
  if (dupes.length)
    out.push({ id: 'singleton', level: 'warn', title: `${dupes.length} Karte${dupes.length > 1 ? 'n' : ''} mehrfach`, detail: 'Commander ist ein Singleton-Format (außer Standardländern).', cards: dupes.map(([, e]) => e.cards[0]) })

  if (deck.commanders.length) {
    const ci = new Set(deckColorIdentity(deck))
    const off = deck.cards.filter((c) => c.colorIdentity.some((x) => !ci.has(x)))
    if (off.length) out.push({ id: 'identity', level: 'warn', title: `${off.length} Karte${off.length > 1 ? 'n' : ''} außerhalb der Farbidentität`, cards: off })
  }
  const banned = [...deck.commanders, ...deck.cards].filter((c) => cardStatusOf(c.name, undefined, c) === 'banned')
  if (banned.length) out.push({ id: 'banned', level: 'warn', title: `${banned.length} gebannte Karte${banned.length > 1 ? 'n' : ''}`, detail: 'Stehen auf der offiziellen Commander-Bannliste.', cards: banned })
  const notLegal = [...deck.commanders, ...deck.cards].filter((c) => c.legal === 'not_legal')
  if (notLegal.length) out.push({ id: 'not-legal', level: 'info', title: `${notLegal.length} nicht turnierlegale Karte${notLegal.length > 1 ? 'n' : ''}`, detail: 'Diese Karten sind im Commander-Format grundsätzlich nicht erlaubt (laut Scryfall/Wizards) – z. B. Un-Set-, Playtest-, Oversized- oder rein digitale Karten. Das ist nicht die Bannliste. In Casual-Runden ist das meist egal.', cards: notLegal })
  return out
}
