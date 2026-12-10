/**
 * "Franchise-only" check: which cards of a list exist as a print of a franchise
 * (e.g. Avatar) – honest percentage + the prints to switch to.
 */
import { getCardsByIds, getCardsByNames, type ScryfallCard } from '@/lib/scryfall'
import { printsInFranchise } from '@/lib/prints'
import type { Franchise } from '@/lib/franchises'
import { useDecks, type Deck } from '@/store/decks'
import { usePrints } from '@/store/prints'

export interface Coverage {
  franchise: Franchise
  /** distinct cards checked */
  total: number
  covered: number
  pct: number
  /** cards without a print in the franchise */
  missing: ScryfallCard[]
  /** oracle id → franchise prints (newest first) */
  prints: Map<string, ScryfallCard[]>
}

const BASICS = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes'])

export async function franchiseCoverage(
  list: { name: string; id?: string }[],
  f: Franchise,
  onProgress?: (done: number, total: number) => void,
): Promise<Coverage> {
  const withId = list.filter((c) => c.id)
  const byId = withId.length ? await getCardsByIds(withId.map((c) => c.id!)) : []
  const noId = list.filter((c) => !c.id).map((c) => c.name)
  const byName = noId.length ? (await getCardsByNames(noId)).found : []
  const seen = new Set<string>()
  const cards = [...byId, ...byName].filter((c) => {
    const k = c.oracle_id ?? c.name
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  // basics are always available somewhere; they are checked like any other card but listed last
  const prints = await printsInFranchise(cards.map((c) => c.oracle_id!).filter(Boolean), f, onProgress)
  const missing = cards.filter((c) => !c.oracle_id || !prints.has(c.oracle_id)).sort((a, b) => Number(BASICS.has(a.name)) - Number(BASICS.has(b.name)))
  const covered = cards.length - missing.length
  return { franchise: f, total: cards.length, covered, pct: cards.length ? Math.round((100 * covered) / cards.length) : 0, missing, prints }
}

/** Switch every entry of a stored deck that has a franchise print to that print (favourite prints win). */
export function applyCoverageToDeck(deck: Deck, cov: Coverage): number {
  const isFav = usePrints.getState().isFav
  const swaps: Parameters<ReturnType<typeof useDecks.getState>['applyPrintSwaps']>[1] = []
  const boards: ['commander' | 'main', Deck['cards']][] = [
    ['commander', deck.commanders],
    ['main', deck.cards],
  ]
  const checked: string[] = []
  for (const [board, entries] of boards)
    for (const e of entries) {
      const options = e.oracleId ? cov.prints.get(e.oracleId) : undefined
      if (options?.length) checked.push(e.name)
      if (!options?.length || options.some((p) => p.id === e.id)) continue
      const pick = options.find((p) => isFav(p.id)) ?? options[0]
      swaps.push({ fromId: e.id, board, card: pick })
    }
  if (swaps.length) useDecks.getState().applyPrintSwaps(deck.id, swaps)
  // every card with a franchise print was checked – counts as "looked at"
  if (checked.length) useDecks.getState().markPrintSeen(deck.id, checked)
  return swaps.length
}
