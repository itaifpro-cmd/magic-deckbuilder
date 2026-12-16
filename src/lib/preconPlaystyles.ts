/**
 * Spielstil der Precons für die Übersicht (Chips auf den Kacheln, Filter, Gruppierung).
 *
 * Vorberechnet in src/data/preconPlaystyles.json (`npm run precon-playstyles`), damit die Seite
 * nicht ~180 Decklisten live laden muss. Precons, die dort noch fehlen (neu erschienen), ermittelt
 * die App im Hintergrund selbst – zwei gleichzeitig – und merkt sie sich in IndexedDB.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { analyzePlaystyle, playstyleCard, summarizePlaystyle, PLAYSTYLE_VERSION, type PlaystyleSummary } from './playstyle'
import { getPrecon, resolvePrecon } from './precons'
import { getCardsByIds } from './scryfall'

const CACHE_KEY = 'mf-precon-playstyles-v1'
const PARALLEL = 2

interface CacheRecord {
  version: number
  decks: Record<string, PlaystyleSummary>
}

interface State {
  map: Map<string, PlaystyleSummary>
  loaded: boolean
  /** Precons, die gerade im Hintergrund ermittelt werden */
  pending: Set<string>
  /** nicht ermittelbar (z. B. Deckliste fehlt) – nicht erneut versuchen */
  failed: Set<string>
  load: () => Promise<void>
  ensure: (slugs: string[]) => void
}

let loading: Promise<void> | undefined
const queue: string[] = []
let running = 0

async function compute(slug: string): Promise<PlaystyleSummary | undefined> {
  const detail = await getPrecon(slug)
  const r = await resolvePrecon(detail)
  if (r.cards.reduce((s, c) => s + c.qty, 0) < 25) return undefined
  const all = [...r.commanders, ...r.cards]
  const full = new Map((await getCardsByIds(all.map((c) => c.id))).map((c) => [c.id, c]))
  const input = [...r.commanders.map((c) => [c, true] as const), ...r.cards.map((c) => [c, false] as const)].flatMap(([c, cmd]) => {
    const sc = full.get(c.id)
    return sc ? [playstyleCard(sc, cmd ? 1 : c.qty, cmd)] : []
  })
  return summarizePlaystyle(analyzePlaystyle(input))
}

async function saveComputed(slug: string, p: PlaystyleSummary) {
  try {
    const rec = (await idbGet<CacheRecord>(CACHE_KEY)) ?? { version: PLAYSTYLE_VERSION, decks: {} }
    const decks = rec.version === PLAYSTYLE_VERSION ? rec.decks : {}
    await idbSet(CACHE_KEY, { version: PLAYSTYLE_VERSION, decks: { ...decks, [slug]: p } } satisfies CacheRecord)
  } catch {
    /* privater Modus – dann eben nur im Speicher */
  }
}

function pump() {
  while (running < PARALLEL && queue.length) {
    const slug = queue.shift()!
    running++
    compute(slug)
      .then((p) => {
        usePreconPlaystyles.setState((s) => {
          const pending = new Set(s.pending)
          pending.delete(slug)
          if (!p) return { pending, failed: new Set(s.failed).add(slug) }
          void saveComputed(slug, p)
          return { pending, map: new Map(s.map).set(slug, p) }
        })
      })
      .catch(() =>
        usePreconPlaystyles.setState((s) => {
          const pending = new Set(s.pending)
          pending.delete(slug)
          return { pending, failed: new Set(s.failed).add(slug) }
        }),
      )
      .finally(() => {
        running--
        pump()
      })
  }
}

export const usePreconPlaystyles = create<State>((set, get) => ({
  map: new Map(),
  loaded: false,
  pending: new Set(),
  failed: new Set(),
  load: () =>
    (loading ??= (async () => {
      const [data, cached] = await Promise.all([
        import('@/data/preconPlaystyles.json').then((m) => m.default as unknown as CacheRecord),
        idbGet<CacheRecord>(CACHE_KEY).catch(() => undefined),
      ])
      const map = new Map<string, PlaystyleSummary>()
      // selbst ermittelte (neuere) Precons ergänzen die vorberechneten
      if (cached?.version === PLAYSTYLE_VERSION) Object.entries(cached.decks).forEach(([k, v]) => map.set(k, v))
      Object.entries(data.decks).forEach(([k, v]) => map.set(k, v))
      set({ map, loaded: true })
    })()),
  ensure: (slugs) => {
    const s = get()
    if (!s.loaded) return
    const missing = slugs.filter((x) => !s.map.has(x) && !s.pending.has(x) && !s.failed.has(x))
    if (!missing.length) return
    queue.push(...missing)
    set({ pending: new Set([...s.pending, ...missing]) })
    pump()
  },
}))

/** Spielstile laden und für die genannten Precons fehlende im Hintergrund ermitteln. */
export function usePreconPlaystylesFor(slugs: string[]) {
  const map = usePreconPlaystyles((s) => s.map)
  const loaded = usePreconPlaystyles((s) => s.loaded)
  const pending = usePreconPlaystyles((s) => s.pending.size)
  const key = slugs.join(',')
  useEffect(() => {
    void usePreconPlaystyles.getState().load()
  }, [])
  useEffect(() => {
    if (loaded) usePreconPlaystyles.getState().ensure(slugs)
  }, [loaded, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return { map, loaded, pending }
}
