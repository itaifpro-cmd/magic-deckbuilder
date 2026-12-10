/**
 * Pure merge logic for deck sync (unit-tested). Last writer wins per deck, by `updatedAt`.
 * Deletions travel as tombstones ({ deleted: true }) so a deck removed on one device disappears
 * on the others instead of being re-uploaded.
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
  meta: SyncMeta
}

export function mergeDecks(local: Deck[], remote: RemoteDeck[], meta: SyncMeta, now = Date.now()): MergeResult {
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
          localChanged = true
        }
        delete nextMeta[r.id]
      }
      continue
    }
    if (!r.deck) continue
    if (!l) {
      if (meta[r.id] != null && meta[r.id] >= r.updatedAt) {
        // we deleted it locally after the last sync → propagate deletion
        tombstones.push(r.id)
        delete nextMeta[r.id]
      } else {
        added.push(r.deck)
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
  return { local: merged, localChanged, upload, tombstones, meta: nextMeta }
}

/** Local changes since the last sync: changed/new decks and locally deleted ones. */
export function localDiff(local: Deck[], meta: SyncMeta): { upload: Deck[]; tombstones: string[] } {
  const ids = new Set(local.map((d) => d.id))
  return {
    upload: local.filter((d) => meta[d.id] == null || d.updatedAt > meta[d.id]),
    tombstones: Object.keys(meta).filter((id) => !ids.has(id)),
  }
}
