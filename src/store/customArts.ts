/**
 * Custom artworks: metadata in localStorage (zustand), pictures in IndexedDB:
 *   src:<id>     the uploaded picture (downscaled to ≤ 2400 px)
 *   render:<id>  the finished card (JPEG, print resolution)
 * Rendered cards are exposed as object URLs (useCustomArtUrl) so they work in <img>, the print
 * file and the image export. Pictures stay on this device (not synced to the account).
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createStore, del, get, set as idbSet } from 'idb-keyval'
import { uid } from '@/lib/id'
import type { CustomArt } from '@/lib/customArt/types'

const hasIdb = typeof indexedDB !== 'undefined'
const store = hasIdb ? createStore('manaforge-custom-art', 'blobs') : undefined
const memBlobs = new Map<string, Blob>()

async function putBlob(key: string, blob: Blob) {
  memBlobs.set(key, blob)
  if (store) await idbSet(key, blob, store)
}
export async function getBlob(key: string): Promise<Blob | undefined> {
  const m = memBlobs.get(key)
  if (m) return m
  if (!store) return undefined
  const b = (await get(key, store)) as Blob | undefined
  if (b) memBlobs.set(key, b)
  return b
}
async function delBlob(key: string) {
  memBlobs.delete(key)
  if (store) await del(key, store)
}

interface State {
  arts: CustomArt[]
  /** render object URLs (runtime only) */
  urls: Record<string, string>
  /** bumps when a render changes – for cache keys */
  versions: Record<string, number>
  /** files.source: new picture, null = none (uses the card's own art), undefined = keep */
  save: (art: Omit<CustomArt, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }, files: { source?: Blob | null; render: Blob }) => Promise<CustomArt>
  duplicate: (id: string) => Promise<CustomArt | undefined>
  remove: (id: string) => Promise<void>
  byId: (id: string) => CustomArt | undefined
  forCard: (oracleId: string | undefined, name: string) => CustomArt[]
}

export const useCustomArts = create<State>()(
  persist(
    (setState, getState) => ({
      arts: [],
      urls: {},
      versions: {},
      save: async (input, files) => {
        const now = Date.now()
        const prev = input.id ? getState().arts.find((a) => a.id === input.id) : undefined
        const art: CustomArt = { ...input, id: prev?.id ?? input.id ?? uid('art'), createdAt: prev?.createdAt ?? now, updatedAt: now } as CustomArt
        if (files.source) await putBlob(`src:${art.id}`, files.source)
        else if (files.source === null) await delBlob(`src:${art.id}`)
        await putBlob(`render:${art.id}`, files.render)
        const old = getState().urls[art.id]
        if (old) URL.revokeObjectURL(old)
        const url = URL.createObjectURL(files.render)
        setState((s) => ({
          arts: prev ? s.arts.map((a) => (a.id === art.id ? art : a)) : [art, ...s.arts],
          urls: { ...s.urls, [art.id]: url },
          versions: { ...s.versions, [art.id]: (s.versions[art.id] ?? 0) + 1 },
        }))
        return art
      },
      duplicate: async (id) => {
        const a = getState().arts.find((x) => x.id === id)
        if (!a) return undefined
        const [source, render] = await Promise.all([getBlob(`src:${id}`), getBlob(`render:${id}`)])
        if (!render) return undefined
        const { id: _drop, createdAt: _c, updatedAt: _u, ...rest } = a
        void _drop
        void _c
        void _u
        return getState().save({ ...rest, name: rest.name }, { source: source ?? null, render })
      },
      remove: async (id) => {
        const url = getState().urls[id]
        if (url) URL.revokeObjectURL(url)
        setState((s) => {
          const urls = { ...s.urls }
          delete urls[id]
          return { arts: s.arts.filter((a) => a.id !== id), urls }
        })
        await Promise.all([delBlob(`src:${id}`), delBlob(`render:${id}`)])
      },
      byId: (id) => getState().arts.find((a) => a.id === id),
      forCard: (oracleId, name) => getState().arts.filter((a) => (oracleId && a.oracleId === oracleId) || a.oracleName === name),
    }),
    { name: 'mf-custom-arts', version: 1, partialize: (s) => ({ arts: s.arts }) },
  ),
)

const loading = new Set<string>()
/** Load the rendered card of an artwork as object URL (once). */
export async function ensureCustomArtUrl(id: string): Promise<string | undefined> {
  const have = useCustomArts.getState().urls[id]
  if (have) return have
  if (loading.has(id)) return undefined
  loading.add(id)
  try {
    const blob = await getBlob(`render:${id}`)
    if (!blob) return undefined
    const url = URL.createObjectURL(blob)
    useCustomArts.setState((s) => ({ urls: { ...s.urls, [id]: url } }))
    return url
  } finally {
    loading.delete(id)
  }
}

/** Object URL of a rendered custom card (undefined while loading or when missing on this device). */
export function useCustomArtUrl(id: string | undefined): string | undefined {
  const url = useCustomArts((s) => (id ? s.urls[id] : undefined))
  const exists = useCustomArts((s) => (id ? s.arts.some((a) => a.id === id) : false))
  useEffect(() => {
    if (id && !url && exists) void ensureCustomArtUrl(id)
  }, [id, url, exists])
  return url
}

export function customRenderBlob(id: string) {
  return getBlob(`render:${id}`)
}
export function customSourceBlob(id: string) {
  return getBlob(`src:${id}`)
}

/** Rendered custom card for a deck entry: url + which face it replaces; `pending` while loading from IndexedDB. */
export function useCustomArtImage(id: string | undefined): { url?: string; face: number; pending: boolean } {
  const art = useCustomArts((s) => (id ? s.arts.find((a) => a.id === id) : undefined))
  const url = useCustomArtUrl(art ? id : undefined)
  return { url, face: art?.face ?? 0, pending: !!art && !url }
}

/** Image of a deck entry as the player sees it: the own artwork when it has one (front face), else the given image. */
export function useDeckCardImage(card: { image?: string; custom?: string } | undefined): string | undefined {
  const own = useCustomArtImage(card?.custom)
  return own.url && own.face === 0 ? own.url : card?.image
}
