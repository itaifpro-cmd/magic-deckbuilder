/**
 * Pure merge logic for deck sync (unit-tested). Last writer wins per deck, by `updatedAt`.
 * Deletions travel as tombstones ({ deleted: true }) so a deck removed on one device disappears
 * on the others instead of being re-uploaded.
 *
 * A tombstone is only ever written for a deck that was explicitly deleted on this device
 * (`deleted`, kept in the deck store). A deck that is merely missing locally – emptied cache,
 * another tab that overwrote the cache, a fresh device – is downloaded again, never deleted.
 */
import type { Deck } from '@/store/decks'

export interface RemoteDeck {
  id: string
  updatedAt: number
  deleted?: boolean
  deck?: Deck
}

/** deck id → updatedAt that is known to be in the cloud (per user, kept in localStorage) */
export type SyncMeta = Record<string, number>

export interface MergeResult {
  /** new local deck list (same order where possible, new decks first) */
  local: Deck[]
  /** true if `local` differs from the input */
  localChanged: boolean
  upload: Deck[]
  /** ids to write as tombstones */
  tombstones: string[]
  /** local decks removed because they were deleted on another device (→ recycle bin) */
  removed: Deck[]
  /** explicit deletions that are settled (the cloud already has the tombstone) */
  settled: string[]
  meta: SyncMeta
}

export function mergeDecks(local: Deck[], remote: RemoteDeck[], meta: SyncMeta, deleted: readonly string[] = [], now = Date.now()): MergeResult {
  const del = new Set(deleted)
  const removed: Deck[] = []
  const settled: string[] = []
  const next = new Map(local.map((d) => [d.id, d]))
  const nextMeta: SyncMeta = { ...meta }
  const upload: Deck[] = []
  const tombstones: string[] = []
  const added: Deck[] = []
  let localChanged = false
  const remoteIds = new Set<string>()

  for (const r of remote) {
    remoteIds.add(r.id)
    const l = next.get(r.id)
    if (r.deleted) {
      if (l && l.updatedAt > r.updatedAt) {
        // edited here after it was deleted elsewhere → keep and re-upload
        upload.push(l)
      } else {
        if (l) {
          next.delete(r.id)
          removed.push(l)
          localChanged = true
        }
        if (del.has(r.id)) settled.push(r.id)
        delete nextMeta[r.id]
      }
      continue
    }
    if (!r.deck) continue
    if (!l) {
      if (del.has(r.id) && (meta[r.id] == null || meta[r.id] >= r.updatedAt)) {
        // deleted here after the last sync → propagate deletion
        tombstones.push(r.id)
        delete nextMeta[r.id]
      } else {
        // missing here (or changed elsewhere after the deletion) → download
        added.push(r.deck)
        if (del.has(r.id)) settled.push(r.id)
        nextMeta[r.id] = r.updatedAt
        localChanged = true
      }
      continue
    }
    if (r.updatedAt > l.updatedAt) {
      next.set(r.id, r.deck)
      nextMeta[r.id] = r.updatedAt
      localChanged = true
    } else if (l.updatedAt > r.updatedAt) {
      upload.push(l)
    } else {
      nextMeta[r.id] = r.updatedAt
    }
  }

  // local decks the cloud doesn't know
  for (const l of local) {
    if (remoteIds.has(l.id) || !next.has(l.id)) continue
    upload.push(l)
  }
  // known in meta but neither local nor remote → forget
  for (const id of Object.keys(nextMeta)) if (!next.has(id) && !remoteIds.has(id) && !added.some((d) => d.id === id)) delete nextMeta[id]

  const merged = [...added, ...local.filter((d) => next.has(d.id)).map((d) => next.get(d.id)!)]
  void now
  return { local: merged, localChanged, upload, tombstones, removed, settled, meta: nextMeta }
}

/** Local changes since the last sync: changed/new decks and explicitly deleted ones. */
export function localDiff(local: Deck[], meta: SyncMeta, deleted: readonly string[] = []): { upload: Deck[]; tombstones: string[] } {
  const ids = new Set(local.map((d) => d.id))
  return {
    upload: local.filter((d) => meta[d.id] == null || d.updatedAt > meta[d.id]),
    tombstones: deleted.filter((id) => !ids.has(id)),
  }
}
