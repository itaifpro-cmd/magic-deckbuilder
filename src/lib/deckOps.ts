/**
 * Higher-level deck operations shared by deck pages and the play hub.
 */
import { cardNameVariants, getCardByName, getCardsByIdentifiers, getCardsByNames, isCommanderEligible, type CardIdentifier, type ScryfallCard } from './scryfall'
import { EDHREC_BRACKETS, edhrecSlug, getAverageDeck } from './edhrec'
import { commanderCandidates, parseDeckText, type ParsedLine } from './deckText'
import { toDeckCard, useDecks, type Board, type BracketLevel, type Deck, type DeckCard, type DeckSource } from '@/store/decks'
import { usePrints } from '@/store/prints'
import type { CardPrint, DeckSpec } from '@/engine/types'
import { useSettings } from '@/store/settings'

export interface BuildResult {
  deck: Deck
  /** names / original lines that could not be resolved */
  notFound: string[]
}

export interface BuildEntry {
  name: string
  qty: number
  board: Board
  set?: string
  collector?: string
  foil?: boolean
  category?: string
  /** original text line (for "not found" reports) */
  line?: string
}

export interface BuildOptions {
  name: string
  source: DeckSource
  sourceUrl?: string
  description?: string
  tags?: string[]
  /** target bracket (e.g. from an EDHREC bracket variant) */
  bracket?: BracketLevel
  /** Use favourite prints even when the list names an exact printing */
  preferFavorites?: boolean
  onProgress?: (done: number, total: number) => void
}

const norm = (n: string) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Does a resolved card fit the name written in the list (front face / split names count)? */
function nameMatches(c: ScryfallCard, name: string): boolean {
  const n = norm(name)
  return cardNameVariants(c).some((x) => norm(x) === n || norm(x) === n.split(' // ')[0])
}

function lineText(e: BuildEntry) {
  return e.line ?? `${e.qty} ${e.name}${e.set ? ` (${e.set.toUpperCase()})${e.collector ? ` ${e.collector}` : ''}` : ''}`
}

/** Resolve entries (exact printings where given) and store a new deck. */
export async function buildDeckFromEntries(entries: BuildEntry[], opts: BuildOptions): Promise<BuildResult> {
  const { draft, notFound } = await resolveDeckEntries(entries, opts)
  return { deck: useDecks.getState().createDeck(draft), notFound }
}

/** A deck that only lives in memory (preview of a foreign list); `createDeck(draft)` saves it. */
export interface DeckDraftResult {
  draft: Partial<Deck> & Pick<Deck, 'name' | 'commanders' | 'cards' | 'source' | 'tags'>
  notFound: string[]
}

/** Resolve entries (exact printings where given) without storing anything. */
export async function resolveDeckEntries(entries: BuildEntry[], opts: BuildOptions): Promise<DeckDraftResult> {
  const prints = usePrints.getState()
  const resolved: (DeckCard | undefined)[] = new Array(entries.length).fill(undefined)

  // 1) favourites for entries without explicit print (or always when preferFavorites)
  const need: number[] = []
  entries.forEach((e, i) => {
    const fav = (!e.set || opts.preferFavorites) && e.board !== 'tokens' ? prints.preferred(e.name) : undefined
    // not marked as chosen: nobody has looked at the versions of this card in the app yet
    if (fav) resolved[i] = { ...fav, qty: e.qty, foil: e.foil, category: e.category, chosen: undefined, printSeen: undefined }
    else need.push(i)
  })

  // 2) exact printings / names via /cards/collection
  const idents: CardIdentifier[] = need.map((i) => {
    const e = entries[i]
    return e.set && e.collector ? { set: e.set, collector_number: e.collector } : e.set ? { name: e.name, set: e.set } : { name: e.name }
  })
  if (idents.length) {
    const { cards } = await getCardsByIdentifiers(idents, opts.onProgress)
    // 3) a set + number that points to a different card (typo, renumbered set) is not trusted
    const retry: number[] = []
    /** the printing behind set + number even if its name didn't match (used as last resort) */
    const byNumber = new Map<number, ScryfallCard>()
    cards.forEach((c, k) => {
      const i = need[k]
      if (c && nameMatches(c, entries[i].name)) resolved[i] = toDeckCard(c, entries[i].qty, { foil: entries[i].foil, category: entries[i].category })
      else {
        if (c && entries[i].collector) byNumber.set(i, c)
        retry.push(i)
      }
    })
    // 4) fallback: same name in that set, then any printing by name
    if (retry.length) {
      const res = await getCardsByIdentifiers(retry.map((i) => (entries[i].collector ? { name: entries[i].name, set: entries[i].set! } : { name: entries[i].name })))
      const last: number[] = []
      res.cards.forEach((c, k) => {
        const i = retry[k]
        if (c) resolved[i] = toDeckCard(c, entries[i].qty, { foil: entries[i].foil, category: entries[i].category })
        else last.push(i)
      })
      if (last.length) {
        const res2 = await getCardsByIdentifiers(last.map((i) => ({ name: entries[i].name })))
        res2.cards.forEach((c, k) => {
          const i = last[k]
          if (c) resolved[i] = toDeckCard(c, entries[i].qty, { foil: entries[i].foil, category: entries[i].category })
        })
      }
      // 5) alternate names: Universes-Beyond flavor names ("Newfound Adventure" = Farseek) resolve via
      //    /cards/named; foreign printed names (フェイタリズム) via the listed set + number
      for (const i of retry) {
        if (resolved[i]) continue
        const e = entries[i]
        const exact = byNumber.get(i)
        let c: ScryfallCard | undefined = exact && !/^[\x00-\x7f]*$/.test(e.name) ? exact : undefined
        if (!c) c = await getCardByName(e.name).catch(() => undefined)
        if (c && exact && c.oracle_id === exact.oracle_id) c = exact // keep the listed printing
        c ??= exact
        if (c) resolved[i] = toDeckCard(c, e.qty, { foil: e.foil, category: e.category })
      }
    }
  }

  const boards: Record<Board, DeckCard[]> = { commander: [], main: [], side: [], maybe: [], tokens: [] }
  const notFound: string[] = []
  entries.forEach((e, i) => {
    const found = resolved[i]
    if (!found) return void notFound.push(lineText(e))
    // imported cards count as "not looked at yet" (check mark only after choosing a version here)
    const dc: DeckCard = { ...found, chosen: undefined, printSeen: undefined }
    const list = boards[e.board]
    const j = list.findIndex((x) => x.id === dc.id)
    if (j >= 0) list[j] = { ...list[j], qty: list[j].qty + dc.qty }
    else list.push(dc)
  })
  // commanders count once each
  boards.commander = boards.commander.map((c) => ({ ...c, qty: 1 }))

  const draft: DeckDraftResult['draft'] = {
    name: opts.name,
    commanders: boards.commander,
    cards: boards.main,
    side: boards.side,
    maybe: boards.maybe,
    // imported tokens are the player's own (kept); the ones the cards make are added in the editor
    ...(boards.tokens.length ? { tokens: boards.tokens } : {}),
    source: opts.source,
    sourceUrl: opts.sourceUrl,
    description: opts.description,
    tags: opts.tags ?? [],
    coverArt: boards.commander[0]?.art,
    ...(opts.bracket ? { bracket: opts.bracket } : {}),
  }
  return { draft, notFound }
}

/** Resolve names via Scryfall and store a new deck (kept for older callers). */
export async function buildDeck(opts: {
  name: string
  commanders: string[]
  cards: { name: string; qty: number }[]
  source: DeckSource
  sourceUrl?: string
  description?: string
  tags?: string[]
  bracket?: BracketLevel
}): Promise<BuildResult> {
  const entries: BuildEntry[] = [
    ...opts.commanders.map((name) => ({ name, qty: 1, board: 'commander' as Board })),
    ...opts.cards.filter((c) => !opts.commanders.includes(c.name)).map((c) => ({ name: c.name, qty: c.qty, board: 'main' as Board })),
  ]
  return buildDeckFromEntries(entries, opts)
}

/** One click: EDHREC average deck for a commander (optionally a theme or "budget"). */
export async function createDeckFromEdhrec(commanderName: string, variant?: string, variantLabel?: string): Promise<BuildResult> {
  const avg = await getAverageDeck(commanderName, variant)
  const cards = Object.values(avg.cards).flat().map(([name, qty]) => ({ name, qty }))
  const short = (avg.commanders[0] ?? commanderName).split(',')[0].split(' // ')[0]
  return buildDeck({
    name: variantLabel ? `${short} – ${variantLabel}` : `${short} – EDHREC Durchschnitt`,
    commanders: avg.commanders.length ? avg.commanders : [commanderName],
    cards,
    source: 'edhrec',
    sourceUrl: `https://edhrec.com/average-decks/${edhrecSlug(commanderName)}${variant ? `/${variant}` : ''}`,
    tags: variant ? [variantLabel ?? variant] : [],
    description: `Durchschnittsliste von EDHREC${variantLabel ? ` (${variantLabel})` : ''}.`,
    // bracket variants ("optimized" …) say which bracket the list is meant for
    bracket: EDHREC_BRACKETS.find((b) => b.value === variant)?.n as BracketLevel | undefined,
  })
}

export interface ImportOptions {
  name?: string
  preferFavorites?: boolean
  onProgress?: (done: number, total: number) => void
}

function entryFromLine(l: ParsedLine, board: Board): BuildEntry {
  return { name: l.name, qty: l.qty, board, set: l.set, collector: l.collector, foil: l.foil, category: l.category, line: l.raw }
}

/**
 * Import a pasted decklist (Moxfield, Archidekt, Arena, MTGO …) keeping exact printings.
 * Commander comes from a Commander section/tag, else it is guessed (MTGO last block, first card).
 */
export async function importDeckFromText(text: string, nameOrOpts?: string | ImportOptions): Promise<BuildResult> {
  const opts: ImportOptions = typeof nameOrOpts === 'string' ? { name: nameOrOpts } : nameOrOpts ?? {}
  const lines = parseDeckText(text)
  const explicit = lines.filter((l) => l.section === 'commander')
  let commanderNames = explicit.map((l) => l.name.toLowerCase())
  if (!explicit.length && lines.length) {
    // look candidates up by set + number when given – flavor names ("SpongeBob SquarePants" = Jodah,
    // the Unifier) are not found by name
    const candidates = commanderCandidates(lines)
    const lineOf = (n: string) => lines.find((l) => l.name === n)
    const idents: CardIdentifier[] = candidates.map((n) => {
      const l = lineOf(n)
      return l?.set && l.collector ? { set: l.set, collector_number: l.collector } : { name: n }
    })
    const res = await getCardsByIdentifiers(idents).catch(() => undefined)
    let cards = res?.cards ?? []
    if (!cards.some(Boolean)) cards = (await getCardsByNames(candidates)).found.map((c) => c) as (ScryfallCard | undefined)[]
    const pick = candidates.find((n, i) => {
      const c = res?.cards?.[i] ?? cards.find((x) => x && cardNameVariants(x).some((v) => v.toLowerCase() === n.toLowerCase()))
      return !!c && isCommanderEligible(c)
    })
    if (pick) commanderNames = [pick.toLowerCase()]
  }
  const entries: BuildEntry[] = []
  const usedAsCommander = new Set<string>()
  for (const l of lines) {
    const n = l.name.toLowerCase()
    if (l.section === 'commander') entries.push(entryFromLine({ ...l, qty: 1 }, 'commander'))
    else if (!explicit.length && commanderNames.includes(n) && !usedAsCommander.has(n)) {
      usedAsCommander.add(n)
      entries.push(entryFromLine({ ...l, qty: 1 }, 'commander'))
      if (l.qty > 1) entries.push(entryFromLine({ ...l, qty: l.qty - 1 }, 'main'))
    } else entries.push(entryFromLine(l, l.section))
  }
  const first = entries.find((e) => e.board === 'commander')
  return buildDeckFromEntries(entries, {
    name: opts.name || (first ? `${first.name.split(',')[0]}` : 'Importiertes Deck'),
    source: 'import',
    preferFavorites: opts.preferFavorites,
    onProgress: opts.onProgress,
  })
}

const SCRYFALL_SIZE = /^(https:\/\/cards\.scryfall\.io\/)(small|normal|large|png|art_crop|border_crop)(\/)/

/** A Scryfall image URL in another size (other URLs are kept as they are). */
function resized(url: string, size: 'small' | 'large'): string {
  return SCRYFALL_SIZE.test(url) ? url.replace(SCRYFALL_SIZE, `$1${size}$3`) : url
}

/** Engine print (all image sizes) for a deck card / favourite print. */
function printOf(c: Pick<DeckCard, 'id' | 'image' | 'art' | 'backImage'>): CardPrint | undefined {
  if (!c.image) return undefined
  const img = (normal: string, art?: string) => ({ small: resized(normal, 'small'), normal, large: resized(normal, 'large'), artCrop: art ?? normal })
  return { id: c.id, image: img(c.image, c.art), back: c.backImage ? img(c.backImage) : undefined }
}

/**
 * The printing a deck card is played with: the favourite print ("Lieblingsdruck", when
 * "Lieblings-Artworks überall" is on – as everywhere else in the app), else the print in the deck.
 */
export function playPrint(c: DeckCard): CardPrint | undefined {
  const fav = useSettings.getState().favArtEverywhere ? usePrints.getState().preferredFor(c) : undefined
  return printOf(fav ?? c)
}

/** Engine input for a stored deck – every card keeps its printing (favourite print first). */
export function deckToSpec(deck: Deck): DeckSpec {
  const merged = new Map<string, { name: string; qty: number; print?: CardPrint }>()
  for (const c of deck.cards) {
    const print = playPrint(c)
    const k = `${c.name}|${print?.id ?? ''}`
    const e = merged.get(k)
    if (e) e.qty += c.qty
    else merged.set(k, { name: c.name, qty: c.qty, print })
  }
  return {
    name: deck.name,
    commanders: deck.commanders.map((c) => c.name),
    commanderPrints: deck.commanders.map(playPrint),
    cards: [...merged.values()],
    tokenPrints: (deck.tokens ?? []).flatMap((t) => {
      const print = playPrint(t)
      return print ? [{ name: t.name, power: t.power, toughness: t.toughness, print }] : []
    }),
  }
}
