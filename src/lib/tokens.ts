/**
 * Tokens a deck needs: Scryfall lists them per card in `all_parts` (component "token" – tokens,
 * emblems and helper cards like The Monarch, The Initiative / Undercity, The Ring).
 */
import { getCardsByIds, type ScryfallCard } from './scryfall'
import { isTokenLike, toDeckCard, type DeckCard } from '@/store/deckCard'

export interface NeededToken {
  token: DeckCard
  /** names of the deck's cards that make it */
  from: string[]
}

/** The printings the cards point to (one per token, keyed by oracle id). */
export async function tokensForCards(cardIds: string[]): Promise<NeededToken[]> {
  if (!cardIds.length) return []
  const cards = await getCardsByIds(cardIds)
  const partIds = new Map<string, Set<string>>()
  for (const c of cards) {
    if (isTokenLike({ typeLine: c.type_line, layout: c.layout })) continue
    for (const p of c.all_parts ?? []) {
      if (p.component !== 'token' || p.id === c.id) continue
      const s = partIds.get(p.id) ?? new Set<string>()
      s.add(c.name)
      partIds.set(p.id, s)
    }
  }
  if (!partIds.size) return []
  const tokens = await getCardsByIds([...partIds.keys()])
  const byOracle = new Map<string, NeededToken>()
  for (const t of tokens) {
    const oid = t.oracle_id ?? t.card_faces?.[0]?.name ?? t.id
    const from = [...(partIds.get(t.id) ?? [])]
    const hit = byOracle.get(oid)
    if (hit) hit.from = [...new Set([...hit.from, ...from])]
    else byOracle.set(oid, { token: toDeckCard(withOracle(t, oid), 1), from })
  }
  return [...byOracle.values()].sort((a, b) => a.token.name.localeCompare(b.token.name))
}

/** Double-faced tokens carry the oracle id on the faces – the entry needs one to be matched later. */
function withOracle(t: ScryfallCard, oid: string): ScryfallCard {
  return t.oracle_id ? t : { ...t, oracle_id: oid }
}

/** Stable key of the cards that can make tokens (commanders + main deck), for re-running the sync. */
export function tokenSourceKey(d: { commanders: { id: string }[]; cards: { id: string }[] }): string {
  return [...d.commanders, ...d.cards].map((c) => c.id).sort().join(',')
}
