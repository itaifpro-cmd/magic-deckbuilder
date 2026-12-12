/**
 * Backup / restore as a file:
 *  - the account data (decks, favourite prints, favourite cards, AI players) from the account
 *  - the `mf-*` localStorage entries of this device (settings, UI prefs, own artworks list)
 *  - saved games (full GameState) from IndexedDB
 * Never included: the Claude API key (`mf-ai-key`) and pure caches (`mf-cache-*`, IndexedDB card/script caches).
 *
 * Restoring never deletes anything in the account: decks from the file are added (or replace the
 * same deck), favourites are merged.
 */
import { clear, createStore, entries, setMany } from 'idb-keyval'
import { useDecks, type Deck } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useFavorites } from '@/store/favorites'
import { usePlayers } from '@/store/players'
import { LEGACY_KEYS } from '@/lib/account/accountData'

const PREFIX = 'mf-'
// session keys never travel in a backup (who is signed in)
const SESSION_KEYS = new Set(['mf-auth-hint', 'mf-account-owner'])
const ACCOUNT_KEYS = new Set<string>(LEGACY_KEYS)
const EXCLUDED = (k: string) => k === 'mf-ai-key' || k.startsWith('mf-cache-') || k.startsWith('mf-sync-') || SESSION_KEYS.has(k)
const hasIdb = typeof indexedDB !== 'undefined'
const gamesStore = () => (hasIdb ? createStore('manaforge-games', 'games') : undefined)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const plain = (state: Record<string, any>) => Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'))

export interface Backup {
  app: 'manaforge'
  kind: 'backup'
  version: 1
  createdAt: string
  localStorage: Record<string, string>
  games: [string, unknown][]
}

export interface BackupSummary {
  decks: number
  favorites: number
  players: number
  games: number
  keys: number
}

function backupKeys(): string[] {
  const out: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k && k.startsWith(PREFIX) && !EXCLUDED(k) && !ACCOUNT_KEYS.has(k)) out.push(k)
  }
  return out.sort()
}

export async function createBackup(): Promise<Backup> {
  const ls: Record<string, string> = {}
  for (const k of backupKeys()) ls[k] = localStorage.getItem(k) ?? ''
  // account data (in the same shape older backups used)
  ls['mf-decks'] = JSON.stringify({ state: { decks: useDecks.getState().decks }, version: 2 })
  ls['mf-print-favs'] = JSON.stringify({ state: plain(usePrints.getState()), version: 1 })
  ls['mf-favorites'] = JSON.stringify({ state: plain(useFavorites.getState()), version: 1 })
  ls['mf-players'] = JSON.stringify({ state: plain(usePlayers.getState()), version: 1 })
  let games: [string, unknown][] = []
  const store = gamesStore()
  if (store) {
    try {
      games = (await entries(store)).map(([k, v]) => [String(k), v])
    } catch {
      /* IndexedDB unavailable (private mode) */
    }
  }
  return { app: 'manaforge', kind: 'backup', version: 1, createdAt: new Date().toISOString(), localStorage: ls, games }
}

export async function downloadBackup(): Promise<BackupSummary> {
  const b = await createBackup()
  const blob = new Blob([JSON.stringify(b)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `commandzone-backup-${b.createdAt.slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return summarize(b)
}

function parseState<T>(raw: string | undefined): T | undefined {
  if (!raw) return undefined
  try {
    return (JSON.parse(raw) as { state?: T }).state
  } catch {
    return undefined
  }
}

export function summarize(b: Backup): BackupSummary {
  const decks = parseState<{ decks?: unknown[] }>(b.localStorage['mf-decks'])?.decks?.length ?? 0
  const favs = parseState<{ favs?: Record<string, unknown[]> }>(b.localStorage['mf-print-favs'])?.favs
  const players = parseState<{ players?: unknown[] }>(b.localStorage['mf-players'])?.players?.length ?? 0
  return {
    decks,
    favorites: favs ? Object.values(favs).reduce((n, l) => n + l.length, 0) : 0,
    players,
    games: b.games.length,
    keys: Object.keys(b.localStorage).length,
  }
}

export async function readBackupFile(file: File): Promise<Backup> {
  let data: Partial<Backup>
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.')
  }
  if (data?.app !== 'manaforge' || data.kind !== 'backup' || typeof data.localStorage !== 'object' || !data.localStorage) {
    throw new Error('Das ist kein Command-Zone-Backup.')
  }
  return { app: 'manaforge', kind: 'backup', version: 1, createdAt: data.createdAt ?? '', localStorage: data.localStorage, games: Array.isArray(data.games) ? data.games : [] }
}

/**
 * Restore a backup. Decks from the file go into the account (as edited now, so they also win over
 * an earlier deletion); nothing in the account is deleted. `replace` takes over favourites, players
 * and device settings from the file, `merge` only adds what is missing.
 * Reload afterwards (after `flushSync`) so the device settings apply.
 */
export async function restoreBackup(b: Backup, mode: 'replace' | 'merge'): Promise<void> {
  const state = <T,>(k: string) => parseState<T>(b.localStorage[k])
  const decks = (state<{ decks?: Deck[] }>('mf-decks')?.decks ?? []).filter((d) => d?.id && Array.isArray(d.cards))
  if (decks.length) {
    const now = Date.now()
    const restored = decks.map((d, i) => ({ ...d, updatedAt: Math.max(now - i, (d.updatedAt ?? 0) + 1) }))
    const ids = new Set(restored.map((d) => d.id))
    useDecks.setState((s) => ({
      decks: [...restored, ...s.decks.filter((d) => !ids.has(d.id))],
      deleted: s.deleted.filter((id) => !ids.has(id)),
      trash: s.trash.filter((t) => !ids.has(t.deck.id)),
    }))
  }
  const favs = state<{ favs?: Record<string, { id: string }[]> }>('mf-print-favs')?.favs
  if (favs) {
    const cur = usePrints.getState().favs as Record<string, { id: string }[]>
    const next: Record<string, { id: string }[]> = mode === 'replace' ? { ...cur, ...favs } : { ...cur }
    if (mode === 'merge')
      for (const [k, list] of Object.entries(favs)) {
        const have = new Set((next[k] ?? []).map((x) => x.id))
        next[k] = [...(next[k] ?? []), ...list.filter((x) => !have.has(x.id))]
      }
    usePrints.setState({ favs: next } as never)
  }
  const fav = state<Record<string, unknown>>('mf-favorites')
  if (fav?.cards) {
    const cur = useFavorites.getState() as unknown as { cards: Record<string, unknown> }
    useFavorites.setState({ cards: mode === 'replace' ? { ...cur.cards, ...(fav.cards as object) } : { ...(fav.cards as object), ...cur.cards } } as never)
  }
  const pl = state<{ players?: { id: string }[]; me?: unknown }>('mf-players')
  if (pl?.players) {
    const cur = usePlayers.getState() as unknown as { players: { id: string }[]; me?: unknown }
    const ids = new Set(cur.players.map((p) => p.id))
    usePlayers.setState({ players: [...cur.players, ...pl.players.filter((p) => !ids.has(p.id))], ...(mode === 'replace' && pl.me ? { me: pl.me } : {}) } as never)
  }
  // device data
  const incoming = Object.entries(b.localStorage).filter(([k]) => k.startsWith(PREFIX) && !EXCLUDED(k) && !ACCOUNT_KEYS.has(k))
  for (const [k, v] of incoming) if (mode === 'replace' || localStorage.getItem(k) == null) localStorage.setItem(k, v)
  const store = gamesStore()
  if (store) {
    if (mode === 'replace') await clear(store).catch(() => undefined)
    if (b.games.length) await setMany(b.games as [IDBValidKey, unknown][], store)
  }
}

// ------------------------------------------------------------------ caches

export interface StorageInfo {
  usage?: number
  quota?: number
  persisted?: boolean
}

export async function storageInfo(): Promise<StorageInfo> {
  try {
    const est = await navigator.storage?.estimate?.()
    const persisted = await navigator.storage?.persisted?.()
    return { usage: est?.usage, quota: est?.quota, persisted }
  } catch {
    return {}
  }
}

/** Ask the browser not to evict this device's data (saved games, own artworks). */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

/** Clears image/API caches and the IndexedDB card cache. Decks, favourites and games stay. */
export async function clearCaches(): Promise<void> {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i)
    if (k?.startsWith('mf-cache-')) localStorage.removeItem(k)
  }
  if (hasIdb) {
    await clear(createStore('manaforge-cards', 'cards')).catch(() => undefined)
  }
  if (typeof caches !== 'undefined') {
    const names = await caches.keys()
    // keep the precache (app shell) so the app still works offline
    await Promise.all(names.filter((n) => !n.includes('precache')).map((n) => caches.delete(n)))
  }
}

export function formatBytes(n?: number): string {
  if (n == null) return '–'
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
  return `${(n / 1024 / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 2 })} GB`
}
