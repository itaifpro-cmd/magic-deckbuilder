/**
 * Backup / restore of everything the app keeps locally:
 *  - all `mf-*` localStorage entries (decks, favourite prints, players, settings, UI prefs …)
 *  - saved games (full GameState) from IndexedDB
 * Never included: the Claude API key (`mf-ai-key`) and pure caches (`mf-cache-*`, IndexedDB card/script caches).
 */
import { clear, createStore, entries, setMany } from 'idb-keyval'

const PREFIX = 'mf-'
// session keys never travel in a backup: who is signed in, whose cache this is and what sync already
// uploaded – restoring them could sign someone out or make sync delete decks in the account
const SESSION_KEYS = new Set(['mf-auth-hint', 'mf-account-owner'])
const EXCLUDED = (k: string) => k === 'mf-ai-key' || k.startsWith('mf-cache-') || k.startsWith('mf-sync-') || SESSION_KEYS.has(k)
const hasIdb = typeof indexedDB !== 'undefined'
const gamesStore = () => (hasIdb ? createStore('manaforge-games', 'games') : undefined)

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
    if (k && k.startsWith(PREFIX) && !EXCLUDED(k)) out.push(k)
  }
  return out.sort()
}

export async function createBackup(): Promise<Backup> {
  const ls: Record<string, string> = {}
  for (const k of backupKeys()) ls[k] = localStorage.getItem(k) ?? ''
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
 * Restore a backup. `replace` wipes the current local data (except API key & caches) first;
 * `merge` keeps existing data: decks are merged by id (newer wins), other keys are only filled when missing.
 * The page must be reloaded afterwards so the stores rehydrate.
 */
export async function restoreBackup(b: Backup, mode: 'replace' | 'merge'): Promise<void> {
  const incoming = Object.entries(b.localStorage).filter(([k]) => k.startsWith(PREFIX) && !EXCLUDED(k))
  if (mode === 'replace') {
    for (const k of backupKeys()) localStorage.removeItem(k)
    for (const [k, v] of incoming) localStorage.setItem(k, v)
  } else {
    for (const [k, v] of incoming) {
      const cur = localStorage.getItem(k)
      if (cur == null) localStorage.setItem(k, v)
      else if (k === 'mf-decks') localStorage.setItem(k, mergeDecks(cur, v))
      else if (k === 'mf-print-favs') localStorage.setItem(k, mergeFavs(cur, v))
    }
  }
  const store = gamesStore()
  if (store) {
    if (mode === 'replace') await clear(store).catch(() => undefined)
    if (b.games.length) await setMany(b.games as [IDBValidKey, unknown][], store)
  }
  const restored = b.localStorage['mf-decks']
  const decks = localStorage.getItem('mf-decks')
  if (restored && decks) localStorage.setItem('mf-decks', reviveDecks(decks, restored))
}

/**
 * Restored decks count as edited now: a deletion that already reached the cloud (tombstone) is
 * older then, so sync uploads the deck again instead of deleting it a second time.
 */
export function reviveDecks(cur: string, restored: string, now = Date.now()): string {
  try {
    const a = JSON.parse(cur) as { state: { decks: { id: string; updatedAt: number }[]; deleted?: string[]; trash?: { deck: { id: string } }[] } }
    const ids = new Set(((JSON.parse(restored) as { state?: { decks?: { id: string }[] } }).state?.decks ?? []).map((d) => d.id))
    a.state.decks = a.state.decks.map((d, i) => (ids.has(d.id) ? { ...d, updatedAt: Math.max(now - i, (d.updatedAt ?? 0) + 1) } : d))
    if (a.state.deleted) a.state.deleted = a.state.deleted.filter((id) => !ids.has(id))
    if (a.state.trash) a.state.trash = a.state.trash.filter((t) => !ids.has(t.deck.id))
    return JSON.stringify(a)
  } catch {
    return cur
  }
}

function mergeDecks(cur: string, inc: string): string {
  try {
    const a = JSON.parse(cur) as { state: { decks: { id: string; updatedAt: number }[] }; version?: number }
    const bDecks = (JSON.parse(inc) as { state?: { decks?: { id: string; updatedAt: number }[] } }).state?.decks ?? []
    const byId = new Map(a.state.decks.map((d) => [d.id, d]))
    for (const d of bDecks) {
      const have = byId.get(d.id)
      if (!have || (d.updatedAt ?? 0) > (have.updatedAt ?? 0)) byId.set(d.id, d)
    }
    a.state.decks = [...byId.values()]
    return JSON.stringify(a)
  } catch {
    return cur
  }
}

function mergeFavs(cur: string, inc: string): string {
  try {
    const a = JSON.parse(cur) as { state: { favs: Record<string, { id: string }[]> } }
    const bFavs = (JSON.parse(inc) as { state?: { favs?: Record<string, { id: string }[]> } }).state?.favs ?? {}
    for (const [k, list] of Object.entries(bFavs)) {
      const have = a.state.favs[k] ?? []
      const ids = new Set(have.map((x) => x.id))
      a.state.favs[k] = [...have, ...list.filter((x) => !ids.has(x.id))]
    }
    return JSON.stringify(a)
  } catch {
    return cur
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

/** Ask the browser not to evict our data (decks live only here). */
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
