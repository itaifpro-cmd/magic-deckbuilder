/**
 * High-resolution card images for printing: fetched from cards.scryfall.io (CORS *),
 * cached in the Cache Storage, rounded corners filled with the border colour and edges
 * extended for bleed. Output: JPEG bytes (≈300 dpi for 63 mm with the PNG source).
 */
import { imageById } from '@/lib/scryfall'
import { customArtIdOf, type Quality } from './printLayout'
import { customRenderBlob } from '@/store/customArts'

const CACHE = 'mf-print-images-v1'

export async function fetchBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => undefined) : undefined
  const hit = await cache?.match(url)
  if (hit) return hit.blob()
  const res = await fetch(url, { mode: 'cors', signal })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  await cache?.put(url, res.clone()).catch(() => undefined)
  return res.blob()
}

/** Source bitmap: PNG (745×1040) with fallback to the large JPG. */
async function sourceBitmap(id: string, back: boolean, quality: Quality, signal?: AbortSignal): Promise<ImageBitmap> {
  const own = customArtIdOf(id)
  if (own) {
    const blob = await customRenderBlob(own)
    if (!blob) throw new Error('Eigenes Artwork fehlt auf diesem Gerät')
    return createImageBitmap(blob)
  }
  const order: ('png' | 'large' | 'normal')[] = quality === 'png' ? ['png', 'large', 'normal'] : ['large', 'normal']
  let last: unknown
  for (const size of order) {
    try {
      return await createImageBitmap(await fetchBlob(imageById(id, size, back), signal))
    } catch (e) {
      if (signal?.aborted) throw e
      last = e
    }
  }
  throw last instanceof Error ? last : new Error('Bild nicht verfügbar')
}

function averageEdgeColour(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number): [number, number, number] {
  const pts: [number, number][] = [
    [0.5, 0.012], [0.3, 0.012], [0.7, 0.012],
    [0.5, 0.988], [0.3, 0.988], [0.7, 0.988],
    [0.015, 0.5], [0.015, 0.3], [0.015, 0.7],
    [0.985, 0.5], [0.985, 0.3], [0.985, 0.7],
  ]
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (const [fx, fy] of pts) {
    const d = ctx.getImageData(Math.round(x0 + fx * w), Math.round(y0 + fy * h), 1, 1).data
    if (d[3] < 200) continue
    r += d[0]
    g += d[1]
    b += d[2]
    n++
  }
  if (!n) return [17, 17, 17]
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
}

/** Replace (semi-)transparent pixels in the four corner squares by the border colour. */
function squareCorners(ctx: CanvasRenderingContext2D, w: number, h: number, [r, g, b]: [number, number, number]) {
  const size = Math.round(w * 0.065)
  for (const [x0, y0] of [[0, 0], [w - size, 0], [0, h - size], [w - size, h - size]]) {
    const img = ctx.getImageData(x0, y0, size, size)
    const d = img.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 255) continue
      d[i] = r
      d[i + 1] = g
      d[i + 2] = b
      d[i + 3] = 255
    }
    ctx.putImageData(img, x0, y0)
  }
}

const processed = new Map<string, Promise<Uint8Array>>()

/** Print-ready JPEG for a card face (cached per id/face/quality/bleed). */
export function printImage(id: string, back: boolean, opts: { quality: Quality; bleed: number; cardW: number }, signal?: AbortSignal): Promise<Uint8Array> {
  const key = `${id}|${back ? 'b' : 'f'}|${opts.quality}|${opts.bleed}|${opts.cardW}`
  const hit = processed.get(key)
  if (hit) return hit
  const p = (async () => {
    const bmp = await sourceBitmap(id, back, opts.quality, signal)
    const w = bmp.width
    const h = bmp.height
    // 1) card alone: square off the transparent rounded corners with the border colour
    const card = document.createElement('canvas')
    card.width = w
    card.height = h
    const cctx = card.getContext('2d', { willReadFrequently: true })!
    cctx.drawImage(bmp, 0, 0)
    bmp.close()
    const edge = averageEdgeColour(cctx, 0, 0, w, h)
    squareCorners(cctx, w, h, edge)
    // 2) final image incl. bleed (edge extension)
    const b = Math.round(opts.bleed * (w / opts.cardW))
    const canvas = document.createElement('canvas')
    canvas.width = w + 2 * b
    canvas.height = h + 2 * b
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = `rgb(${edge.join(',')})`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(card, b, b)
    if (b > 0) {
      const inset = Math.max(1, Math.round(w * 0.003))
      // stretch the outermost pixel rows/columns outwards; corners keep the border colour
      ctx.drawImage(card, 0, inset, w, 1, b, 0, w, b)
      ctx.drawImage(card, 0, h - 1 - inset, w, 1, b, h + b, w, b)
      ctx.drawImage(card, inset, 0, 1, h, 0, b, b, h)
      ctx.drawImage(card, w - 1 - inset, 0, 1, h, w + b, b, b, h)
    }
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((bl) => (bl ? resolve(bl) : reject(new Error('Bild konnte nicht erzeugt werden'))), 'image/jpeg', 0.93))
    return new Uint8Array(await blob.arrayBuffer())
  })()
  p.catch(() => processed.delete(key))
  processed.set(key, p)
  return p
}

/** Run tasks with limited concurrency, reporting progress. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError')
      const i = next++
      out[i] = await fn(items[i], i)
      onProgress?.(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}
