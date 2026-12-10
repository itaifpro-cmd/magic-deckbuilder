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
 *  - cards     high-synergy cards of the candidate (EDHREC synergy ≥ 8 %) that are already in your
 *              decks – generic staples (Sol Ring, Command Tower …) don't count.
 *  - mutual    the candidate's own "similar" list names one of your commanders.
 *  - colours   overlap with the colours you play (small weight; separate "discovery" row instead).
 */
import { EDHREC_THEMES, getCommanderList, getCommanderPage, type EdhrecCommanderPage } from '@/lib/edhrec'
import type { Deck } from '@/store/decks'

export const TASTE_VERSION = 3
const BASIC = /^(snow-covered )?(plains|island|swamp|mountain|forest|wastes)$/i
/** below this EDHREC synergy a card is a generic staple for that commander, not a taste signal */
const MIN_SYNERGY = 0.08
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

export interface TasteProfile {
  decks: TasteDeckInfo[]
  themes: TasteTheme[]
  /** share of decks per colour (0..1) */
  colors: Record<string, number>
  cardsTotal: number
}

export interface CommanderMatch {
  name: string
  id?: string
  colors: string[]
  /** 1..99 */
  percent: number
  score: number
  parts: { similar: number; themes: number; cards: number; mutual: number; colors: number }
  /** your decks whose commander lists this one as similar */
  via: { deckId: string; deck: string; commander: string; rank: number }[]
  /** your commanders that this one lists as similar */
  mutual: string[]
  themes: string[]
  /** high-synergy cards of this commander that are already in your decks */
  owned: { name: string; id?: string; synergy: number; decks: string[] }[]
  /** how many high-synergy cards were checked */
  synergyPool: number
  newColors: string[]
  /** your decks that share at least 4 synergy cards with this commander */
  touched: string[]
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

  // your card pool (all decks, not just the 12 used for EDHREC requests)
  const cardDecks = new Map<string, Set<string>>()
  for (const d of allDecks)
    for (const c of [...d.commanders, ...d.cards]) {
      if (BASIC.test(c.name)) continue
      const s = cardDecks.get(norm(c.name)) ?? new Set<string>()
      s.add(d.name)
      cardDecks.set(norm(c.name), s)
    }

  const profile: TasteProfile = { decks: infos, themes: themes.slice(0, 10), colors: colorW, cardsTotal: cardDecks.size }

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
    numDecks?: number
  }
  const cands = new Map<string, Cand>()
  const cand = (name: string) => {
    let c = cands.get(name)
    if (!c) {
      c = { name, sim: 0, via: [], seed: 0, seedThemes: new Set() }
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

  const multi = (c: Cand) => c.sim * (1 + 0.45 * (new Set(c.via.map((v) => v.deckId)).size - 1))
  const maxSim = Math.max(0.0001, ...[...cands.values()].map(multi))
  const prelim = (c: Cand) => multi(c) / maxSim + c.seed * 1.5
  const ranked = [...cands.values()].sort((a, b) => prelim(b) - prelim(a))
  const bySim = ranked.filter((c) => c.via.length).slice(0, MAX_CANDIDATES - 6)
  const bySeed = ranked.filter((c) => !c.via.length).slice(0, 6)
  const chosen = [...bySim, ...bySeed]

  const roughMatch = (c: Cand): CommanderMatch => {
    const similar = multi(c) / maxSim
    const score = 0.6 * similar + 0.4 * Math.min(1, c.seed * 3)
    return {
      name: c.name,
      id: c.id,
      colors: [],
      percent: toPercent(score * 0.7),
      score,
      parts: { similar, themes: 0, cards: 0, mutual: 0, colors: 0 },
      via: dedupeVia(c.via),
      mutual: [],
      themes: [...c.seedThemes],
      owned: [],
      synergyPool: 0,
      newColors: [],
      numDecks: c.numDecks,
      reasons: reasonsFor(dedupeVia(c.via), [...c.seedThemes], [], 0, [], [], []),
      touched: [],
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

    // high-synergy cards you already own
    const seen = new Set<string>()
    let pool = 0
    let ownedRaw = 0
    let poolRaw = 0
    const owned: CommanderMatch['owned'] = []
    for (const l of page.cardlists)
      for (const cv of l.cardviews) {
        if (seen.has(cv.name) || BASIC.test(cv.name)) continue
        seen.add(cv.name)
        const syn = cv.synergy ?? 0
        if (syn < MIN_SYNERGY) continue
        pool++
        poolRaw += Math.min(syn, 0.6)
        const inDecks = cardDecks.get(norm(cv.name))
        if (!inDecks) continue
        ownedRaw += Math.min(syn, 0.6) * Math.min(1.5, 1 + 0.25 * (inDecks.size - 1))
        owned.push({ name: cv.name, id: cv.id, synergy: syn, decks: [...inDecks] })
      }
    owned.sort((a, b) => b.synergy * b.decks.length - a.synergy * a.decks.length)
    // share of the candidate's synergy pool already in your decks (≈ 40 % counts as full)
    const ownedShare = poolRaw ? Math.min(1, ownedRaw / poolRaw / 0.4) : 0
    // how many of your decks contribute at least 4 of those cards
    const perDeckOwned = new Map<string, number>()
    for (const o of owned) for (const dn of o.decks) perDeckOwned.set(dn, (perDeckOwned.get(dn) ?? 0) + 1)
    const touched = [...perDeckOwned.entries()].filter(([, n]) => n >= 4).map(([dn]) => dn)
    const coverage = infos.length ? Math.min(1, touched.length / Math.min(infos.length, 4)) : 0
    const cards = 0.65 * ownedShare + 0.35 * coverage

    const mutual = page.similar.filter((n) => ownCommanders.has(norm(n)))
    const colors = page.colorIdentity ?? []
    const colorFit = colors.length ? colors.reduce((s, x) => s + (colorW[x] ?? 0), 0) / colors.length : 0.5
    const newColors = colors.filter((x) => (colorW[x] ?? 0) === 0)
    const pop = Math.log10(1 + (page.numDecks ?? 0)) / Math.log10(1 + maxNum)

    const score = 0.32 * similar + 0.3 * themesScore + 0.22 * cards + 0.08 * (mutual.length ? 1 : 0) + 0.05 * colorFit + 0.03 * pop
    const via = dedupeVia(c.via)
    return {
      name: c.name,
      id: page.cardId ?? c.id,
      colors,
      percent: toPercent(score),
      score,
      parts: { similar, themes: themesScore, cards, mutual: mutual.length ? 1 : 0, colors: colorFit },
      via,
      mutual,
      themes: shared,
      owned: owned.slice(0, 24),
      synergyPool: pool,
      newColors,
      numDecks: page.numDecks,
      reasons: reasonsFor(via, shared, owned, pool, mutual, newColors, touched),
      touched,
    }
  })

  const matches = [...scored].sort((a, b) => b.score - a.score)
  const top = matches.slice(0, 12)
  const inTop = new Set(top.map((m) => m.name))
  const discovery = scored
    .filter((m) => !m.rough && m.newColors.length && !inTop.has(m.name) && m.parts.themes >= 0.35)
    .sort((a, b) => 0.6 * b.parts.themes + 0.4 * b.parts.cards - (0.6 * a.parts.themes + 0.4 * a.parts.cards))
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

function reasonsFor(via: CommanderMatch['via'], themes: string[], owned: CommanderMatch['owned'], pool: number, mutual: string[], newColors: string[], touched: string[]): string[] {
  const out: string[] = []
  if (via.length >= 2) out.push(`Ähnlich zu ${via.length} deiner Commander: ${via.slice(0, 3).map((v) => short(v.commander)).join(', ')}${via.length > 3 ? ' …' : ''}`)
  else if (via.length === 1) out.push(`Ähnlich zu ${short(via[0].commander)} (Platz ${via[0].rank} bei EDHREC)`)
  if (themes.length) out.push(`Gleiche Themen: ${themes.join(', ')}`)
  if (owned.length) out.push(`${owned.length} von ${pool} Synergie-Karten hast du schon${touched.length >= 2 ? ` – aus ${touched.length} Decks` : ''}`)
  if (mutual.length && !via.some((v) => mutual.some((m) => v.commander.includes(m)))) out.push(`EDHREC nennt ${short(mutual[0])} als ähnlich`)
  if (newColors.length) out.push(`Neu für dich: ${newColors.map((c) => COLOR_NAME[c] ?? c).join(', ')}`)
  return out
}

// ------------------------------------------------------------------ cache (localStorage, 12 h)
const CACHE = 'mf-foryou-v2'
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
