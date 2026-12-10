/** Picture helpers for custom artworks (loading, downscaling, finding an official scan to build on). */
import { imageById, searchCards, type ScryfallCard } from '@/lib/scryfall'

export type Picture = ImageBitmap | HTMLImageElement

export const MAX_SOURCE_PX = 2400

export async function pictureFromBlob(blob: Blob): Promise<Picture> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob)
    } catch {
      /* fall through (e.g. SVG) */
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'))
      img.src = url
    })
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
}

export function pictureSize(p: Picture) {
  return p instanceof HTMLImageElement ? { w: p.naturalWidth || p.width, h: p.naturalHeight || p.height } : { w: p.width, h: p.height }
}

/** Keep the upload reasonably small: ≤ 2400 px on the long side, JPEG unless it needs transparency. */
export async function normaliseSource(blob: Blob, pic: Picture): Promise<Blob> {
  const { w, h } = pictureSize(pic)
  const long = Math.max(w, h)
  if (long <= MAX_SOURCE_PX && blob.size < 6_000_000 && /^image\/(jpeg|png|webp)$/.test(blob.type)) return blob
  const s = Math.min(1, MAX_SOURCE_PX / long)
  const c = document.createElement('canvas')
  c.width = Math.round(w * s)
  c.height = Math.round(h * s)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(pic, 0, 0, c.width, c.height)
  const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg'
  return await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Bild konnte nicht verkleinert werden'))), type, 0.92))
}

/** Fetch a picture from a URL (needs CORS – Scryfall images work, many other sites don't). */
export async function blobFromUrl(url: string): Promise<Blob> {
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) throw new Error(`Bild nicht gefunden (${res.status})`)
  const blob = await res.blob()
  if (!blob.type.startsWith('image/')) throw new Error('Unter dieser Adresse liegt kein Bild')
  return blob
}

export function loadCrossOrigin(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Bild konnte nicht geladen werden'))
    img.src = url
  })
}

const LAYOUT_TYPES = /\b(Planeswalker|Saga|Class|Battle|Case)\b/

/** Is this print a plain M15 card whose art window and name bar we can replace? */
export function scanEligible(c: ScryfallCard) {
  return (
    c.layout === 'normal' &&
    c.frame === '2015' &&
    c.border_color === 'black' &&
    !c.full_art &&
    !c.textless &&
    !c.digital &&
    (c.lang ?? 'en') === 'en' &&
    !LAYOUT_TYPES.test(c.type_line ?? '') &&
    !(c.frame_effects ?? []).some((e) => e !== 'legendary' && e !== 'colorshifted') &&
    !!c.image_uris?.png
  )
}

const scanCache = new Map<string, Promise<ScryfallCard | null>>()
/** The newest plain M15 print of a card (for the "Original" frame), or null. */
export function findScanPrint(card: ScryfallCard): Promise<ScryfallCard | null> {
  if (scanEligible(card)) return Promise.resolve(card)
  if (card.layout !== 'normal' || LAYOUT_TYPES.test(card.type_line ?? '')) return Promise.resolve(null)
  const key = card.oracle_id ?? card.name
  let p = scanCache.get(key)
  if (!p) {
    const q = card.oracle_id ? `oracleid:${card.oracle_id}` : `!"${card.name}"`
    p = searchCards(`${q} frame:2015 border:black lang:en -is:fullart -is:digital`, { unique: 'prints', order: 'released', dir: 'desc' })
      .then((r) => r.data.find(scanEligible) ?? null)
      .catch(() => null)
    scanCache.set(key, p)
  }
  return p
}

export function scanUrl(c: ScryfallCard) {
  return imageById(c.id, 'png')
}

/** Effective print resolution of the picture inside the art window (dpi). */
export function effectiveDpi(pic: Picture, windowFrac: { x0: number; y0: number; x1: number; y1: number }, scale: number) {
  const { w, h } = pictureSize(pic)
  const mmW = 63 * (windowFrac.x1 - windowFrac.x0)
  const mmH = 88 * (windowFrac.y1 - windowFrac.y0)
  // cover scale: picture px per window mm
  const cover = Math.max(mmW / w, mmH / h) * scale
  return Math.round(25.4 / cover)
}
