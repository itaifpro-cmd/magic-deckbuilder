/**
 * "Reines Franchise-Deck": a 100-card deck for a commander that only uses cards printed in one
 * franchise, in their franchise print.
 *
 *  1. every card of the franchise in the commander's colours (Scryfall, franchise prints)
 *  2. ranked by how many of this commander's EDHREC decks play it; the rest of the franchise
 *     follows by overall EDHREC popularity
 *  3. as many lands as the commander's average deck, nonbasic lands from the ranking,
 *     the rest basic lands (in a franchise print where there is one), split by mana symbols
 */
import { commanderCardLists, getCommanderPage } from './edhrec'
import { franchiseQuery, franchiseForSet, type Franchise } from './franchises'
import { getAllPrints, loadSetMap, franchiseOfCard } from './prints'
import { getCardByName, oracleText, searchCards, searchMore, type ScryfallCard } from './scryfall'
import { toDeckCard, useDecks, type Deck, type DeckCard } from '@/store/decks'

export interface FranchiseDeckPick {
  card: ScryfallCard
  qty: number
  /** share of this commander's EDHREC decks that play the card (undefined = filler by general popularity) */
  inclusion?: number
}

export interface FranchiseDeckPlan {
  franchise: Franchise
  commander: ScryfallCard
  picks: FranchiseDeckPick[]
  /** cards from the commander's EDHREC lists / franchise fillers / basic lands */
  fromEdhrec: number
  filler: number
  basics: number
  /** franchise cards in the commander's colours that were considered */
  poolSize: number
}

const BASIC_BY_COLOR: Record<string, string> = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' }
const isLand = (c: ScryfallCard) => /\bLand\b/.test(c.type_line?.split(' // ')[0] ?? '')
const front = (n: string) => n.split(' // ')[0].toLowerCase()

/** The franchise a commander comes from: the franchise of its earliest print that belongs to one. */
export async function commanderFranchise(name: string): Promise<Franchise | undefined> {
  const card = await getCardByName(name)
  await loadSetMap()
  const own = franchiseOfCard(card)
  const prints = await getAllPrints(card).catch(() => [] as ScryfallCard[])
  const sorted = [...prints].filter((p) => !p.digital).sort((a, b) => (a.released_at ?? '').localeCompare(b.released_at ?? ''))
  // the first printing decides (Aang → Avatar); a later crossover (Secret Lair) only if there is no other
  const first = sorted.map((p) => franchiseOfCard(p)).find(Boolean)
  return own && first?.kind === own.kind ? first : (first ?? own)
}

/** All cards of a franchise a commander may play (one franchise print each), most played first. */
async function franchisePool(f: Franchise, identity: string[], onStep?: (msg: string) => void): Promise<ScryfallCard[]> {
  const id = identity.join('').toLowerCase() || 'c'
  const q = `${franchiseQuery(f)} id<=${id} legal:commander game:paper -t:basic`
  const out: ScryfallCard[] = []
  let page = await searchCards(q, { unique: 'cards', order: 'edhrec' })
  out.push(...page.data)
  for (let n = 1; page.has_more && page.next_page && n < 12; n++) {
    onStep?.(`Lade ${f.name}-Karten … ${out.length}`)
    page = await searchMore(page.next_page)
    out.push(...page.data)
  }
  return out
}

/** Basic land prints of the franchise (one per land type), if it has any. */
async function franchiseBasics(f: Franchise): Promise<Map<string, ScryfallCard>> {
  const res = await searchCards(`t:basic ${franchiseQuery(f)} game:paper -is:fullart`, { unique: 'prints', order: 'released' }).catch(() => null)
  const res2 = res?.data.length ? res : await searchCards(`t:basic ${franchiseQuery(f)} game:paper`, { unique: 'prints', order: 'released' }).catch(() => null)
  const map = new Map<string, ScryfallCard>()
  for (const c of res2?.data ?? []) if (!map.has(c.name)) map.set(c.name, c)
  return map
}

/** Mana symbols per colour in the chosen spells (for splitting the basic lands). */
function pipShare(cards: ScryfallCard[], identity: string[]): Record<string, number> {
  const count: Record<string, number> = Object.fromEntries(identity.map((c) => [c, 0]))
  for (const c of cards) {
    const cost = c.mana_cost ?? c.card_faces?.map((x) => x.mana_cost ?? '').join('') ?? ''
    for (const m of cost.matchAll(/\{([^}]+)\}/g)) for (const col of identity) if (m[1].includes(col)) count[col]++
  }
  return count
}

/** Split `n` lands over the colours proportionally (every colour gets at least one if possible). */
export function splitBasics(n: number, share: Record<string, number>): Record<string, number> {
  const cols = Object.keys(share)
  if (!cols.length || n <= 0) return {}
  const total = cols.reduce((s, c) => s + share[c], 0)
  const weights = cols.map((c) => (total ? share[c] / total : 1 / cols.length))
  const out: Record<string, number> = {}
  let left = n
  cols.forEach((c, i) => {
    out[c] = Math.min(left, Math.max(n >= cols.length ? 1 : 0, Math.floor(weights[i] * n)))
    left -= out[c]
  })
  // remainder to the colours with the largest share
  const order = cols.map((c, i) => [c, weights[i]] as const).sort((a, b) => b[1] - a[1])
  for (let i = 0; left > 0; i++, left--) out[order[i % order.length][0]]++
  return out
}

export async function planFranchiseDeck(commanderName: string, f: Franchise, onStep?: (msg: string) => void): Promise<FranchiseDeckPlan> {
  onStep?.('Lade Commander …')
  const base = await getCardByName(commanderName)
  // the commander in its franchise print, if there is one
  const prints = await getAllPrints(base).catch(() => [] as ScryfallCard[])
  await loadSetMap()
  const cmdPrint = prints.find((p) => !p.digital && franchiseOfCard(p)?.id === f.id) ?? base
  const identity = base.color_identity

  onStep?.('Lade die meistgespielten Karten auf EDHREC …')
  const page = await getCommanderPage(commanderName).catch(() => null)
  const inclusion = new Map<string, number>()
  for (const l of page ? commanderCardLists(page) : [])
    for (const c of l.cards) {
      const pct = c.inclusion ?? (c.potentialDecks ? (100 * c.numDecks) / c.potentialDecks : 0)
      const k = front(c.name)
      if ((inclusion.get(k) ?? -1) < pct) inclusion.set(k, pct)
    }
  const landTarget = Math.round(Math.min(42, Math.max(33, page?.typeCounts?.land ?? page?.typeCounts?.Land ?? 37)))

  onStep?.(`Lade ${f.name}-Karten …`)
  const pool = (await franchisePool(f, identity, onStep)).filter((c) => c.name !== base.name)
  // ranking: this commander's EDHREC decks first, then the franchise by general EDHREC rank
  const ranked = pool
    .map((c, i) => ({ c, inc: inclusion.get(front(c.name)), i }))
    .sort((a, b) => (b.inc ?? -1) - (a.inc ?? -1) || a.i - b.i)

  const spellsWanted = 99 - landTarget
  const picks: FranchiseDeckPick[] = []
  let lands = 0
  let spells = 0
  for (const { c, inc } of ranked) {
    if (isLand(c)) {
      // nonbasic lands only when the commander's decks actually play them (or they make any colour)
      const useful = inc !== undefined || /any color|any colour|any type/i.test(oracleText(c))
      if (lands < landTarget && useful && identity.length > 0) {
        picks.push({ card: c, qty: 1, inclusion: inc })
        lands++
      }
    } else if (spells < spellsWanted) {
      picks.push({ card: c, qty: 1, inclusion: inc })
      spells++
    }
    if (spells >= spellsWanted && lands >= landTarget) break
  }

  // fill the rest with basic lands (also when the franchise has too few spells)
  onStep?.('Wähle Standardländer …')
  const basicsNeeded = 99 - picks.length
  const basicsByName = await franchiseBasics(f)
  const share = identity.length ? pipShare(picks.map((p) => p.card), identity) : {}
  const split = identity.length ? splitBasics(basicsNeeded, share) : { C: basicsNeeded }
  let basics = 0
  for (const [col, n] of Object.entries(split)) {
    if (!n) continue
    const name = BASIC_BY_COLOR[col] ?? 'Wastes'
    const card = basicsByName.get(name) ?? (await getCardByName(name))
    picks.push({ card, qty: n })
    basics += n
  }

  const chosen = picks.length - Object.values(split).filter(Boolean).length
  const fromEdhrec = picks.filter((p) => p.inclusion !== undefined).length
  return { franchise: f, commander: cmdPrint, picks, fromEdhrec, filler: chosen - fromEdhrec, basics, poolSize: pool.length }
}

/** Save the plan as a new deck (franchise prints count as the player's own choice). */
export function createFranchiseDeck(plan: FranchiseDeckPlan): Deck {
  const card = (c: ScryfallCard, qty: number): DeckCard => ({ ...toDeckCard(c, qty), chosen: franchiseForSet(c.set, undefined, c.collector_number)?.id === plan.franchise.id || undefined })
  const short = plan.commander.name.split(' // ')[0]
  return useDecks.getState().createDeck({
    name: `${short} · ${plan.franchise.name}`,
    commanders: [card(plan.commander, 1)],
    cards: plan.picks.map((p) => card(p.card, p.qty)),
    source: 'edhrec',
    tags: [plan.franchise.name],
    franchise: plan.franchise.id,
    description: `Nur Karten aus ${plan.franchise.name}: die in Decks mit ${short} meistgespielten Karten (EDHREC), aufgefüllt mit den beliebtesten Karten des Franchise.`,
  })
}

