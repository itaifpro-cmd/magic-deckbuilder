/**
 * Official frames from real card scans.
 *
 * Instead of painting a frame ourselves, every framed design starts from an official Scryfall scan:
 * the card's own print when it exists in that frame and colour, otherwise a print of another card
 * with the same frame, colour and layout (creature or not, legendary or not). Printed texts are
 * removed by cloning the clean parts of the same bar / text box over them, so the frame itself
 * (colours, textures, rims, holo stamp) stays exactly the official one.
 */
import { imageById, searchCards, type ScryfallCard } from '@/lib/scryfall'
import type { FrameColor } from './types'

export type TemplateStyle = 'standard' | 'extended'

export interface Template {
  card: ScryfallCard
  img: HTMLImageElement
  /** the scan is a print of the card itself (texts can stay) */
  own: boolean
}

const LAYOUT_TYPES = /\b(Planeswalker|Saga|Class|Battle|Case|Siege)\b/
const ALLOWED_EFFECTS: Record<TemplateStyle, Set<string>> = {
  standard: new Set(['legendary']),
  extended: new Set(['legendary', 'extendedart']),
}

function faceType(card: ScryfallCard, face: number) {
  return card.card_faces?.[face]?.type_line ?? card.type_line ?? ''
}

/** Can this card be shown in a scan-based frame at all? (Planeswalkers, Sagas, … have own frames.) */
export function templateSupported(card: ScryfallCard, face = 0) {
  return !LAYOUT_TYPES.test(faceType(card, face))
}

function eligible(c: ScryfallCard, style: TemplateStyle) {
  const fx = c.frame_effects ?? []
  return (
    c.layout === 'normal' &&
    c.frame === '2015' &&
    c.border_color === 'black' &&
    !c.full_art &&
    !c.textless &&
    !c.digital &&
    !c.oversized &&
    (c.lang ?? 'en') === 'en' &&
    !LAYOUT_TYPES.test(c.type_line ?? '') &&
    fx.every((e) => ALLOWED_EFFECTS[style].has(e)) &&
    (style === 'extended') === fx.includes('extendedart') &&
    !!c.image_uris?.png
  )
}

const textLen = (c: ScryfallCard) => (c.oracle_text ?? '').length + (c.flavor_text ?? '').length * 1.5 + (c.type_line ?? '').length * 2

/** Frame colour of a print as the template search understands it. */
function colorQuery(color: Exclude<FrameColor, 'auto'>, card: ScryfallCard) {
  switch (color) {
    case 'M':
      return 'c>=2 -is:hybrid -t:land'
    case 'A':
      return 'c=c t:artifact -t:land'
    case 'L': {
      const id = (card.color_identity ?? []).join('').toLowerCase()
      return `t:land -t:creature id=${id || 'c'}`
    }
    default:
      return `c=${color.toLowerCase()} -t:land`
  }
}

const cache = new Map<string, Promise<Template | null>>()
const imgCache = new Map<string, Promise<HTMLImageElement | null>>()

function loadImg(url: string) {
  let p = imgCache.get(url)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = url
    })
    imgCache.set(url, p)
  }
  return p
}

/**
 * Frames changed slightly over the years (e.g. 2020 extended art has a lower type line). Only
 * scans whose type line sits where we expect it are used: the black rim below the type bar
 * must be at 61.9 % of the card height.
 */
function geometryOk(img: HTMLImageElement) {
  const w = img.naturalWidth
  const h = img.naturalHeight
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const c = cv.getContext('2d', { willReadFrequently: true })!
  c.drawImage(img, 0, 0)
  const x0 = Math.round(0.15 * w)
  const y0 = Math.round(0.59 * h)
  const ww = Math.round(0.45 * w)
  const hh = Math.round(0.07 * h)
  const d = c.getImageData(x0, y0, ww, hh).data
  let last = -1
  for (let y = 0; y < hh; y++) {
    let sum = 0
    for (let x = 0; x < ww; x += 2) sum += lum(d, (y * ww + x) * 4)
    if (sum / Math.ceil(ww / 2) < 45) last = y
  }
  return last >= 0 && Math.abs((y0 + last) / h - 0.6192) < 0.005
}

async function withImage(card: ScryfallCard | undefined | null, own: boolean): Promise<Template | null> {
  if (!card) return null
  const img = await loadImg(imageById(card.id, 'png'))
  return img && geometryOk(img) ? { card, img, own } : null
}

/** First candidate whose scan has the expected geometry (at most a few downloads). */
async function firstUsable(list: ScryfallCard[], own: boolean) {
  for (const c of list.slice(0, 4)) {
    const t = await withImage(c, own)
    if (t) return t
  }
  return null
}

/**
 * Find the official scan a frame is built from.
 * `color` is the frame colour the user picked ('auto' = the card's own colour).
 */
export function findTemplate(card: ScryfallCard, face: number, style: TemplateStyle, color: FrameColor, natural: Exclude<FrameColor, 'auto'>): Promise<Template | null> {
  if (!templateSupported(card, face)) return Promise.resolve(null)
  const want = color === 'auto' ? natural : color
  const type = faceType(card, face)
  const f = card.card_faces?.[face]
  const creature = (f ? f.power : card.power) != null
  const vehicle = /\bVehicle\b/.test(type)
  const legendary = /\bLegendary\b/.test(type)
  const key = [card.oracle_id ?? card.name, face, style, want, creature, vehicle, legendary].join('|')
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      const ok = (c: ScryfallCard) => eligible(c, style)
      // 1) the card's own print in this frame (exact texts, set symbol and all)
      if (want === natural && !card.card_faces) {
        const self = ok(card) ? await withImage(card, true) : null
        if (self) return self
        const q = card.oracle_id ? `oracleid:${card.oracle_id}` : `!"${card.name}"`
        const own = await searchCards(`${q} frame:2015 border:black lang:en ${style === 'extended' ? 'is:extendedart' : '-is:extendedart'} -is:fullart -is:digital`, {
          unique: 'prints',
          order: 'released',
          dir: 'desc',
        }).catch(() => null)
        const hit = await firstUsable((own?.data ?? []).filter(ok), true)
        if (hit) return hit
      }
      // 2) another card with the same frame (shortest text = least to clean up)
      const parts = [
        'frame:2015 border:black lang:en game:paper -is:fullart -is:digital -is:textless -is:promo -is:serialized',
        '(st:expansion or st:core or st:commander or st:masters or st:draft_innovation) year>=2023',
        style === 'extended' ? 'is:extendedart' : '-is:extendedart',
        colorQuery(want, card),
        creature ? (vehicle ? 't:vehicle' : 't:creature -t:vehicle') : '-t:creature -t:vehicle',
        legendary ? 'frame:legendary' : '-frame:legendary',
        '-t:planeswalker -t:saga -t:class -t:battle -t:case -is:dfc',
      ]
      const res = await searchCards(parts.join(' '), { unique: 'prints', order: 'released', dir: 'desc' }).catch(() => null)
      const list = (res?.data ?? []).filter(ok).sort((a, b) => textLen(a) - textLen(b))
      return firstUsable(list, false)
    })().catch(() => null)
    cache.set(key, p)
    void p.then((t) => {
      if (!t) cache.delete(key)
    })
  }
  return p
}

// ------------------------------------------------------------------ geometry (fractions of the card)

/** Measured on 2015-frame scans (2020+ for extended). */
export const GEO = {
  /** picture window */
  art: { x0: 0.0775, y0: 0.1125, x1: 0.9225, y1: 0.5565 },
  artExtended: { x0: 0, y0: 0.0285, x1: 1, y1: 0.568 },
  /** name bar block incl. rims (extended: drawn again over the picture) */
  nameBlock: { x0: 0.039, y0: 0.0284, x1: 0.9597, y1: 0.1144, r: 0.016 },
  name: { x0: 0.07, x1: 0.93, y0: 0.047, y1: 0.103, ink0: 0.056, ink1: 0.095 },
  type: { x0: 0.075, x1: 0.93, y0: 0.562, y1: 0.622, ink0: 0.574, ink1: 0.608 },
  box: { x0: 0.08, x1: 0.92, y0: 0.6305, y1: 0.917 },
  pt: { x0: 0.8, x1: 0.92, y0: 0.889, y1: 0.941, ink0: 0.897, ink1: 0.934 },
  /** below this the P/T box covers the right part of the text box */
  ptTop: 0.884,
  ptLeft: 0.765,
}

// ------------------------------------------------------------------ cleaning

const lum = (d: Uint8ClampedArray, i: number) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11

function median(values: number[]) {
  const s = values.slice().sort((a, b) => a - b)
  return s[s.length >> 1] ?? 0
}

/**
 * Mark columns that contain glyphs: pixels clearly off the local background (median of the
 * surrounding ±32 px), so bars with a metallic gradient (artifacts) work as well as flat ones.
 */
function inkColumns(data: ImageData, ink0: number, ink1: number, local: boolean, threshold = 40) {
  const { width: w, height: h, data: d } = data
  const cols = new Array<number>(w).fill(0)
  const L = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) L[i] = lum(d, i * 4)
  for (let y = ink0; y < ink1; y++) {
    if (!local) {
      // small plates (P/T box): one background per row
      const v: number[] = []
      for (let x = 0; x < w; x++) v.push(L[y * w + x])
      const m = median(v)
      for (let x = 0; x < w; x++) if (Math.abs(L[y * w + x] - m) > threshold) cols[x]++
      continue
    }
    // background = median of a neighbourhood that also reaches 7 rows up and down, so long
    // horizontal strokes (the "—" of a type line) are not mistaken for background
    const rows = [y, Math.max(0, y - 7), Math.min(h - 1, y + 7)]
    for (let x = 0; x < w; x++) {
      const win: number[] = []
      for (const ry of rows)
        for (let k = -32; k <= 32; k += 4) {
          const xx = Math.min(w - 1, Math.max(0, x + k))
          win.push(L[ry * w + xx])
        }
      if (Math.abs(L[y * w + x] - median(win)) > threshold) cols[x]++
    }
  }
  const ink = cols.map((c) => c > 1)
  // glyph edges are anti-aliased: grow every ink run a little
  const grown = ink.slice()
  for (let x = 0; x < w; x++) if (ink[x]) for (let k = -3; k <= 3; k++) if (x + k >= 0 && x + k < w) grown[x + k] = true
  return grown
}

function runs(flags: boolean[], value: boolean) {
  const out: [number, number][] = []
  for (let i = 0, s = -1; i <= flags.length; i++) {
    if (i < flags.length && flags[i] === value) {
      if (s < 0) s = i
    } else if (s >= 0) {
      out.push([s, i])
      s = -1
    }
  }
  return out
}

/**
 * Remove the text from a horizontal bar: every ink column is replaced by a clean column of the
 * same bar (mirrored tiling of the nearest clean stretch keeps the bar's texture alive).
 * `until` limits cleaning to the part left of a given x (e.g. keep the mana cost).
 */
export function cleanBar(ctx: CanvasRenderingContext2D, W: number, H: number, g: { x0: number; x1: number; y0: number; y1: number; ink0: number; ink1: number }, until?: (ink: boolean[]) => number, local = true) {
  const x0 = Math.round(g.x0 * W)
  const x1 = Math.round(g.x1 * W)
  const y0 = Math.round(g.y0 * H)
  const y1 = Math.round(g.y1 * H)
  const w = x1 - x0
  const h = y1 - y0
  const data = ctx.getImageData(x0, y0, w, h)
  const ink = inkColumns(data, Math.round(g.ink0 * H) - y0, Math.round(g.ink1 * H) - y0, local)
  const limit = until ? until(ink) : w
  const clean = runs(ink, false).filter(([a, b]) => b - a >= 3)
  if (!clean.length) return
  const src = new ImageData(new Uint8ClampedArray(data.data), w, h)
  for (const [a, b] of runs(ink, true)) {
    if (a >= limit) continue
    const end = Math.min(b, limit)
    // nearest clean stretch (prefer the wider one when close)
    let best = clean[0]
    let bestD = Infinity
    for (const c of clean) {
      const d = c[1] <= a ? a - c[1] : c[0] >= end ? c[0] - end : 0
      const score = d - Math.min(c[1] - c[0], 60) * 0.5
      if (score < bestD) {
        bestD = score
        best = c
      }
    }
    const [ca, cb] = best
    const len = cb - ca
    // the bar's shading comes from the clean columns right next to the text (interpolated);
    // its grain from the clean stretch (minus that stretch's own mean)
    // up to 5 clean columns on each side, median per row = robust shading at the run's ends
    const side = (from: number, dir: number) => {
      const out: number[] = []
      for (let x = from; x >= 0 && x < w && out.length < 5 && Math.abs(x - from) < 14; x += dir) if (!ink[x]) out.push(x)
      return out
    }
    const leftCols = side(a - 1, -1)
    const rightCols = side(end, 1)
    const at = (cols: number[], y: number, c: number) => (cols.length ? median(cols.map((x) => src.data[(y * w + x) * 4 + c])) : -1)
    for (let y = 0; y < h; y++) {
      const mean = [0, 0, 0]
      for (let x = ca; x < cb; x++) for (let c = 0; c < 3; c++) mean[c] += src.data[(y * w + x) * 4 + c] / len
      const L = [0, 1, 2].map((c) => at(leftCols, y, c))
      const R = [0, 1, 2].map((c) => at(rightCols, y, c))
      for (let x = a; x < end; x++) {
        const k = (x - a) % (2 * len)
        const sx = k < len ? ca + k : cb - 1 - (k - len)
        const t = (x - a + 1) / (end - a + 1)
        const di = (y * w + x) * 4
        const si = (y * w + sx) * 4
        for (let c = 0; c < 3; c++) {
          const base = L[c] >= 0 && R[c] >= 0 ? L[c] + (R[c] - L[c]) * t : L[c] >= 0 ? L[c] : R[c] >= 0 ? R[c] : mean[c]
          data.data[di + c] = base + (src.data[si + c] - mean[c])
        }
      }
    }
  }
  ctx.putImageData(data, x0, y0)
}

/** Rows of a text box that hold text. */
function inkRows(data: ImageData, threshold = 40) {
  const { width: w, height: h, data: d } = data
  const rows: boolean[] = []
  const means: number[] = []
  for (let y = 0; y < h; y++) {
    const row: number[] = []
    for (let x = 0; x < w; x += 3) row.push(lum(d, (y * w + x) * 4))
    const m = median(row)
    let n = 0
    for (let x = 0; x < w; x++) if (Math.abs(lum(d, (y * w + x) * 4) - m) > threshold) n++
    rows.push(n > 1)
    means.push(row.reduce((p, v) => p + v, 0) / row.length)
  }
  for (let y = 0; y < h; y++) {
    const near: number[] = []
    for (let k = -12; k <= 12; k++) if (k && y + k >= 0 && y + k < h) near.push(means[y + k])
    if (Math.abs(means[y] - median(near)) > 5) rows[y] = true
  }
  const grown = rows.slice()
  for (let y = 0; y < h; y++) if (rows[y]) for (let k = -3; k <= 3; k++) if (y + k >= 0 && y + k < h) grown[y + k] = true
  return grown
}

/** Remove rules / flavor text: text rows are refilled with clean rows of the same box (mirrored tiling). */
export function cleanBox(ctx: CanvasRenderingContext2D, W: number, H: number, r: { x0: number; x1: number; y0: number; y1: number }, donor?: { y0: number; y1: number }) {
  const x0 = Math.round(r.x0 * W)
  const x1 = Math.round(r.x1 * W)
  const y0 = Math.round(r.y0 * H)
  const y1 = Math.round(r.y1 * H)
  const w = x1 - x0
  const h = y1 - y0
  const data = ctx.getImageData(x0, y0, w, h)
  const ink = inkRows(data)
  if (!ink.some(Boolean)) return
  let src = data
  let clean = runs(ink, false).filter(([a, b]) => b - a >= 4)
  if (donor) {
    const dy0 = Math.round(donor.y0 * H)
    const dh = Math.round(donor.y1 * H) - dy0
    src = ctx.getImageData(x0, dy0, w, dh)
    clean = [[0, dh]]
  } else {
    src = new ImageData(new Uint8ClampedArray(data.data), w, h)
  }
  if (!clean.length) return
  const best = clean.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a))
  const [ca, cb] = best
  const len = cb - ca
  for (const [a, b] of runs(ink, true)) {
    for (let y = a; y < b; y++) {
      const k = (y - a) % (2 * len)
      const sy = k < len ? ca + k : cb - 1 - (k - len)
      data.data.set(src.data.subarray(sy * w * 4, (sy + 1) * w * 4), y * w * 4)
    }
  }
  ctx.putImageData(data, x0, y0)
}

/** Mean colour of a small area (for text colour decisions and plate tinting). */
export function sample(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const d = ctx.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data
  let r = 0
  let g = 0
  let b = 0
  const n = d.length / 4
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]
    g += d[i + 1]
    b += d[i + 2]
  }
  return [r / n, g / n, b / n] as const
}

/** Was the printed lettering of a bar white (dark bar) or black? Decided by the glyph pixels. */
export function barIsDark(ctx: CanvasRenderingContext2D, W: number, H: number, g: { x0: number; x1: number; ink0: number; ink1: number }) {
  const x0 = Math.round(g.x0 * W)
  const y0 = Math.round(g.ink0 * H)
  const w = Math.round((g.x1 - g.x0) * W)
  const h = Math.max(1, Math.round((g.ink1 - g.ink0) * H))
  const d = ctx.getImageData(x0, y0, w, h).data
  let light = 0
  let dark = 0
  for (let y = 0; y < h; y++) {
    const v: number[] = []
    for (let x = 0; x < w; x++) v.push(lum(d, (y * w + x) * 4))
    const m = median(v)
    for (const p of v) {
      if (p > m + 50) light++
      else if (p < m - 50) dark++
    }
  }
  return light > dark
}
