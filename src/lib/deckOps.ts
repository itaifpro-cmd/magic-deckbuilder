/**
 * Higher-level deck operations shared by deck pages and the play hub.
 */
import { getCardsByNames, isCommanderEligible, type ScryfallCard } from './scryfall'
import { edhrecSlug, getAverageDeck } from './edhrec'
import { commanderCandidates, parseDeckText } from './deckText'
import { toDeckCard, useDecks, type Deck, type DeckCard, type DeckSource } from '@/store/decks'
import type { DeckSpec } from '@/engine/types'

export interface BuildResult {
  deck: Deck
  notFound: string[]
}

function byName(found: ScryfallCard[]) {
  const map = new Map<string, ScryfallCard>()
  for (const c of found) {
    map.set(c.name.toLowerCase(), c)
    if (c.card_faces?.[0]) map.set(c.card_faces[0].name.toLowerCase(), c)
  }
  return map
}

/** Resolve names via Scryfall and store a new deck. */
export async function buildDeck(opts: {
  name: string
  commanders: string[]
  cards: { name: string; qty: number }[]
  source: DeckSource
  sourceUrl?: string
  description?: string
  tags?: string[]
}): Promise<BuildResult> {
  const all = [...opts.commanders, ...opts.cards.map((c) => c.name)]
  const { found, notFound } = await getCardsByNames(all)
  const map = byName(found)
  const commanders: DeckCard[] = []
  for (const n of opts.commanders) {
    const c = map.get(n.toLowerCase()) ?? map.get(n.split(' // ')[0].toLowerCase())
    if (c) commanders.push(toDeckCard(c, 1))
  }
  const merged = new Map<string, DeckCard>()
  for (const { name, qty } of opts.cards) {
    const c = map.get(name.toLowerCase()) ?? map.get(name.split(' // ')[0].toLowerCase())
    if (!c) continue
    if (commanders.some((x) => x.name === c.name)) continue
    const prev = merged.get(c.name)
    merged.set(c.name, prev ? { ...prev, qty: prev.qty + qty } : toDeckCard(c, qty))
  }
  const deck = useDecks.getState().createDeck({
    name: opts.name,
    commanders,
    cards: [...merged.values()],
    source: opts.source,
    sourceUrl: opts.sourceUrl,
    description: opts.description,
    tags: opts.tags ?? [],
    coverArt: commanders[0]?.art,
  })
  return { deck, notFound }
}

/** One click: EDHREC average deck for a commander (optionally a theme or "budget"). */
export async function createDeckFromEdhrec(commanderName: string, variant?: string, variantLabel?: string): Promise<BuildResult> {
  const avg = await getAverageDeck(commanderName, variant)
  const cards = Object.values(avg.cards).flat().map(([name, qty]) => ({ name, qty }))
  const short = commanderName.split(',')[0].split(' // ')[0]
  return buildDeck({
    name: variantLabel ? `${short} – ${variantLabel}` : `${short} – EDHREC Durchschnitt`,
    commanders: avg.commanders.length ? avg.commanders : [commanderName],
    cards,
    source: 'edhrec',
    sourceUrl: `https://edhrec.com/average-decks/${edhrecSlug(commanderName)}${variant ? `/${variant}` : ''}`,
    tags: variant ? [variantLabel ?? variant] : [],
    description: `Durchschnittsliste von EDHREC${variantLabel ? ` (${variantLabel})` : ''}.`,
  })
}

/** Import a pasted decklist. Commander is taken from a Commander section/tag or guessed. */
export async function importDeckFromText(text: string, name?: string): Promise<BuildResult> {
  const lines = parseDeckText(text)
  let commanders = lines.filter((l) => l.section === 'commander').map((l) => l.name)
  let main = lines.filter((l) => l.section === 'main' || l.section === 'side').map((l) => ({ name: l.name, qty: l.qty }))
  if (!commanders.length && main.length) {
    // No explicit commander: MTGO puts it in a small last block / sideboard, others list it first.
    const candidates = commanderCandidates(lines)
    const { found } = await getCardsByNames(candidates)
    const eligible = candidates
      .map((n) => found.find((c) => c.name.toLowerCase() === n.toLowerCase() || c.card_faces?.[0]?.name.toLowerCase() === n.toLowerCase()))
      .filter((c): c is ScryfallCard => !!c && isCommanderEligible(c))
    if (eligible.length) commanders = [eligible[0].name, ...(eligible[1] && eligible[1].name !== eligible[0].name && candidates.length > 1 && candidates.indexOf(eligible[1].name) < candidates.length - 1 ? [eligible[1].name] : [])]
  } else {
    main = lines.filter((l) => l.section === 'main').map((l) => ({ name: l.name, qty: l.qty }))
  }
  const cmdSet = new Set(commanders.map((c) => c.toLowerCase()))
  return buildDeck({
    name: name || (commanders[0] ? `${commanders[0].split(',')[0]} – Import` : 'Importiertes Deck'),
    commanders,
    cards: main.filter((m) => !cmdSet.has(m.name.toLowerCase())),
    source: 'import',
  })
}

/** Engine input for a stored deck. */
export function deckToSpec(deck: Deck): DeckSpec {
  return {
    name: deck.name,
    commanders: deck.commanders.map((c) => c.name),
    cards: deck.cards.map((c) => ({ name: c.name, qty: c.qty })),
  }
}
