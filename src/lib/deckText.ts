/**
 * Plain-text decklist import/export. Understands the common formats from
 * Moxfield ("Copy for Moxfield", plain text, MTGA, MTGO), Archidekt (incl. categories,
 * `[Commander{top}]` tags, `^colour^` tags), MTG Arena, MTGO and EDHREC:
 *   1 Sol Ring
 *   1x Sol Ring (C21) 263
 *   1 Sol Ring (C21) 263 *F* #Ramp
 *   1x Sol Ring (c21) 263 [Ramp] ^Have,#37d67a^
 *   Commander / Deck / Sideboard / Maybeboard headers (with or without ":" and "(n)")
 *   "// Commander" comments, "*CMDR*" tags, MTGO-style commander block at the end
 */
export interface ParsedLine {
  qty: number
  name: string
  set?: string
  collector?: string
  section: 'commander' | 'main' | 'side' | 'maybe' | 'tokens'
  /** Category header the line appeared under (Archidekt/Moxfield groups) */
  category?: string
  /** Index of the blank-line separated block the line is in */
  block?: number
  /** foil / etched marker (*F*, *E*) */
  foil?: boolean
  /** original line text */
  raw?: string
}

const SECTION_RE: [RegExp, ParsedLine['section'] | 'ignore'][] = [
  [/^(commander|commanders|befehlshaber|commandant|comandante)s?$/, 'commander'],
  [/^(deck|main|mainboard|maindeck|main deck|library|bibliothek|companion|begleiter)$/, 'main'],
  [/^(sideboard|side|sb)$/, 'side'],
  [/^(maybeboard|maybe|considering|vielleicht)$/, 'maybe'],
  [/^(tokens?|token board|tokenboard|spielsteine)$/, 'tokens'],
  [/^(about|name|description)$/, 'ignore'],
]

function sectionOf(header: string): ParsedLine['section'] | 'ignore' | undefined {
  const h = header
    .replace(/^\/\/\s*|^#+\s*/, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/:$/, '')
    .trim()
    .toLowerCase()
  for (const [re, s] of SECTION_RE) if (re.test(h)) return s
  return undefined
}

const TYPE_HEADER = /^(creatures?|instants?|sorcery|sorceries|artifacts?|enchantments?|planeswalkers?|lands?|battles?|kreaturen|spontanzauber|hexereien|artefakte|verzauberungen|länder)\s*(\(\d+\))?:?$/i

const QTY_RE = /^(?:SB:\s*)?(\d+)\s*[xX]?\s+(.+)$/

export function parseDeckText(text: string): ParsedLine[] {
  const rawLines = text.replace(/ /g, ' ').split(/\r?\n/)
  const nonEmpty = rawLines.map((l) => l.trim()).filter(Boolean)
  // When most lines carry quantities, quantity-less lines are headers/categories.
  const withQty = nonEmpty.filter((l) => QTY_RE.test(l)).length
  const qtyMode = nonEmpty.length > 0 && withQty / nonEmpty.length >= 0.5

  const out: ParsedLine[] = []
  let section: ParsedLine['section'] = 'main'
  let category: string | undefined
  let block = 0
  let lastWasBlank = false
  for (const raw of rawLines) {
    let line = raw.trim()
    if (!line) {
      if (!lastWasBlank && out.length) block++
      lastWasBlank = true
      continue
    }
    lastWasBlank = false
    if (/^(about|name|description)\s/i.test(line)) continue

    const sec = sectionOf(line)
    if (sec && !QTY_RE.test(line)) {
      if (sec !== 'ignore') section = sec
      category = undefined
      continue
    }
    if (line.startsWith('//') || (line.startsWith('#') && !QTY_RE.test(line))) {
      category = line.replace(/^\/\/\s*|^#+\s*/, '').trim() || undefined
      continue
    }
    if (!QTY_RE.test(line) && (qtyMode || /\(\d+\)\s*:?$/.test(line) || TYPE_HEADER.test(line))) {
      // Archidekt/Moxfield category header like "Ramp" or "Creature (25)"
      category = line.replace(/\s*\(\d+\)\s*:?$/, '').replace(/:$/, '').trim()
      // A category after the commander block starts the main deck again (Archidekt).
      if (section === 'commander') section = 'main'
      continue
    }

    let lineSection = section
    if (/\*CMDR\*|\[[^\]]*commander[^\]]*\]/i.test(line)) lineSection = 'commander'
    if (/\[[^\]]*maybeboard[^\]]*\]/i.test(line)) lineSection = 'maybe'
    if (/\[[^\]]*sideboard[^\]]*\]/i.test(line)) lineSection = 'side'
    if (/\[[^\]]*tokens?\b[^\]]*\]/i.test(line)) lineSection = 'tokens'
    if (/^SB:/i.test(line)) lineSection = 'side'
    const bracket = line.match(/\[([^\]{]+)(?:\{[^}]*\})?\]/)
    const lineCategory = bracket && !/commander|maybeboard|sideboard/i.test(bracket[1]) ? bracket[1].split(',')[0].trim() : category

    // foil / etched: *F*, *E*, (F) – or a bare F / E after "(SET) number" (ManaBox, Deckbox …)
    const bareFoil = /\([A-Za-z0-9]{2,6}\)\s*[\w★-]+\s+[FE]\s*$/.test(line)
    const foil = bareFoil || /\*F\*|\*E\*|\(F\)\s*$/i.test(line)
    if (bareFoil) line = line.replace(/\s+[FE]\s*$/, '')
    const rawLine = line
    line = line
      .replace(/\*CMDR\*|\*F\*|\*E\*|\*A\*/gi, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\^[^^]*\^/g, '')
      .replace(/\s+#\S.*$/, '')
      .trim()
    const m = line.match(QTY_RE)
    let qty = 1
    let rest = line
    if (m) {
      qty = Number(m[1])
      rest = m[2]
    }
    let set: string | undefined
    let collector: string | undefined
    const sm = rest.match(/^(.*?)\s+\(([A-Za-z0-9]{2,6})\)\s*([\w★-]+)?\s*$/)
    if (sm) {
      rest = sm[1]
      set = sm[2].toLowerCase()
      collector = sm[3]
    }
    const name = rest.replace(/\s*\/\/?\s*/g, ' // ').replace(/\s{2,}/g, ' ').trim()
    if (!name || qty <= 0) continue
    out.push({ qty, name, set, collector, section: lineSection, category: lineCategory, block, foil: foil || undefined, raw: rawLine })
  }
  return out
}

/**
 * Commander candidates when the list has no explicit commander section:
 * MTGO-style lists put the commander(s) in a small last block; others list it first.
 */
export function commanderCandidates(lines: ParsedLine[]): string[] {
  if (lines.some((l) => l.section === 'commander')) return lines.filter((l) => l.section === 'commander').map((l) => l.name)
  const main = lines.filter((l) => l.section === 'main' || l.section === 'side')
  if (!main.length) return []
  const lastBlock = Math.max(...main.map((l) => l.block ?? 0))
  const tail = main.filter((l) => (l.block ?? 0) === lastBlock)
  const out: string[] = []
  if (lastBlock > 0 && tail.length <= 2 && tail.every((l) => l.qty === 1)) out.push(...tail.map((l) => l.name))
  const side = lines.filter((l) => l.section === 'side')
  if (side.length && side.length <= 2) out.push(...side.map((l) => l.name))
  out.push(main[0].name)
  return [...new Set(out)]
}

export function exportDeckText(commanders: string[], cards: { name: string; qty: number }[], format: 'moxfield' | 'arena' = 'moxfield'): string {
  if (format === 'arena') {
    return ['Commander', ...commanders.map((c) => `1 ${c}`), '', 'Deck', ...cards.map((c) => `${c.qty} ${c.name}`)].join('\n')
  }
  return [...commanders.map((c) => `1 ${c} *CMDR*`), ...cards.map((c) => `${c.qty} ${c.name}`)].join('\n')
}

// ------------------------------------------------------------------ deck URLs

export type DeckSite = 'moxfield' | 'archidekt' | 'edhrec' | 'tappedout' | 'deckstats' | 'mtggoldfish' | 'aetherhub' | 'scryfall' | 'other'

export interface DeckUrlInfo {
  site: DeckSite
  url: string
  label: string
  /** EDHREC average-deck URLs can be imported directly */
  edhrec?: { slug: string; variant?: string }
  /** How to get the list as text on that site */
  steps: string[]
}

const SITE_STEPS: Record<DeckSite, { label: string; steps: string[] }> = {
  moxfield: {
    label: 'Moxfield',
    steps: ['Öffne das Deck auf Moxfield.', 'Klicke oben auf „Mehr“ (More) → „Exportieren“ (Export).', 'Wähle „Copy for Moxfield“ oder „Copy Plain Text“ und füge die Liste hier ein.'],
  },
  archidekt: {
    label: 'Archidekt',
    steps: ['Öffne das Deck auf Archidekt.', 'Klicke auf „Export“ (im Menü über der Deckliste).', 'Kopiere den Text (Format „Text“ oder „Moxfield“) und füge ihn hier ein.'],
  },
  tappedout: { label: 'TappedOut', steps: ['Öffne das Deck auf TappedOut.', 'Wähle „Export“ → „Text“ (bzw. „MTGO“).', 'Kopiere die Liste und füge sie hier ein.'] },
  deckstats: { label: 'Deckstats', steps: ['Öffne das Deck auf Deckstats.', 'Klicke auf „Export“ → „Plain text“.', 'Kopiere die Liste und füge sie hier ein.'] },
  mtggoldfish: { label: 'MTGGoldfish', steps: ['Öffne das Deck auf MTGGoldfish.', 'Klicke auf „Text“ bzw. „Copy to Clipboard“.', 'Füge die Liste hier ein.'] },
  aetherhub: { label: 'AetherHub', steps: ['Öffne das Deck auf AetherHub.', 'Klicke auf „Export“ → „Copy as Text“.', 'Füge die Liste hier ein.'] },
  scryfall: { label: 'Scryfall', steps: ['Öffne das Deck auf Scryfall.', 'Klicke auf „Export“ → „Text“.', 'Füge die Liste hier ein.'] },
  edhrec: { label: 'EDHREC', steps: ['EDHREC-Durchschnittsdecks können direkt importiert werden.'] },
  other: { label: 'Webseite', steps: ['Öffne das Deck auf der Seite.', 'Suche nach „Export“ und kopiere die Liste als Text.', 'Füge sie hier ein.'] },
}

/** Detects a pasted deck URL (instead of a list). */
export function detectDeckUrl(text: string): DeckUrlInfo | null {
  const t = text.trim()
  if (!/^https?:\/\/\S+$/i.test(t) && !/^(www\.)?[a-z0-9-]+\.[a-z]{2,}\/\S*$/i.test(t)) return null
  let u: URL
  try {
    u = new URL(/^https?:/i.test(t) ? t : `https://${t}`)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^www\./, '')
  let site: DeckSite = 'other'
  if (host.endsWith('moxfield.com')) site = 'moxfield'
  else if (host.endsWith('archidekt.com')) site = 'archidekt'
  else if (host.endsWith('edhrec.com')) site = 'edhrec'
  else if (host.endsWith('tappedout.net')) site = 'tappedout'
  else if (host.endsWith('deckstats.net')) site = 'deckstats'
  else if (host.endsWith('mtggoldfish.com')) site = 'mtggoldfish'
  else if (host.endsWith('aetherhub.com')) site = 'aetherhub'
  else if (host.endsWith('scryfall.com')) site = 'scryfall'
  const info: DeckUrlInfo = { site, url: u.toString(), label: SITE_STEPS[site].label, steps: SITE_STEPS[site].steps }
  if (site === 'edhrec') {
    const m = u.pathname.match(/^\/(?:average-decks|commanders)\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?/)
    if (m) info.edhrec = { slug: m[1], variant: m[2] }
    else info.steps = SITE_STEPS.other.steps
  }
  return info
}

// ------------------------------------------------------------------ export with printings

interface ExportCard {
  name: string
  qty: number
  set?: string
  collector?: string
  foil?: boolean
}

export type ExportFormat = 'moxfield' | 'arena' | 'plain'

/**
 * Export keeping exact printings:
 *  - moxfield: `1 Sol Ring (C21) 263 *F*` with Commander / SIDEBOARD / MAYBEBOARD sections
 *  - arena:    `Commander` / `Deck` sections with `(SET) number`
 *  - plain:    `1 Sol Ring` (names only)
 */
export function exportDeck(deck: { commanders: ExportCard[]; cards: ExportCard[]; side?: ExportCard[]; maybe?: ExportCard[] }, format: ExportFormat = 'moxfield'): string {
  const line = (c: ExportCard) =>
    format === 'plain' || !c.set ? `${c.qty} ${c.name}` : `${c.qty} ${c.name} (${c.set.toUpperCase()}) ${c.collector ?? ''}`.trim() + (format === 'moxfield' && c.foil ? ' *F*' : '')
  const parts: string[] = []
  if (format === 'arena') {
    if (deck.commanders.length) parts.push('Commander', ...deck.commanders.map(line), '')
    parts.push('Deck', ...deck.cards.map(line))
    if (deck.side?.length) parts.push('', 'Sideboard', ...deck.side.map(line))
    return parts.join('\n')
  }
  if (deck.commanders.length) parts.push('Commander', ...deck.commanders.map(line), '')
  if (format === 'moxfield') parts.push('Deck')
  parts.push(...deck.cards.map(line))
  if (deck.side?.length) parts.push('', 'SIDEBOARD:', ...deck.side.map(line))
  if (deck.maybe?.length) parts.push('', 'MAYBEBOARD:', ...deck.maybe.map(line))
  return parts.join('\n')
}
