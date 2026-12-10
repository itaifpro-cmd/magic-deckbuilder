/**
 * Move own artworks between devices: one ZIP with artworks.json + the pictures.
 * Import keeps existing artworks (ids are new when they collide).
 */
import { getBlob, useCustomArts } from '@/store/customArts'
import type { CustomArt } from './types'

interface Manifest {
  app: 'command-zone'
  kind: 'custom-artworks'
  version: 1
  arts: CustomArt[]
}

export async function exportArtworks(arts: CustomArt[]): Promise<Blob> {
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  for (const a of arts) {
    const [src, render] = await Promise.all([getBlob(`src:${a.id}`), getBlob(`render:${a.id}`)])
    if (render) files[`render/${a.id}.jpg`] = new Uint8Array(await render.arrayBuffer())
    if (src) files[`source/${a.id}.${src.type === 'image/png' ? 'png' : 'jpg'}`] = new Uint8Array(await src.arrayBuffer())
  }
  const manifest: Manifest = { app: 'command-zone', kind: 'custom-artworks', version: 1, arts }
  files['artworks.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, 2))
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
}

export async function importArtworks(file: Blob): Promise<number> {
  const { unzipSync } = await import('fflate')
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const raw = files['artworks.json']
  if (!raw) throw new Error('Keine Artwork-Datei von Command Zone')
  const manifest = JSON.parse(new TextDecoder().decode(raw)) as Manifest
  if (manifest.kind !== 'custom-artworks' || !Array.isArray(manifest.arts)) throw new Error('Keine Artwork-Datei von Command Zone')
  const store = useCustomArts.getState()
  let n = 0
  for (const a of manifest.arts) {
    const render = files[`render/${a.id}.jpg`]
    if (!render) continue
    const srcKey = Object.keys(files).find((k) => k.startsWith(`source/${a.id}.`))
    const source = srcKey ? new Blob([files[srcKey] as BlobPart], { type: srcKey.endsWith('.png') ? 'image/png' : 'image/jpeg' }) : null
    const keepId = !store.byId(a.id)
    const { id, createdAt: _c, updatedAt: _u, ...rest } = a
    void _c
    void _u
    await useCustomArts.getState().save(keepId ? { ...rest, id } : rest, { source, render: new Blob([render as BlobPart], { type: 'image/jpeg' }) })
    n++
  }
  return n
}
