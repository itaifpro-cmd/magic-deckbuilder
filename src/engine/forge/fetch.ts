/**
 * Runtime loading of Forge card scripts from GitHub (raw.githubusercontent.com sends CORS `*`).
 * Scripts are cached in memory and IndexedDB (store 'manaforge-forge').
 */
import { createStore, get, set } from 'idb-keyval'

const BASE = 'https://raw.githubusercontent.com/Card-Forge/forge/master/forge-gui/res'
const hasIdb = typeof indexedDB !== 'undefined'
const store = hasIdb ? createStore('manaforge-forge', 'scripts') : undefined
const mem = new Map<string, string | null>()
const inflight = new Map<string, Promise<string | null>>()

/** Forge file name for a card name: lowercase, accents stripped, punctuation removed, spaces → `_`. */
export function forgeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[Ææ]/g, 'ae')
    .toLowerCase()
    .replace(/[''`’",.!?:()]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

/** Candidate script paths for a card (faces = Scryfall face names for DFC/adventure/split). */
export function candidatePaths(name: string, faces?: string[]): string[] {
  const out: string[] = []
  const add = (file: string) => {
    if (!file) return
    const p = `cardsfolder/${file[0]}/${file}.txt`
    if (!out.includes(p)) out.push(p)
  }
  const parts = faces && faces.length > 1 ? faces : name.split(' // ')
  if (parts.length > 1) add(parts.map(forgeFileName).join('_'))
  add(forgeFileName(parts[0]))
  add(forgeFileName(name))
  return out
}

async function fetchText(path: string): Promise<string | null> {
  if (mem.has(path)) return mem.get(path) ?? null
  const running = inflight.get(path)
  if (running) return running
  const p = (async () => {
    if (store) {
      try {
        const cached = await get<string>(path, store)
        if (cached !== undefined) {
          mem.set(path, cached)
          return cached
        }
      } catch {
        /* ignore */
      }
    }
    try {
      const res = await fetch(`${BASE}/${path}`)
      if (res.status === 404) {
        mem.set(path, null)
        if (store) void set(path, null, store).catch(() => undefined)
        return null
      }
      if (!res.ok) return null
      const text = await res.text()
      mem.set(path, text)
      if (store) void set(path, text, store).catch(() => undefined)
      return text
    } catch {
      return null
    }
  })()
  inflight.set(path, p)
  try {
    return await p
  } finally {
    inflight.delete(path)
  }
}

/** Fetch the script text for a card, trying the known file name variants. */
export async function fetchCardScript(name: string, faces?: string[]): Promise<string | null> {
  for (const path of candidatePaths(name, faces)) {
    const t = await fetchText(path)
    if (t) return t
  }
  return null
}

export async function fetchTokenScript(tokenScript: string): Promise<string | null> {
  return fetchText(`tokenscripts/${tokenScript}.txt`)
}

/** Run async jobs with limited concurrency. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}
