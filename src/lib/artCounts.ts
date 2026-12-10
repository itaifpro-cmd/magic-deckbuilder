/**
 * How many *different artworks* a card has (reprints with the same illustration don't count).
 * Requested lazily per card, batched into a few Scryfall searches (`unique:art`) and cached
 * in localStorage for a week.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { searchCards, searchMore } from './scryfall'

const KEY = 'mf-art-counts-v1'
const TTL = 7 * 86_400_000
const BATCH = 20

interface Cache {
  at: number
  counts: Record<string, number>
}

/** when the cached set was started – the whole cache expires together */
let savedAt = Date.now()
function read(): Record<string, number> {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Cache | null
    if (c && Date.now() - c.at < TTL) {
      savedAt = c.at
      return c.counts
    }
  } catch {
    /* ignore */
  }
  return {}
}

export const useArtCounts = create<{ counts: Record<string, number> }>(() => ({ counts: read() }))

const queue = new Set<string>()
const pending = new Set<string>()
let timer: number | undefined

/** Ask for the artwork count of an oracle id (no-op when known or already queued). */
export function requestArtCount(oracleId: string | undefined) {
  if (!oracleId || oracleId in useArtCounts.getState().counts || pending.has(oracleId)) return
  queue.add(oracleId)
  pending.add(oracleId)
  window.clearTimeout(timer)
  timer = window.setTimeout(flush, 250)
}

let running = false
async function flush() {
  if (running) return
  running = true
  try {
    while (queue.size) {
      const ids = [...queue].slice(0, BATCH)
      ids.forEach((id) => queue.delete(id))
      const found: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]))
      try {
        let res = await searchCards(`(${ids.map((id) => `oracleid:${id}`).join(' or ')}) -is:digital`, { unique: 'art' })
        const tally = (list: typeof res.data) => list.forEach((c) => c.oracle_id && c.oracle_id in found && (found[c.oracle_id] += 1))
        tally(res.data)
        let guard = 0
        while (res.has_more && res.next_page && guard++ < 15) {
          res = await searchMore(res.next_page)
          tally(res.data)
        }
      } catch {
        ids.forEach((id) => pending.delete(id))
        continue
      }
      const counts = { ...useArtCounts.getState().counts, ...found }
      useArtCounts.setState({ counts })
      ids.forEach((id) => pending.delete(id))
      try {
        localStorage.setItem(KEY, JSON.stringify({ at: savedAt, counts } satisfies Cache))
      } catch {
        /* quota – fine */
      }
    }
  } finally {
    running = false
  }
}

/** Artwork count of a card (undefined while unknown); triggers the lookup. */
export function useArtCount(oracleId: string | undefined, enabled = true): number | undefined {
  const n = useArtCounts((s) => (oracleId ? s.counts[oracleId] : undefined))
  useEffect(() => {
    if (enabled && n === undefined) requestArtCount(oracleId)
  }, [enabled, n, oracleId])
  return n
}
