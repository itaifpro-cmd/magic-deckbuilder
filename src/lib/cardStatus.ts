/**
 * Commander status of a card: Game Changer or banned.
 * Lists come live from Scryfall (`is:gamechanger`, `banned:commander`), cached for 12 h;
 * the researched list in news.json is the offline fallback for Game Changers.
 * Once the live lists are loaded they win over the snapshot flags stored on deck cards
 * (`gameChanger`, `legal`), so unbans and Game Changer changes reach existing decks too.
 */
import { create } from 'zustand'
import news from '@/data/news.json'
import { searchCards, searchMore, type ScryfallCard } from '@/lib/scryfall'

export type CardStatus = 'gc' | 'banned' | null

const KEY = 'mf-card-status-v1'
const TTL = 12 * 60 * 60 * 1000

export function normName(name: string): string {
  return name.split(' // ')[0].trim().toLowerCase()
}

interface StatusState {
  gc: Set<string>
  banned: Set<string>
  /** cards of the last live fetch (for list pages) */
  live: boolean
  loading: boolean
  updatedAt: number
  load: (force?: boolean) => Promise<void>
}

function fallback() {
  const gcs = (news as { banlist?: { gameChangers?: string[] } }).banlist?.gameChangers ?? []
  return { gc: new Set(gcs.map(normName)), banned: new Set<string>() }
}

function readCache(): { gc: string[]; banned: string[]; at: number } | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export async function allCards(q: string, order: 'name' | 'edhrec' = 'name'): Promise<ScryfallCard[]> {
  let res = await searchCards(q, { order })
  const out: ScryfallCard[] = [...res.data]
  let guard = 0
  while (res.has_more && res.next_page && guard++ < 8) {
    res = await searchMore(res.next_page)
    out.push(...res.data)
  }
  return out
}

const cached = typeof localStorage !== 'undefined' ? readCache() : null
const fb = fallback()
/** a cache older than the bundled research (news.json updatedAt) is reloaded right away */
const bundledAt = Date.parse((news as { updatedAt?: string }).updatedAt ?? '') || 0

export const useCardStatus = create<StatusState>()((set, get) => ({
  gc: cached ? new Set(cached.gc) : fb.gc,
  banned: cached ? new Set(cached.banned) : fb.banned,
  live: !!cached,
  loading: false,
  updatedAt: cached?.at ?? 0,
  load: async (force = false) => {
    const s = get()
    if (s.loading) return
    if (!force && s.live && Date.now() - s.updatedAt < TTL && s.updatedAt >= bundledAt) return
    set({ loading: true })
    try {
      const [gcCards, banCards] = await Promise.all([allCards('is:gamechanger'), allCards('banned:commander')])
      const gc = [...new Set(gcCards.map((c) => normName(c.name)))]
      const banned = [...new Set(banCards.map((c) => normName(c.name)))]
      const at = Date.now()
      try {
        localStorage.setItem(KEY, JSON.stringify({ gc, banned, at }))
      } catch {
        /* storage full – keep in memory */
      }
      set({ gc: new Set(gc), banned: new Set(banned), live: true, updatedAt: at })
    } catch {
      /* offline: keep cache / fallback */
    } finally {
      set({ loading: false })
    }
  },
}))

/**
 * Status from a fresh Scryfall object, else from the live lists (by name). Banned wins.
 * `flags` are the snapshot stored on a deck card when it was added – only used while the
 * live lists are not loaded (offline, first start), because they go stale with every B&R update.
 */
export function cardStatusOf(name: string, scryfall?: Pick<ScryfallCard, 'game_changer' | 'legalities'>, flags?: { gameChanger?: boolean; legal?: string }): CardStatus {
  const st = useCardStatus.getState()
  const n = normName(name)
  const snap = st.live ? undefined : flags
  if (scryfall?.legalities?.commander === 'banned' || snap?.legal === 'banned' || st.banned.has(n)) return 'banned'
  if (scryfall?.game_changer || snap?.gameChanger || st.gc.has(n)) return 'gc'
  return null
}

/** Reactive variant for components. */
export function useStatusOf(name: string, scryfall?: Pick<ScryfallCard, 'game_changer' | 'legalities'>, flags?: { gameChanger?: boolean; legal?: string }): CardStatus {
  // subscribe to list updates
  useCardStatus((s) => s.updatedAt)
  return cardStatusOf(name, scryfall, flags)
}
