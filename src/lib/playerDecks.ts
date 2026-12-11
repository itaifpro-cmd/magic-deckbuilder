/**
 * Card lists of single EDHREC player decks, read through the deck proxy (worker/, see
 * src/proxy.config.ts). Without a configured proxy `playerDecksInApp` is false and the app links
 * to EDHREC instead.
 *
 * A player deck opens on its own page (/deck/edhrec/:hash) as a deck that only lives in memory;
 * "In meine Decks" saves a copy. What EDHREC's deck table knows about the deck (date, price,
 * bracket, tags, salt) travels in the page's query string, because the card list does not carry it.
 */
import { deckProxyUrl } from '@/proxy.config'
import { resolveDeckEntries, type BuildEntry } from './deckOps'
import type { EdhrecUserDeck } from './edhrec'
import type { BracketLevel, Deck } from '@/store/decks'

export const playerDecksInApp = !!deckProxyUrl

export interface PlayerDeck {
  hash: string
  header: string
  commanders: string[]
  /** card type → [name, qty][] (as EDHREC sends it) */
  cards: Record<string, [string, number][]>
  sourceUrl?: string
}

/** What the deck table on the commander page knew about the deck. */
export interface PlayerDeckMeta {
  /** slug of the commander page the deck was opened from (for the way back) */
  commanderSlug?: string
  date?: string
  /** USD as computed by EDHREC */
  price?: number
  salt?: number
  bracket?: BracketLevel
  tags: string[]
}

export const edhrecPreviewUrl = (hash: string) => `https://edhrec.com/deckpreview/${hash}`

/** In-app address of a player deck (hash route, opens in a new tab). */
export function playerDeckHref(d: EdhrecUserDeck, commanderSlug: string): string {
  const q = new URLSearchParams({ c: commanderSlug })
  if (d.date) q.set('d', d.date)
  if (d.price) q.set('p', String(Math.round(d.price)))
  if (d.salt) q.set('s', String(Math.round(d.salt)))
  if (d.bracket) q.set('b', String(d.bracket))
  if (d.tags.length) q.set('t', d.tags.slice(0, 8).join('|'))
  return `#/deck/edhrec/${encodeURIComponent(d.hash)}?${q}`
}

export function parsePlayerDeckMeta(q: URLSearchParams): PlayerDeckMeta {
  const num = (k: string) => {
    const n = Number(q.get(k))
    return q.has(k) && Number.isFinite(n) ? n : undefined
  }
  const b = num('b')
  return {
    commanderSlug: q.get('c') || undefined,
    date: q.get('d') || undefined,
    price: num('p'),
    salt: num('s'),
    bracket: b && b >= 1 && b <= 5 ? (b as BracketLevel) : undefined,
    tags: (q.get('t') ?? '').split('|').filter(Boolean),
  }
}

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

export interface PlayerDeckPreview {
  /** not stored – `useDecks.createDeck(deck)` saves a copy */
  deck: Deck
  notFound: string[]
  /** link to the player's original list (Moxfield, Archidekt …) if EDHREC names one */
  sourceUrl?: string
}

/** Loads the list and resolves every card via Scryfall into a deck that lives in memory only. */
export async function getPlayerDeckPreview(hash: string, meta: PlayerDeckMeta): Promise<PlayerDeckPreview> {
  const pd = await getPlayerDeck(hash)
  const commanders = pd.commanders
  const isCommander = new Set(commanders)
  const entries: BuildEntry[] = [
    ...commanders.map((name): BuildEntry => ({ name, qty: 1, board: 'commander' })),
    ...Object.values(pd.cards)
      .flat()
      .filter(([name]) => !isCommander.has(name))
      .map(([name, qty]): BuildEntry => ({ name, qty, board: 'main' })),
  ]
  const short = (commanders[0] ?? 'Spieler-Deck').split(',')[0].split(' // ')[0]
  const date = meta.date ? new Date(meta.date).toLocaleDateString('de-DE') : ''
  const { draft, notFound } = await resolveDeckEntries(entries, {
    name: `${short} – Spieler-Deck${date ? ` (${date})` : ''}`,
    source: 'edhrec',
    sourceUrl: pd.sourceUrl ?? edhrecPreviewUrl(hash),
    tags: meta.tags,
    bracket: meta.bracket,
    description: `Echtes Spieler-Deck von EDHREC${pd.sourceUrl ? ` (Original: ${pd.sourceUrl})` : ''}.`,
  })
  const now = Date.now()
  return { deck: { maybe: [], side: [], ...draft, id: `edhrec-${hash}`, createdAt: now, updatedAt: now }, notFound, sourceUrl: pd.sourceUrl }
}
