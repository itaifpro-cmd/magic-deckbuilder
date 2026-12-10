/**
 * Outbound links to the usual MTG sites for a card, commander or decklist.
 * Scryfall's own `related_uris` / `purchase_uris` are preferred when present (exact pages).
 * For sites without a stable public URL scheme (Moxfield, Archidekt deck search) we use a
 * site-restricted web search so the link always works.
 */
import { edhrecSlug } from './edhrec'
import type { ScryfallCard } from './scryfall'

export interface ExternalLink {
  id: string
  label: string
  url: string
  /** short description for tooltips */
  hint?: string
  group: 'info' | 'decks' | 'buy'
}

const enc = encodeURIComponent

function siteSearch(site: string, q: string) {
  return `https://duckduckgo.com/?q=${enc(`site:${site} "${q}"`)}`
}

type CardLinkInput = Pick<ScryfallCard, 'name'> & Partial<Pick<ScryfallCard, 'scryfall_uri' | 'related_uris' | 'purchase_uris' | 'id'>>

export function cardLinks(card: CardLinkInput, opts: { commander?: boolean } = {}): ExternalLink[] {
  const name = card.name.split(' // ')[0]
  const slug = edhrecSlug(card.name)
  const links: ExternalLink[] = [
    {
      id: 'scryfall',
      label: 'Scryfall',
      url: card.scryfall_uri ?? `https://scryfall.com/search?q=${enc(`!"${name}"`)}`,
      hint: 'Kartendetails, Regeln, alle Drucke',
      group: 'info',
    },
    {
      id: 'edhrec',
      label: 'EDHREC',
      url: opts.commander ? `https://edhrec.com/commanders/${slug}` : card.related_uris?.edhrec ?? `https://edhrec.com/cards/${slug}`,
      hint: opts.commander ? 'Commander-Statistiken & Durchschnittsdecks' : 'In welchen Decks die Karte gespielt wird',
      group: 'info',
    },
  ]
  if (card.related_uris?.gatherer) links.push({ id: 'gatherer', label: 'Gatherer', url: card.related_uris.gatherer, hint: 'Offizielle Wizards-Datenbank', group: 'info' })
  links.push({ id: 'spellbook', label: 'Commander Spellbook', url: `https://commanderspellbook.com/search/?q=${enc(`card:"${name}"`)}`, hint: 'Combos mit dieser Karte', group: 'info' })
  links.push(
    { id: 'moxfield', label: 'Moxfield', url: siteSearch('moxfield.com', name), hint: opts.commander ? 'Decklisten auf Moxfield' : 'Decks mit dieser Karte auf Moxfield', group: 'decks' },
    { id: 'archidekt', label: 'Archidekt', url: siteSearch('archidekt.com', name), hint: 'Decklisten auf Archidekt', group: 'decks' },
    { id: 'goldfish', label: 'MTGGoldfish', url: `https://www.mtggoldfish.com/q?query_string=${enc(name)}`, hint: 'Preise & Decks', group: 'decks' },
  )
  if (opts.commander) {
    links.push({ id: 'edhrec-decks', label: 'EDHREC Decks', url: `https://edhrec.com/decks/${slug}`, hint: 'Tausende echte Decklisten', group: 'decks' })
  }
  links.push(
    {
      id: 'cardmarket',
      label: 'Cardmarket',
      url: card.purchase_uris?.cardmarket ?? `https://www.cardmarket.com/de/Magic/Products/Search?searchString=${enc(name)}`,
      hint: 'Kaufen (EU)',
      group: 'buy',
    },
    {
      id: 'tcgplayer',
      label: 'TCGplayer',
      url: card.purchase_uris?.tcgplayer ?? `https://www.tcgplayer.com/search/magic/product?q=${enc(name)}`,
      hint: 'Kaufen (US)',
      group: 'buy',
    },
    {
      id: 'cardkingdom',
      label: 'Card Kingdom',
      url: `https://www.cardkingdom.com/catalog/search?search=header&filter%5Bname%5D=${enc(name)}`,
      hint: 'Kaufen (US)',
      group: 'buy',
    },
  )
  return links
}

/** Links for a deck: its source (e.g. EDHREC average deck) plus where to find similar lists. */
export function deckLinks(deck: { commanders: { name: string }[]; sourceUrl?: string; source?: string }): ExternalLink[] {
  const cmd = deck.commanders[0]?.name
  const links: ExternalLink[] = []
  if (deck.sourceUrl) links.push({ id: 'source', label: deck.source === 'edhrec' ? 'Quelle: EDHREC' : 'Quelle', url: deck.sourceUrl, hint: 'Originale Liste', group: 'info' })
  if (cmd) {
    const slug = edhrecSlug(cmd)
    links.push(
      { id: 'edhrec', label: 'EDHREC', url: `https://edhrec.com/commanders/${slug}`, hint: 'Statistiken zum Commander', group: 'info' },
      { id: 'edhrec-avg', label: 'EDHREC Durchschnittsdeck', url: `https://edhrec.com/average-decks/${slug}`, group: 'decks' },
      { id: 'edhrec-decks', label: 'EDHREC Decklisten', url: `https://edhrec.com/decks/${slug}`, group: 'decks' },
      { id: 'moxfield', label: 'Moxfield', url: siteSearch('moxfield.com/decks', cmd), hint: 'Decklisten auf Moxfield', group: 'decks' },
      { id: 'archidekt', label: 'Archidekt', url: siteSearch('archidekt.com/decks', cmd), hint: 'Decklisten auf Archidekt', group: 'decks' },
      { id: 'spellbook', label: 'Combos (Commander Spellbook)', url: `https://commanderspellbook.com/search/?q=${enc(`commander:"${cmd}"`)}`, group: 'info' },
    )
  }
  return links
}

export function setLinks(code: string, name: string): ExternalLink[] {
  return [
    { id: 'scryfall', label: 'Scryfall', url: `https://scryfall.com/sets/${code}`, group: 'info' },
    { id: 'edhrec', label: 'EDHREC', url: `https://edhrec.com/sets/${code}`, group: 'info' },
    { id: 'wotc', label: 'Wizards', url: `https://magic.wizards.com/de/search?search=${enc(name)}`, group: 'info' },
  ]
}
