/**
 * "Für dich" – a taste profile built from ALL saved decks, and commander matches scored against it.
 *
 * Data: EDHREC commander pages (json.edhrec.com, CORS *, ~35 KB each) for every deck commander and
 * for every candidate. Nothing leaves the browser except those public page requests.
 *
 * Signals per candidate (all 0..1, combined into a match %):
 *  - similar   EDHREC "similar commanders" of your commanders. Summed over decks, so a commander
 *              that several of your decks point to beats one that only one deck points to.
 *  - themes    cosine similarity of the candidate's theme mix (EDHREC tag counts) with your
 *              profile (theme mix of all your commanders, weighted by deck).
 *  - franchise the franchise of the candidate (Final Fantasy, Marvel, Innistrad …) compared with
 *              the franchises of your decks (commander + printings you chose for the cards). Popular
 *              commanders of your strongest franchises are added as candidates.
 *  - mutual    the candidate's own "similar" list names one of your commanders.
 *  - colours   overlap with the colours you play (small weight; separate "discovery" row instead).
 */
import { EDHREC_THEMES, getCommanderList, getCommanderPage, type EdhrecCommanderPage } from '@/lib/edhrec'
import { franchiseForSet, franchiseQuery, getFranchise } from '@/lib/franchises'
import { getCardsByIds, searchCards } from '@/lib/scryfall'
import type { Deck } from '@/store/decks'
import { favPrintIds, isChosenPrint } from '@/store/prints'

export const TASTE_VERSION = 4
const BASIC = /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i
const MAX_DECKS = 12
const MAX_CANDIDATES = 22
/** EDHREC uses front-face names; decks may store "Front // Back" */
const norm = (name: string) => name.split(' // ')[0].trim().toLowerCase()
const COLOR_NAME: Record<string, string> = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün' }

export interface TasteTheme {
  slug: string
  label: string
  /** share of the whole profile, 0..1 */
  share: number
  decks: string[]
}

export interface TasteDeckInfo {
  id: string
  name: string
  commander: string
  colors: string[]
  weight: number
  /** EDHREC page found */
  found: boolean
}

export interface TasteFranchise {
  id: string
  name: string
  /** share of the whole profile, 0..1 */
  share: number
  decks: string[]
}

export interface TasteProfile {
  decks: TasteDeckInfo[]
  themes: TasteTheme[]
  /** franchises of your decks (commander + chosen printings) */
  franchises: TasteFranchise[]
  /** share of decks per colour (0..1) */
  colors: Record<string, number>
}

export interface CommanderMatch {
  name: string
  id?: string
  colors: string[]
  /** 1..99 */
  percent: number
  score: number
  parts: { similar: number; themes: number; franchise: number; mutual: number; colors: number }
  /** your decks whose commander lists this one as similar */
  via: { deckId: string; deck: string; commander: string; rank: number }[]
  /** your commanders that this one lists as similar */
  mutual: string[]
  themes: string[]
  /** franchise of the commander, when it is one of yours */
  franchise?: string
  newColors: string[]
  numDecks?: number
  reasons: string[]
  /** true when only the quick first pass was available (no candidate page) */
  rough?: boolean
}

export interface DeckSuggestion {
  deck: Deck
  cards: { id?: string; name: string; inclusion?: number; synergy?: number }[]
}

export interface TasteResult {
  version: number
  key: string
  at: number
  profile: TasteProfile
  matches: CommanderMatch[]
  /** same play style, colours you haven't played yet */
  discovery: CommanderMatch[]
  perDeck: { deckId: string; cards: DeckSuggestion['cards'] }[]
  refined: boolean
}

export type TasteProgress = { step: string; done?: number; total?: number }

/** Stable key: changes when decks, commanders or card counts change. */
export function tasteKey(decks: Deck[]): string {
  return decks
    .filter((d) => d.commanders.length)
    .map((d) => `${d.id}:${d.commanders.map((c) => c.name).join('+')}:${d.cards.length}`)
    .sort()
    .join('|')
}

const themeLabel = (slug: string, fallback: string) => EDHREC_THEMES.find((t) => t.slug === slug)?.label ?? fallback

/** Top theme shares of one commander page (tags sorted by deck count, top 8, normalised). */
function themeMix(page: EdhrecCommanderPage): Map<string, { share: number; label: string }> {
  const top = [...page.tags].filter((t) => t.count > 0).sort((a, b) => b.count - a.count).slice(0, 8)
  const sum = top.reduce((s, t) => s + t.count, 0) || 1
  return new Map(top.map((t) => [t.slug, { share: t.count / sum, label: themeLabel(t.slug, t.value) }]))
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0
  let na = 0
  let nb = 0
  for (const [k, v] of a) {
    na += v * v
    const w = b.get(k)
    if (w) dot += v * w
  }
  for (const v of b.values()) nb += v * v
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      try {
        out[i] = { status: 'fulfilled', value: await fn(items[i], i) }
      } catch (reason) {
        out[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** EDHREC page of a deck's commander(s): partner pair page first, then the first commander alone. */
async function deckCommanderPage(deck: Deck): Promise<EdhrecCommanderPage> {
  const names = deck.commanders.map((c) => c.name)
  if (names.length > 1) {
    try {
      return await getCommanderPage(names.join(' '))
    } catch {
      /* no pair page */
    }
  }
  return getCommanderPage(names[0])
}

/**
 * Builds the profile and the matches. `onPartial` receives a quick first result (similar lists +
 * profile only) before the candidate pages are loaded.
 */
export async function computeTaste(allDecks: Deck[], opts: { onProgress?: (p: TasteProgress) => void; onPartial?: (r: TasteResult) => void } = {}): Promise<TasteResult> {
  const { onProgress, onPartial } = opts
  const key = tasteKey(allDecks)
  const decks = allDecks
    .filter((d) => d.commanders.length)
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.updatedAt - a.updatedAt)
    .slice(0, MAX_DECKS)
  const ownCommanders = new Set(allDecks.flatMap((d) => d.commanders.map((c) => norm(c.name))))

  // ---------------------------------------------------------------- 1. your decks
  onProgress?.({ step: 'Lese deine Decks bei EDHREC …', done: 0, total: decks.length })
  let doneDecks = 0
  const deckPages = await mapLimit(decks, 6, async (d) => {
    const p = await deckCommanderPage(d)
    onProgress?.({ step: 'Lese deine Decks bei EDHREC …', done: ++doneDecks, total: decks.length })
    return p
  })

  const infos: TasteDeckInfo[] = decks.map((d, i) => {
    const size = d.cards.reduce((s, c) => s + c.qty, 0)
    const recency = Math.max(0.6, 1 - i * 0.05)
    const weight = recency * (size >= 60 ? 1 : 0.75) * (d.favorite ? 1.2 : 1)
    const colors = [...new Set(d.commanders.flatMap((c) => c.colorIdentity))]
    return { id: d.id, name: d.name, commander: d.commanders.map((c) => c.name).join(' & '), colors, weight, found: deckPages[i].status === 'fulfilled' }
  })

  // theme profile
  const themeW = new Map<string, { w: number; label: string; decks: Set<string> }>()
  decks.forEach((d, i) => {
    const r = deckPages[i]
    if (r.status !== 'fulfilled') return
    for (const [slug, t] of themeMix(r.value)) {
      const e = themeW.get(slug) ?? { w: 0, label: t.label, decks: new Set<string>() }
      e.w += t.share * infos[i].weight
      if (t.share >= 0.12) e.decks.add(d.name)
      themeW.set(slug, e)
    }
  })
  const themeSum = [...themeW.values()].reduce((s, t) => s + t.w, 0) || 1
  const themes: TasteTheme[] = [...themeW.entries()]
    .map(([slug, t]) => ({ slug, label: t.label, share: t.w / themeSum, decks: [...t.decks] }))
    .sort((a, b) => b.share - a.share)
  const userThemes = new Map(themes.map((t) => [t.slug, t.share]))

  // colours
  const colorW: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 }
  const wSum = infos.reduce((s, d) => s + d.weight, 0) || 1
  for (const d of infos) for (const c of d.colors) colorW[c] += d.weight / wSum

  // franchises: commander printing counts strongly, printings you picked yourself (incl. basics) too –
  // automatic default prints (newest printing on import) say nothing about taste
  const frW = new Map<string, { w: number; decks: Set<string> }>()
  const favIds = favPrintIds()
  decks.forEach((d, i) => {
    const counts = new Map<string, number>()
    let total = 0
    for (const c of d.cards) {
      total += c.qty
      if (!isChosenPrint(c, d.source, favIds)) continue
      const f = franchiseForSet(c.set, undefined, c.collector)
      if (f) counts.set(f.id, (counts.get(f.id) ?? 0) + c.qty)
    }
    for (const c of d.commanders) {
      const f = franchiseForSet(c.set, undefined, c.collector)
      if (f) counts.set(f.id, (counts.get(f.id) ?? 0) + Math.max(10, total * 0.25))
    }
    for (const [id, n] of counts) {
      const share = Math.min(1, (n / Math.max(1, total)) * 2)
      if (share < 0.1) continue
      const e = frW.get(id) ?? { w: 0, decks: new Set<string>() }
      e.w += share * infos[i].weight
      e.decks.add(d.name)
      frW.set(id, e)
    }
  })
  const franchises: TasteFranchise[] = [...frW.entries()]
    .map(([id, f]) => ({ id, name: getFranchise(id)?.name ?? id, share: Math.min(1, f.w / wSum), decks: [...f.decks] }))
    .sort((a, b) => b.share - a.share)
  const userFr = new Map(franchises.map((f) => [f.id, f.share]))
  const maxFr = Math.max(0, ...franchises.map((f) => f.share))

  const profile: TasteProfile = { decks: infos, themes: themes.slice(0, 10), franchises: franchises.slice(0, 6), colors: colorW }

  // missing high-synergy cards for the three most recently edited decks (same pages, no extra requests)
  const perDeck: TasteResult['perDeck'] = []
  decks
    .map((d, i) => ({ d, r: deckPages[i] }))
    .sort((a, b) => b.d.updatedAt - a.d.updatedAt)
    .slice(0, 3)
    .forEach(({ d, r }) => {
      if (r.status !== 'fulfilled') return
      const inDeck = new Set([...d.cards, ...d.commanders].map((c) => norm(c.name)))
      const seen = new Set<string>()
      const cards = r.value.cardlists
        .flatMap((l) => l.cardviews)
        .filter((c) => !BASIC.test(c.name) && !inDeck.has(norm(c.name)) && !seen.has(c.name) && seen.add(c.name))
        .map((c) => ({ id: c.id, name: c.name, synergy: c.synergy, inclusion: c.potential_decks ? Math.round((100 * (c.num_decks ?? 0)) / c.potential_decks) : undefined }))
        .filter((c) => (c.inclusion ?? 0) >= 4 && (c.synergy ?? 0) > 0.03)
        .sort((a, b) => (b.synergy ?? 0) * 0.7 + (b.inclusion ?? 0) / 300 - ((a.synergy ?? 0) * 0.7 + (a.inclusion ?? 0) / 300))
        .slice(0, 12)
      if (cards.length) perDeck.push({ deckId: d.id, cards })
    })

  // ---------------------------------------------------------------- 2. candidates
  onProgress?.({ step: 'Sammle Kandidaten …' })
  interface Cand {
    name: string
    id?: string
    sim: number
    via: CommanderMatch['via']
    seed: number
    seedThemes: Set<string>
    /** franchise id, when known */
    franchise?: string
    frSeed: number
    numDecks?: number
  }
  const cands = new Map<string, Cand>()
  const cand = (name: string) => {
    let c = cands.get(name)
    if (!c) {
      c = { name, sim: 0, via: [], seed: 0, seedThemes: new Set(), frSeed: 0 }
      cands.set(name, c)
    }
    return c
  }
  decks.forEach((d, i) => {
    const r = deckPages[i]
    if (r.status !== 'fulfilled') return
    r.value.similar.forEach((name, j) => {
      if (ownCommanders.has(norm(name))) return
      const c = cand(name)
      c.sim += infos[i].weight * (1 - j / 12)
      c.via.push({ deckId: d.id, deck: d.name, commander: infos[i].commander, rank: j + 1 })
    })
  })
  // top commanders of your three strongest themes (finds matches that no single deck points to)
  const seedThemes = themes.filter((t) => EDHREC_THEMES.some((x) => x.slug === t.slug)).slice(0, 3)
  const seedLists = await Promise.allSettled(seedThemes.map((t) => getCommanderList({ theme: t.slug })))
  seedLists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return
    r.value.slice(0, 15).forEach((c, j) => {
      if (ownCommanders.has(norm(c.name))) return
      const x = cand(c.name)
      x.id ??= c.id
      x.numDecks = Math.max(x.numDecks ?? 0, c.numDecks)
      x.seed += seedThemes[i].share * (1 - j / 20)
      x.seedThemes.add(seedThemes[i].label)
    })
  })

  // popular commanders of your strongest franchises
  const seedFr = franchises.filter((f) => f.share >= 0.08).slice(0, 2)
  const frLists = await Promise.allSettled(
    seedFr.map((f) => searchCards(`is:commander legal:commander game:paper ${franchiseQuery(getFranchise(f.id)!)}`, { order: 'edhrec', unique: 'cards' })),
  )
  frLists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return
    r.value.data.slice(0, 10).forEach((card, j) => {
      if (ownCommanders.has(norm(card.name))) return
      const x = cand(card.name)
      x.id ??= card.id
      x.franchise = seedFr[i].id
      x.frSeed += seedFr[i].share * (1 - j / 14)
    })
  })

  const multi = (c: Cand) => c.sim * (1 + 0.45 * (new Set(c.via.map((v) => v.deckId)).size - 1))
  const maxSim = Math.max(0.0001, ...[...cands.values()].map(multi))
  const prelim = (c: Cand) => multi(c) / maxSim + c.seed * 1.5 + c.frSeed
  const ranked = [...cands.values()].sort((a, b) => prelim(b) - prelim(a))
  const byFr = ranked.filter((c) => !c.via.length && c.frSeed > 0).slice(0, seedFr.length ? 6 : 0)
  const bySim = ranked.filter((c) => c.via.length).slice(0, MAX_CANDIDATES - 6 - Math.min(3, byFr.length))
  const bySeed = ranked.filter((c) => !c.via.length && !byFr.includes(c)).slice(0, 6)
  const chosen = [...bySim, ...bySeed, ...byFr]

  const roughMatch = (c: Cand): CommanderMatch => {
    const similar = multi(c) / maxSim
    const score = 0.6 * similar + 0.4 * Math.min(1, c.seed * 3 + c.frSeed * 2)
    return {
      name: c.name,
      id: c.id,
      colors: [],
      percent: toPercent(score * 0.7),
      score,
      parts: { similar, themes: 0, franchise: c.franchise ? 1 : 0, mutual: 0, colors: 0 },
      via: dedupeVia(c.via),
      mutual: [],
      themes: [...c.seedThemes],
      franchise: c.franchise ? getFranchise(c.franchise)?.name : undefined,
      newColors: [],
      numDecks: c.numDecks,
      reasons: reasonsFor(dedupeVia(c.via), [...c.seedThemes], c.franchise ? getFranchise(c.franchise)?.name : undefined, [], []),
      rough: true,
    }
  }
  const base = { version: TASTE_VERSION, key, at: Date.now(), profile, perDeck }
  onPartial?.({ ...base, matches: chosen.map(roughMatch).sort((a, b) => b.score - a.score).slice(0, 12), discovery: [], refined: false })

  // ---------------------------------------------------------------- 3. refine with candidate pages
  let doneC = 0
  onProgress?.({ step: 'Vergleiche Commander mit deinem Profil …', done: 0, total: chosen.length })
  const candPages = await mapLimit(chosen, 6, async (c) => {
    const p = await getCommanderPage(c.name)
    onProgress?.({ step: 'Vergleiche Commander mit deinem Profil …', done: ++doneC, total: chosen.length })
    return p
  })

  // franchise of every candidate (printing EDHREC uses) – one Scryfall request
  const frOf = new Map<string, string>()
  const unknown = chosen.map((c, i) => (c.franchise ? undefined : (candPages[i].status === 'fulfilled' ? (candPages[i] as PromiseFulfilledResult<EdhrecCommanderPage>).value.cardId : undefined) ?? c.id))
  if (franchises.length) {
    const ids = unknown.filter((x): x is string => !!x)
    const cards = ids.length ? await getCardsByIds(ids).catch(() => []) : []
    for (const card of cards) {
      const f = franchiseForSet(card.set, undefined, card.collector_number)
      if (f) frOf.set(card.id, f.id)
    }
  }

  const maxNum = Math.max(1, ...candPages.map((r) => (r.status === 'fulfilled' ? (r.value.numDecks ?? 0) : 0)))
  const scored: CommanderMatch[] = chosen.map((c, i) => {
    const r = candPages[i]
    if (r.status !== 'fulfilled') return roughMatch(c)
    const page = r.value
    const similar = multi(c) / maxSim

    const mix = themeMix(page)
    const candThemes = new Map([...mix].map(([k, v]) => [k, v.share]))
    const themesScore = cosine(userThemes, candThemes)
    const shared = [...mix.entries()]
      .filter(([slug, v]) => v.share >= 0.08 && (userThemes.get(slug) ?? 0) >= 0.05)
      .sort((a, b) => b[1].share * (userThemes.get(b[0]) ?? 0) - a[1].share * (userThemes.get(a[0]) ?? 0))
      .map(([, v]) => v.label)
      .slice(0, 3)

    const frId = c.franchise ?? (unknown[i] ? frOf.get(unknown[i]!) : undefined)
    const franchise = frId && maxFr ? (userFr.get(frId) ?? 0) / maxFr : 0

    const mutual = page.similar.filter((n) => ownCommanders.has(norm(n)))
    const colors = page.colorIdentity ?? []
    const colorFit = colors.length ? colors.reduce((s, x) => s + (colorW[x] ?? 0), 0) / colors.length : 0.5
    const newColors = colors.filter((x) => (colorW[x] ?? 0) === 0)
    const pop = Math.log10(1 + (page.numDecks ?? 0)) / Math.log10(1 + maxNum)

    // without franchise decks the franchise weight goes to similarity and themes
    const score = franchises.length
      ? 0.34 * similar + 0.32 * themesScore + 0.16 * franchise + 0.09 * (mutual.length ? 1 : 0) + 0.06 * colorFit + 0.03 * pop
      : 0.42 * similar + 0.4 * themesScore + 0.09 * (mutual.length ? 1 : 0) + 0.06 * colorFit + 0.03 * pop
    const via = dedupeVia(c.via)
    return {
      name: c.name,
      id: page.cardId ?? c.id,
      colors,
      percent: toPercent(score),
      score,
      parts: { similar, themes: themesScore, franchise, mutual: mutual.length ? 1 : 0, colors: colorFit },
      via,
      mutual,
      themes: shared,
      franchise: franchise > 0 && frId ? getFranchise(frId)?.name : undefined,
      newColors,
      numDecks: page.numDecks,
      reasons: reasonsFor(via, shared, franchise > 0 && frId ? getFranchise(frId)?.name : undefined, mutual, newColors),
    }
  })

  const matches = [...scored].sort((a, b) => b.score - a.score)
  const top = matches.slice(0, 12)
  const inTop = new Set(top.map((m) => m.name))
  const discovery = scored
    .filter((m) => !m.rough && m.newColors.length && !inTop.has(m.name) && m.parts.themes >= 0.35)
    .sort((a, b) => 0.6 * b.parts.themes + 0.4 * b.parts.similar - (0.6 * a.parts.themes + 0.4 * a.parts.similar))
    .slice(0, 8)
  return { ...base, at: Date.now(), matches: top, discovery, refined: true }
}

function dedupeVia(via: CommanderMatch['via']) {
  const best = new Map<string, CommanderMatch['via'][number]>()
  for (const v of via) if (!best.has(v.deckId) || best.get(v.deckId)!.rank > v.rank) best.set(v.deckId, v)
  return [...best.values()].sort((a, b) => a.rank - b.rank)
}

/** score 0..1 → 1..99 */
function toPercent(score: number) {
  return Math.max(1, Math.min(99, Math.round(100 * score)))
}

const short = (name: string) => name.split(/,| & /)[0]

function reasonsFor(via: CommanderMatch['via'], themes: string[], franchise: string | undefined, mutual: string[], newColors: string[]): string[] {
  const out: string[] = []
  if (via.length >= 2) out.push(`Ähnlich zu ${via.length} deiner Commander: ${via.slice(0, 3).map((v) => short(v.commander)).join(', ')}${via.length > 3 ? ' …' : ''}`)
  else if (via.length === 1) out.push(`Ähnlich zu ${short(via[0].commander)} (Platz ${via[0].rank} bei EDHREC)`)
  if (themes.length) out.push(`Gleiche Themen: ${themes.join(', ')}`)
  if (franchise) out.push(`Aus deinem Franchise: ${franchise}`)
  if (mutual.length && !via.some((v) => mutual.some((m) => v.commander.includes(m)))) out.push(`EDHREC nennt ${short(mutual[0])} als ähnlich`)
  if (newColors.length) out.push(`Neu für dich: ${newColors.map((c) => COLOR_NAME[c] ?? c).join(', ')}`)
  return out
}

// ------------------------------------------------------------------ cache (localStorage, 12 h)
const CACHE = 'mf-foryou-v4'
const TTL = 12 * 3600_000

export function readTasteCache(key: string): TasteResult | undefined {
  try {
    const r = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as TasteResult | null
    if (r && r.version === TASTE_VERSION && r.key === key && r.refined && Date.now() - r.at < TTL) return r
  } catch {
    /* ignore */
  }
  return undefined
}

export function writeTasteCache(r: TasteResult) {
  try {
    localStorage.setItem(CACHE, JSON.stringify(r))
  } catch {
    /* quota */
  }
}
