/**
 * Set code → icon file mapping. Many child sets (promos, Secret Lair drops, old reprint sets) have no
 * `<code>.svg` of their own on svgs.scryfall.io but share another set's icon; Scryfall's set list tells
 * which. The small mapping is cached in localStorage (refreshed weekly), so icons resolve instantly.
 */
import { useSyncExternalStore } from 'react'
import { getSets } from './scryfall'

const KEY = 'mf-cache-set-icons'
const MAX_AGE = 7 * 86_400_000
let map: Record<string, string> | null = null
let stale = true
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { at: number; map: Record<string, string> } | null
  if (raw?.map) {
    map = raw.map
    stale = Date.now() - raw.at > MAX_AGE
  }
} catch {
  /* ignore */
}

/** Fetch the set list once (if the cached mapping is missing or older than a week). */
export function ensureSetIcons(): Promise<void> {
  if (!stale) return Promise.resolve()
  if (!loading) {
    loading = getSets()
      .then((sets) => {
        const next: Record<string, string> = {}
        for (const s of sets) {
          const file = /\/sets\/([^/.?]+)\.svg/.exec(s.icon_svg_uri)?.[1]
          if (file) next[s.code] = file
        }
        map = next
        stale = false
        try {
          localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), map: next }))
        } catch {
          /* ignore */
        }
        listeners.forEach((l) => l())
      })
      .catch(() => {
        loading = null
      })
  }
  return loading
}

/** Icon URL if the mapping knows the set, else undefined. */
export function knownSetIcon(code: string): string | undefined {
  const file = map?.[code.toLowerCase()]
  return file ? `https://svgs.scryfall.io/sets/${file}.svg` : undefined
}

/** true once a mapping (cached or fresh) is available. */
export function useSetIconsReady(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => map !== null,
    () => false,
  )
}
