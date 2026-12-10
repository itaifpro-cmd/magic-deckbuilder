import { edhrecSlug, getSetCommanders, type EdhrecListCard } from './edhrec'
import { franchiseQuery, type Franchise } from './franchises'
import { searchCards } from './scryfall'

/**
 * Commanders of a franchise, most played first. Sets come from their EDHREC set pages; Secret Lair
 * ranges are looked up on Scryfall (the crossover printing, e.g. Miku art for "Giada, Font of Hope")
 * and get their deck counts from EDHREC's Secret Lair page.
 */
export async function getFranchiseCommanders(f: Franchise): Promise<EdhrecListCard[]> {
  const merged = new Map<string, EdhrecListCard>()
  const lists = await Promise.allSettled(f.sets.map((s) => getSetCommanders(s)))
  for (const r of lists) if (r.status === 'fulfilled') for (const c of r.value) if (!merged.has(c.name) || merged.get(c.name)!.numDecks < c.numDecks) merged.set(c.name, c)

  if (f.sld?.length) {
    const q = `is:commander game:paper ${franchiseQuery({ ...f, sets: [] })}`
    const [found, edh] = await Promise.all([
      searchCards(q, { unique: 'prints', order: 'edhrec' }).then((r) => r.data).catch(() => []),
      getSetCommanders('sld').catch(() => [] as EdhrecListCard[]),
    ])
    const deckCount = new Map(edh.map((c) => [c.name, c.numDecks]))
    for (const card of found) {
      const name = card.name
      if (merged.has(name)) continue
      merged.set(name, { id: card.id, name, slug: edhrecSlug(name), numDecks: deckCount.get(name) ?? deckCount.get(name.split(' // ')[0]) ?? 0, rank: 0 })
    }
  }
  return [...merged.values()].sort((a, b) => b.numDecks - a.numDecks).map((c, i) => ({ ...c, rank: i + 1 }))
}
