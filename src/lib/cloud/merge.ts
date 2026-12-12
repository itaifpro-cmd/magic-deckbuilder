/**
 * Pure deck logic for the cloud (unit-tested).
 *
 * The cloud is the only place decks are stored. The deck store mirrors the account's deck
 * collection; a snapshot from Firestore replaces it, except for decks edited here that are not
 * written yet (`dirty`) and decks deleted here whose deletion is still on its way (`deleted`).
 *
 * A deck is only ever deleted in the cloud by an explicit "Löschen" (soft delete: `deleted: true`,
 * the deck itself stays in the document → Papierkorb). Nothing is ever deleted because it is
 * missing somewhere.
 */
import type { Deck, TrashedDeck } from '@/store/decks'

export interface RemoteDeck {
  id: string
  updatedAt: number
  deleted?: boolean
  deck?: Deck
}

/** how long deleted decks stay in the Papierkorb */
export const TRASH_DAYS = 30

export interface SnapshotResult {
  decks: Deck[]
  trash: TrashedDeck[]
  /** true if `decks` differs from the local list */
  changed: boolean
}

export function applySnapshot(local: Deck[], remote: RemoteDeck[], dirty: ReadonlySet<string>, deleted: readonly string[], now = Date.now()): SnapshotResult {
  const del = new Set(deleted)
  const live = new Map<string, Deck>()
  for (const r of remote) if (!r.deleted && r.deck) live.set(r.id, r.deck)
  let changed = false
  const decks: Deck[] = []
  const seen = new Set<string>()
  for (const l of local) {
    seen.add(l.id)
    if (dirty.has(l.id)) {
      decks.push(l) // edited here, upload pending
      continue
    }
    const r = live.get(l.id)
    if (!r) {
      changed = true // not (or no longer) in the account
      continue
    }
    if (r.updatedAt !== l.updatedAt) changed = true
    decks.push(r.updatedAt === l.updatedAt ? l : r)
  }
  const added = [...live.values()].filter((d) => !seen.has(d.id) && !del.has(d.id)).sort((a, b) => b.updatedAt - a.updatedAt)
  if (added.length) changed = true
  const ids = new Set([...added, ...decks].map((d) => d.id))
  const trash: TrashedDeck[] = remote
    .filter((r) => r.deleted && r.deck && !ids.has(r.id) && now - r.updatedAt < TRASH_DAYS * 86400_000)
    .map((r) => ({ deck: r.deck!, deletedAt: r.updatedAt }))
    .sort((a, b) => b.deletedAt - a.deletedAt)
  return { decks: [...added, ...decks], trash, changed }
}

/**
 * Decks an older app version left on this device, compared with the account:
 * - `revive`: not in the account, or only as an empty deletion of an old version → back into the account
 * - `newer`: in the account, but the device copy is newer
 * - `trash`: deleted decks of the device copy the account doesn't know → Papierkorb
 */
export function legacyRescue(legacyDecks: Deck[], legacyTrash: TrashedDeck[], remote: RemoteDeck[]): { revive: Deck[]; newer: Deck[]; trash: TrashedDeck[] } {
  const byId = new Map(remote.map((r) => [r.id, r]))
  const revive: Deck[] = []
  const newer: Deck[] = []
  for (const d of legacyDecks) {
    if (!d?.id || !Array.isArray(d.cards)) continue
    const r = byId.get(d.id)
    if (!r || (r.deleted && !r.deck)) revive.push(d)
    else if (!r.deleted && r.updatedAt < d.updatedAt) newer.push(d)
  }
  const trash = legacyTrash.filter((t) => t?.deck?.id && Array.isArray(t.deck.cards) && !byId.get(t.deck.id)?.deck && !legacyDecks.some((d) => d.id === t.deck.id))
  return { revive, newer, trash }
}
