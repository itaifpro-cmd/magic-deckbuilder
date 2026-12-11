/**
 * Card lists of single EDHREC player decks, read through the deck proxy (worker/, see
 * src/proxy.config.ts). Without a configured proxy `playerDecksInApp` is false and the app links
 * to EDHREC instead.
 */
import { deckProxyUrl } from '@/proxy.config'
import { getCardsByIdentifiers } from './scryfall'
import { buildDeck, type BuildResult } from './deckOps'
import type { EdhrecDeckGroup, EdhrecUserDeck } from './edhrec'
import type { BracketLevel } from '@/store/decks'

export const playerDecksInApp = !!deckProxyUrl

export interface PlayerDeck {
  hash: string
  header: string
  commanders: string[]
  /** card type → [name, qty][] (as EDHREC sends it) */
  cards: Record<string, [string, number][]>
  sourceUrl?: string
}

export interface PlayerDeckDetailed extends PlayerDeck {
  /** cards grouped by type in the app's usual order, with Scryfall ids for images */
  groups: EdhrecDeckGroup[]
  /** Scryfall ids of the commanders that were found, with their names at the same index */
  commanderIds: string[]
  commanderNames: string[]
  total: number
}

const TYPE_ORDER: [string, string][] = [
  ['Creature', 'Kreaturen'],
  ['Instant', 'Spontanzauber'],
  ['Sorcery', 'Hexereien'],
  ['Artifact', 'Artefakte'],
  ['Enchantment', 'Verzauberungen'],
  ['Planeswalker', 'Planeswalker'],
  ['Battle', 'Schlachten'],
  ['Land', 'Länder'],
]

const cache = new Map<string, Promise<PlayerDeck>>()

export function getPlayerDeck(hash: string): Promise<PlayerDeck> {
  if (!deckProxyUrl) return Promise.reject(new Error('Deck-Proxy nicht eingerichtet'))
  let p = cache.get(hash)
  if (!p) {
    p = fetch(`${deckProxyUrl}/edhrec/deck/${encodeURIComponent(hash)}`).then(async (r) => {
      if (r.status === 404) throw new Error('Deck nicht gefunden')
      if (!r.ok) throw new Error(`Proxy-Fehler ${r.status}`)
      return (await r.json()) as PlayerDeck
    })
    p.catch(() => cache.delete(hash))
    cache.set(hash, p)
  }
  return p
}

/** Deck incl. Scryfall ids (one collection request per 75 cards, cached by the Scryfall client). */
export async function getPlayerDeckDetailed(hash: string): Promise<PlayerDeckDetailed> {
  const deck = await getPlayerDeck(hash)
  const known = new Set(TYPE_ORDER.map(([t]) => t))
  const types = [...TYPE_ORDER, ...Object.keys(deck.cards).filter((t) => !known.has(t)).map((t): [string, string] => [t, t])]
  const commanderSet = new Set(deck.commanders)
  const raw = types
    .map(([type, label]) => ({ label, cards: (deck.cards[type] ?? []).filter(([n]) => !commanderSet.has(n)) }))
    .filter((g) => g.cards.length)
  const names = [...deck.commanders, ...raw.flatMap((g) => g.cards.map(([n]) => n))]
  const { cards } = await getCardsByIdentifiers(names.map((name) => ({ name }))).catch(() => ({ cards: [] as undefined[] }))
  const ids = new Map<string, string>()
  names.forEach((n, i) => cards[i] && ids.set(n, cards[i]!.id))
  const groups: EdhrecDeckGroup[] = raw.map((g) => ({
    header: g.label,
    cards: g.cards.map(([name, qty]) => ({ name, qty, id: ids.get(name) })),
  }))
  const total = deck.commanders.length + groups.reduce((s, g) => s + g.cards.reduce((a, c) => a + c.qty, 0), 0)
  const found = deck.commanders.filter((n) => ids.has(n))
  return { ...deck, groups, commanderIds: found.map((n) => ids.get(n)!), commanderNames: found, total }
}

/** Saves a player deck as own deck (same import path as the average decks). */
export async function createDeckFromPlayerDeck(meta: EdhrecUserDeck, commanderFallback: string): Promise<BuildResult> {
  const deck = await getPlayerDeck(meta.hash)
  const commanders = deck.commanders.length ? deck.commanders : [commanderFallback]
  const short = commanders[0].split(',')[0].split(' // ')[0]
  const date = meta.date ? new Date(meta.date).toLocaleDateString('de-DE') : ''
  return buildDeck({
    name: `${short} – Spieler-Deck${date ? ` (${date})` : ''}`,
    commanders,
    cards: Object.values(deck.cards)
      .flat()
      .map(([name, qty]) => ({ name, qty })),
    source: 'edhrec',
    sourceUrl: deck.sourceUrl ?? meta.url,
    tags: meta.tags,
    bracket: meta.bracket as BracketLevel | undefined,
    description: `Echtes Spieler-Deck von EDHREC${deck.sourceUrl ? ` (Original: ${deck.sourceUrl})` : ''}.`,
  })
}
