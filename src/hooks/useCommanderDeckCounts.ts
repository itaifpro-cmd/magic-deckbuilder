import { useEffect, useMemo, useState } from 'react'
import { edhrecSlug, getCommanderDeckCounts } from '@/lib/edhrec'
import type { ScryfallCard } from '@/lib/scryfall'

const idKey = (c: Pick<ScryfallCard, 'color_identity'>) => 'WUBRG'.split('').filter((x) => c.color_identity?.includes(x as never)).join('')

/**
 * EDHREC deck counts for commander cards (how many decks lead with them). Loads the colour-identity
 * lists the given cards need. `count(card)` is undefined while its list loads, 0 if EDHREC has none.
 */
export function useCommanderDeckCounts(cards: ScryfallCard[], enabled: boolean) {
  const [lists, setLists] = useState<Record<string, Map<string, number> | null>>({})
  const needed = useMemo(() => (enabled ? [...new Set(cards.map(idKey))].sort() : []), [cards, enabled])
  const missing = needed.filter((k) => !(k in lists))

  useEffect(() => {
    if (!missing.length) return
    let alive = true
    for (const k of missing)
      getCommanderDeckCounts(k.split(''))
        .catch(() => new Map<string, number>())
        .then((m) => alive && setLists((l) => (k in l ? l : { ...l, [k]: m })))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing.join(',')])

  const count = (c: ScryfallCard): number | undefined => {
    const m = lists[idKey(c)]
    if (!m) return undefined
    return m.get(edhrecSlug(c.name)) ?? 0
  }
  return { count, ready: enabled && missing.length === 0 }
}

/** "12.345 Decks" / "1 Deck" */
export function formatDecks(n: number): string {
  return `${n.toLocaleString('de-DE')} ${n === 1 ? 'Deck' : 'Decks'}`
}
