/**
 * Renders a custom card on a canvas.
 *
 *  - Standard / Extended Art: built from an official Scryfall scan (the card's own print, or a
 *    print of another card with that frame and colour). Printed texts are cloned away and
 *    re-set, so the frame is exactly the official one – see ./template.ts.
 *  - Full Art / Textless: the modern borderless "full art" look (e.g. Final Fantasy / Secret Lair):
 *    picture over the whole card, white lettering with a black outline directly on the art.
 *
 * Card text, mana and set symbols come from Scryfall; only picture, name and artist are yours.
 */
import { setIconUrl, symbolUrl, type ScryfallCard } from '@/lib/scryfall'
import { INFO_FONT, ITALIC_FONT, loadCardFonts, NAME_FONT, RULES_FONT } from './fonts'
import { barIsDark, cleanBar, cleanBox, findTemplate, GEO, sample, templateSupported, type Template } from './template'
import type { ArtTransform, CustomArt, FrameColor, FrameStyle } from './types'

export { loadCardFonts }
export const CARD_RATIO = 88 / 63

export type RenderSpec = Pick<CustomArt, 'name' | 'oracleName' | 'showOracleName' | 'artist' | 'frame' | 'color' | 'transform' | 'flavorText' | 'face'>

export interface RenderInput {
  card: ScryfallCard
  spec: RenderSpec
  art?: CanvasImageSource & { width: number; height: number }
  /** the picture is the card's own art: on the card's own scan the (sharper) printed art stays */
  artIsDefault?: boolean
  /** unused (kept for callers): scans are looked up by the renderer */
  scan?: CanvasImageSource & { width: number; height: number }
  scanCard?: ScryfallCard
  width?: number
  /** draw the "drop a picture here" placeholder when there is no art (editor only) */
  placeholder?: boolean
}

/** The designs offered today; older saved designs map onto them. */
export type Design = 'original' | 'extended' | 'fullart' | 'textless'
export function designOf(frame: FrameStyle): Design {
  if (frame === 'standard') return 'original'
  if (frame === 'borderless') return 'fullart'
  return frame
}

// ------------------------------------------------------------------ colours

/** Swatch colour of each frame colour (editor UI). */
export const FRAME_SWATCH: Record<Exclude<FrameColor, 'auto'>, string> = {
  W: '#f2eedc',
  U: '#1f78bd',
  B: '#433c39',
  R: '#de4b32',
  G: '#2f8c55',
  M: '#e9c96f',
  A: '#bcc6cc',
  L: '#b9a688',
}

interface Face {
  name: string
  manaCost: string
  typeLine: string
  oracle: string
  flavor: string
  power?: string
  toughness?: string
  loyalty?: string
  defense?: string
  colors: string[]
}

export function faceOf(card: ScryfallCard, face = 0): Face {
  const f = card.card_faces?.[face]
  return {
    name: f?.name ?? card.name,
    manaCost: f?.mana_cost ?? card.mana_cost ?? '',
    typeLine: f?.type_line ?? card.type_line ?? '',
    oracle: f?.oracle_text ?? card.oracle_text ?? '',
    flavor: f?.flavor_text ?? card.flavor_text ?? '',
    power: f ? f.power : card.power,
    toughness: f ? f.toughness : card.toughness,
    loyalty: f ? f.loyalty : card.loyalty,
    defense: f ? f.defense : card.defense,
    colors: f?.colors ?? card.colors ?? [],
  }
}

/** Frame colour the official card would use. */
export function autoColor(card: ScryfallCard, face = 0): Exclude<FrameColor, 'auto'> {
  const f = faceOf(card, face)
  if (/\bLand\b/.test(f.typeLine)) return 'L'
  if (f.colors.length >= 2) return 'M'
  if (f.colors.length === 1) return f.colors[0] as 'W'
  return 'A'
}

/** Is a scan-based frame possible for this card (else the full-art design is used)? */
export function framedSupported(card: ScryfallCard, face = 0) {
  return templateSupported(card, face)
}

// ------------------------------------------------------------------ assets

const imgCache = new Map<string, Promise<HTMLImageElement | null>>()
function loadImage(url: string): Promise<HTMLImageElement | null> {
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

const SYM_RE = /\{[^}]+\}/g
async function loadSymbols(texts: string[]): Promise<Map<string, HTMLImageElement>> {
  const syms = new Set<string>()
  for (const t of texts) for (const m of t.match(SYM_RE) ?? []) syms.add(m)
  const out = new Map<string, HTMLImageElement>()
  await Promise.all(
    [...syms].map(async (s) => {
      const img = await loadImage(symbolUrl(s))
      if (img) out.set(s, img)
    }),
  )
  return out
}

// ------------------------------------------------------------------ helpers

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

function drawArt(ctx: CanvasRenderingContext2D, art: RenderInput['art'], r: Rect, t: ArtTransform) {
  if (!art) return
  const iw = art.width
  const ih = art.height
  const s = Math.max(r.w / iw, r.h / ih) * t.scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.w, r.h)
  ctx.clip()
  ctx.translate(r.x + r.w / 2 + t.x * r.w, r.y + r.h / 2 + t.y * r.h)
  ctx.rotate((t.rotate * Math.PI) / 180)
  ctx.scale(t.flipX ? -1 : 1, 1)
  ctx.drawImage(art, (-iw * s) / 2, (-ih * s) / 2, iw * s, ih * s)
  ctx.restore()
}

function placeholder(ctx: CanvasRenderingContext2D, r: Rect, W: number) {
  const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h)
  g.addColorStop(0, '#2a3140')
  g.addColorStop(1, '#151a23')
  ctx.fillStyle = g
  ctx.fillRect(r.x, r.y, r.w, r.h)
  ctx.fillStyle = 'rgba(255,255,255,.55)'
  ctx.font = `600 ${W * 0.042}px ${INFO_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('Bild hierher ziehen', r.x + r.w / 2, r.y + r.h / 2 - W * 0.02)
  ctx.font = `400 ${W * 0.028}px ${INFO_FONT}`
  ctx.fillText('oder einfügen / auswählen', r.x + r.w / 2, r.y + r.h / 2 + W * 0.03)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, font: (size: number) => string, size: number, maxW: number) {
  let s = size
  for (; s > size * 0.5; s *= 0.97) {
    ctx.font = font(s)
    if (ctx.measureText(text).width <= maxW) break
  }
  ctx.font = font(s)
  return s
}

/** Text style: plain ink, or white with a black outline (full-art cards). */
interface Ink {
  color: string
  outline?: number
}

function putText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: Ink) {
  if (ink.outline) {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.strokeStyle = 'rgba(0,0,0,.95)'
    ctx.lineWidth = ink.outline
    ctx.shadowColor = 'rgba(0,0,0,.55)'
    ctx.shadowBlur = ink.outline * 1.2
    ctx.shadowOffsetY = ink.outline * 0.35
    ctx.strokeText(text, x, y)
    ctx.restore()
  }
  ctx.fillStyle = ink.color
  ctx.fillText(text, x, y)
}

// ------------------------------------------------------------------ rich text (rules / flavor)

type Piece = { kind: 'text'; text: string; italic: boolean } | { kind: 'sym'; sym: string } | { kind: 'gap'; w: number }
type Word = Piece[]

function tokenize(text: string, italicAll = false): Word[][] {
  return text.split('\n').map((para) => {
    const words: Word[] = []
    let word: Word = []
    let italic = italicAll
    let buf = ''
    const flush = () => {
      if (buf) word.push({ kind: 'text', text: buf, italic })
      buf = ''
    }
    for (let i = 0; i < para.length; i++) {
      const ch = para[i]
      if (ch === '{') {
        const end = para.indexOf('}', i)
        if (end > i) {
          flush()
          word.push({ kind: 'sym', sym: para.slice(i, end + 1) })
          i = end
          continue
        }
      }
      if (ch === ' ') {
        flush()
        if (word.length) words.push(word)
        word = []
        continue
      }
      if (!italicAll && ch === '(') {
        flush()
        italic = true
      }
      buf += ch
      if (!italicAll && ch === ')') {
        flush()
        italic = false
      }
    }
    flush()
    if (word.length) words.push(word)
    return words
  })
}

const rulesFont = (size: number, italic: boolean) => (italic ? `italic 400 ${size}px ${ITALIC_FONT}` : `400 ${size}px ${RULES_FONT}`)
/** inline mana symbols: diameter and spacing relative to the font size (as printed) */
const SYM_D = 0.74
const SYM_GAP = 0.06

function wordWidth(ctx: CanvasRenderingContext2D, w: Word, size: number) {
  let x = 0
  for (const p of w) {
    if (p.kind === 'sym') x += size * (SYM_D + SYM_GAP)
    else if (p.kind === 'gap') x += p.w
    else {
      ctx.font = rulesFont(size, p.italic)
      x += ctx.measureText(p.text).width
    }
  }
  return x
}

interface Laid {
  lines: { words: Word[]; width: number }[]
}

function layoutParas(ctx: CanvasRenderingContext2D, paras: Word[][], size: number, maxW: number): Laid[] {
  ctx.font = rulesFont(size, false)
  const space = ctx.measureText(' ').width
  return paras.map((words) => {
    const lines: { words: Word[]; width: number }[] = []
    let cur: Word[] = []
    let w = 0
    for (const word of words) {
      const ww = wordWidth(ctx, word, size)
      if (cur.length && w + space + ww > maxW) {
        lines.push({ words: cur, width: w })
        cur = [word]
        w = ww
      } else {
        w += (cur.length ? space : 0) + ww
        cur.push(word)
      }
    }
    if (cur.length) lines.push({ words: cur, width: w })
    return { lines }
  })
}

function drawWords(ctx: CanvasRenderingContext2D, words: Word[], x: number, baseline: number, size: number, syms: Map<string, HTMLImageElement>, ink: Ink) {
  ctx.font = rulesFont(size, false)
  const space = ctx.measureText(' ').width
  let cx = x
  words.forEach((word, wi) => {
    if (wi) cx += space
    for (const p of word) {
      if (p.kind === 'gap') {
        cx += p.w
      } else if (p.kind === 'sym') {
        const d = size * SYM_D
        const img = syms.get(p.sym)
        const top = baseline - d * 0.93
        if (img) {
          if (ink.outline) {
            ctx.beginPath()
            ctx.arc(cx + size * 0.03 + d / 2, top + d / 2, d / 2 + ink.outline * 0.45, 0, Math.PI * 2)
            ctx.fillStyle = '#000'
            ctx.fill()
          }
          ctx.drawImage(img, cx + size * 0.03, top, d, d)
        } else {
          ctx.font = rulesFont(size, false)
          putText(ctx, p.sym, cx, baseline, ink)
        }
        cx += size * (SYM_D + SYM_GAP)
      } else {
        ctx.font = rulesFont(size, p.italic)
        putText(ctx, p.text, cx, baseline, ink)
        cx += ctx.measureText(p.text).width
      }
    }
  })
}

interface TextBlock {
  size: number
  height: number
  draw: (x: number, top: number) => void
}

/** Lay out rules + flavor text at the largest size (≤ start) that fits maxH. */
function layoutText(ctx: CanvasRenderingContext2D, oracle: string, flavor: string, maxW: number, maxH: number, start: number, syms: Map<string, HTMLImageElement>, ink: Ink, rule: string | null, paraGap = 0.17, endGap = 0, lead = 0.98): TextBlock {
  const rules = oracle ? tokenize(oracle) : []
  const fl = flavor ? tokenize(flavor, true) : []
  // keep room at the end of the last line (P/T on full-art cards)
  const lastP = (fl.length ? fl : rules).at(-1)
  if (endGap && lastP?.length) lastP[lastP.length - 1] = [...lastP[lastP.length - 1], { kind: 'gap', w: endGap }]
  let size = start
  let laidR: Laid[] = []
  let laidF: Laid[] = []
  let height = 0
  const metrics = (s: number) => ({ lh: s * lead, para: s * paraGap, sep: rules.length && fl.length ? s * 0.62 : 0 })
  for (; size > start * 0.35; size *= 0.97) {
    laidR = layoutParas(ctx, rules, size, maxW)
    laidF = layoutParas(ctx, fl, size, maxW)
    const m = metrics(size)
    const hOf = (l: Laid[]) => l.reduce((s, p, i) => s + p.lines.length * m.lh + (i < l.length - 1 ? m.para : 0), 0)
    height = hOf(laidR) + m.sep + hOf(laidF)
    if (height <= maxH) break
  }
  const m = metrics(size)
  return {
    size,
    height,
    draw: (x, top) => {
      // baseline of the first line: cap height below the top of the line box
      let y = top + size * 0.8
      const run = (laid: Laid[]) =>
        laid.forEach((p, i) => {
          for (const line of p.lines) {
            drawWords(ctx, line.words, x, y, size, syms, ink)
            y += m.lh
          }
          if (i < laid.length - 1) y += m.para
        })
      run(laidR)
      if (laidR.length && laidF.length) {
        if (rule) {
          const ly = y - m.lh + size * 0.36 + m.sep / 2
          ctx.save()
          ctx.strokeStyle = rule
          ctx.lineWidth = Math.max(1, size * 0.05)
          ctx.beginPath()
          ctx.moveTo(x + maxW * 0.03, ly)
          ctx.lineTo(x + maxW * 0.97, ly)
          ctx.stroke()
          ctx.restore()
        }
        y += m.sep
      }
      run(laidF)
    },
  }
}

// ------------------------------------------------------------------ symbols

/** Mana cost as printed in the title bar: symbols with the small black drop shadow, right aligned. */
function drawCost(ctx: CanvasRenderingContext2D, cost: string, right: number, cy: number, d: number, syms: Map<string, HTMLImageElement>, outline = 0) {
  const list = cost.match(SYM_RE) ?? []
  const gap = d * 0.065
  let x = right - list.length * (d + gap) + gap
  const start = x
  for (const s of list) {
    ctx.beginPath()
    if (outline) ctx.arc(x + d / 2, cy, d / 2 + outline, 0, Math.PI * 2)
    else ctx.arc(x + d / 2 - d * 0.06, cy + d * 0.06, d / 2, 0, Math.PI * 2)
    ctx.fillStyle = '#0b0a09'
    ctx.fill()
    const img = syms.get(s)
    if (img) ctx.drawImage(img, x, cy - d / 2, d, d)
    x += d + gap
  }
  return list.length ? start : right
}

const RARITY_FILL: Record<string, [string, string]> = {
  common: ['#151515', '#151515'],
  uncommon: ['#5f6d77', '#d7e0e5'],
  rare: ['#9c7a2a', '#f0d684'],
  mythic: ['#b33c0b', '#f6a03c'],
}

async function drawSetSymbol(ctx: CanvasRenderingContext2D, set: string, rarity: string, right: number, cy: number, h: number) {
  const img = await loadImage(setIconUrl(set))
  if (!img || !img.width) return right
  const w = Math.min((img.width / img.height) * h, h * 1.6)
  const hh = w === h * 1.6 ? (img.height / img.width) * w : h
  const x = right - w
  const pad = Math.ceil(h * 0.12)
  const off = document.createElement('canvas')
  off.width = Math.ceil(w + 2 * pad)
  off.height = Math.ceil(hh + 2 * pad)
  const o = off.getContext('2d')!
  for (let a = 0; a < 16; a++) o.drawImage(img, pad + Math.cos((a / 8) * Math.PI) * pad * 0.5, pad + Math.sin((a / 8) * Math.PI) * pad * 0.5, w, hh)
  o.globalCompositeOperation = 'source-in'
  o.fillStyle = rarity === 'common' ? '#f4f1e8' : '#0d0d0d'
  o.fillRect(0, 0, off.width, off.height)
  const inner = document.createElement('canvas')
  inner.width = off.width
  inner.height = off.height
  const i = inner.getContext('2d')!
  i.drawImage(img, pad, pad, w, hh)
  i.globalCompositeOperation = 'source-in'
  const [c0, c1] = RARITY_FILL[rarity] ?? RARITY_FILL.common
  const g = i.createLinearGradient(pad, 0, pad + w, 0)
  g.addColorStop(0, c0)
  g.addColorStop(0.5, c1)
  g.addColorStop(1, c0)
  i.fillStyle = g
  i.fillRect(0, 0, inner.width, inner.height)
  o.globalCompositeOperation = 'source-over'
  o.drawImage(inner, 0, 0)
  ctx.drawImage(off, x - pad, cy - hh / 2 - pad)
  return x
}

function brush(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  // the small paintbrush in front of the artist credit
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-0.75)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(0, s * 0.18, s * 0.16, s * 0.3, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(-s * 0.05, -s * 0.7, s * 0.1, s * 0.62)
  ctx.restore()
}

// ------------------------------------------------------------------ windows

/** Picture window of a design, as fractions of the card (the editor maps drags onto it). */
export function artWindow(frame: FrameStyle): { x0: number; y0: number; x1: number; y1: number } {
  switch (designOf(frame)) {
    case 'original':
      return GEO.art
    case 'extended':
      return GEO.artExtended
    default:
      return { x0: 0, y0: 0, x1: 1, y1: 1 }
  }
}

const RARITY_LETTER: Record<string, string> = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M', special: 'S', bonus: 'B' }

// ------------------------------------------------------------------ entry

export async function renderCustomCard(input: RenderInput): Promise<HTMLCanvasElement> {
  const W = Math.round(input.width ?? 1500)
  const H = Math.round(W * CARD_RATIO)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const { card, spec } = input
  const f = faceOf(card, spec.face)
  await loadCardFonts()
  const syms = await loadSymbols([f.manaCost, f.oracle])
  let design = designOf(spec.frame)

  if (design === 'original' || design === 'extended') {
    const tpl = await findTemplate(card, spec.face, design === 'extended' ? 'extended' : 'standard', spec.color, autoColor(card, spec.face))
    if (tpl) {
      await renderFramed(ctx, W, H, input, f, tpl, design === 'extended', syms)
      return canvas
    }
    design = 'fullart'
  }
  await renderFullArt(ctx, W, H, input, f, design === 'textless', syms)
  return canvas
}

// ------------------------------------------------------------------ framed (official scan)

interface Cleaned {
  canvas: HTMLCanvasElement
  /** cap top of the printed name / type line (px of the scan) */
  nameCap: number
  typeCap: number
  nameDark: boolean
  typeDark: boolean
  frameRgb: readonly [number, number, number]
}
const cleanedInfo = new Map<string, Cleaned>()

/** First row (px) with lettering in a column range – where the printed caps start. */
function capTop(ctx: CanvasRenderingContext2D, W: number, H: number, x0: number, x1: number, y0: number, y1: number) {
  const X0 = Math.round(x0 * W)
  const Y0 = Math.round(y0 * H)
  const w = Math.round((x1 - x0) * W)
  const h = Math.round((y1 - y0) * H)
  const d = ctx.getImageData(X0, Y0, w, h).data
  const L = (i: number) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11
  for (let y = 0; y < h; y++) {
    const vals: number[] = []
    for (let x = 0; x < w; x++) vals.push(L((y * w + x) * 4))
    const s = vals.slice().sort((a, b) => a - b)
    const m = s[s.length >> 1]
    if (vals.filter((v) => Math.abs(v - m) > 60).length > 4) return Y0 + y
  }
  return null
}

function prepareFrame(tpl: Template, opts: { name: 'keep' | 'name' | 'all'; type: boolean; box: boolean; pt: boolean }): Cleaned {
  const key = `${tpl.card.id}|${opts.name}|${opts.type}|${opts.box}|${opts.pt}`
  const hit = cleanedInfo.get(key)
  if (hit) return hit
  const w = tpl.img.naturalWidth
  const h = tpl.img.naturalHeight
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const c = cv.getContext('2d', { willReadFrequently: true })!
  c.drawImage(tpl.img, 0, 0)
  const nameCap = capTop(c, w, h, 0.075, 0.3, GEO.name.ink0, GEO.name.ink1) ?? Math.round(0.0625 * h)
  const typeCap = capTop(c, w, h, 0.075, 0.3, GEO.type.ink0, GEO.type.ink1) ?? Math.round(0.5805 * h)
  const nameDark = barIsDark(c, w, h, GEO.name)
  const typeDark = barIsDark(c, w, h, GEO.type)
  const frameRgb = sample(c, 0.043 * w, 0.72 * h, 0.012 * w, 0.06 * h)
  if (opts.name !== 'keep')
    cleanBar(c, w, h, GEO.name, opts.name === 'all' ? undefined : (ink) => {
      // keep the mana cost: clean only left of the widest gap between name and cost
      let best: [number, number] = [0, 0]
      for (let i = 0, s = -1; i <= ink.length; i++) {
        if (i < ink.length && !ink[i]) {
          if (s < 0) s = i
        } else if (s >= 0) {
          if (i - s > best[1] - best[0]) best = [s, i]
          s = -1
        }
      }
      return best[1] - best[0] > 4 ? best[0] + 2 : ink.length
    })
  if (opts.type) cleanBar(c, w, h, GEO.type)
  if (opts.box) {
    cleanBox(c, w, h, { x0: GEO.box.x0, x1: GEO.box.x1, y0: GEO.box.y0, y1: GEO.ptTop })
    cleanBox(c, w, h, { x0: GEO.box.x0, x1: GEO.ptLeft, y0: GEO.ptTop, y1: GEO.box.y1 })
  }
  if (opts.pt) cleanBar(c, w, h, GEO.pt, undefined, false)
  const out: Cleaned = { canvas: cv, nameCap: nameCap / h, typeCap: typeCap / h, nameDark, typeDark, frameRgb }
  if (cleanedInfo.size > 16) cleanedInfo.delete(cleanedInfo.keys().next().value!)
  cleanedInfo.set(key, out)
  return out
}

/** Cap height of a font as a fraction of its size. */
function capRatio(ctx: CanvasRenderingContext2D, font: (s: number) => string) {
  ctx.font = font(100)
  const m = ctx.measureText('H')
  return (m.actualBoundingBoxAscent || 70) / 100
}

const nameFont = (s: number) => `640 ${s}px ${NAME_FONT}`
const typeFont = (s: number) => `640 ${s}px ${NAME_FONT}`

async function renderFramed(ctx: CanvasRenderingContext2D, W: number, H: number, input: RenderInput, f: Face, tpl: Template, extended: boolean, syms: Map<string, HTMLImageElement>) {
  const { spec, card } = input
  const own = tpl.own
  const printed = own ? faceOf(tpl.card, 0) : null
  const nameText = spec.name || f.name
  const nameChanged = !own || nameText !== printed!.name
  const flavor = spec.flavorText ?? f.flavor
  const boxChanged = !own || (spec.flavorText !== null && spec.flavorText !== printed!.flavor)
  const stat = f.power != null && f.toughness != null ? `${f.power}/${f.toughness}` : undefined
  const prep = prepareFrame(tpl, {
    name: !nameChanged ? 'keep' : own ? 'name' : 'all',
    type: !own,
    box: boxChanged,
    pt: !own && !!stat,
  })
  const px = (fx: number) => fx * W
  const py = (fy: number) => fy * H

  // 1) the official frame
  ctx.fillStyle = '#0c0b0b'
  ctx.fillRect(0, 0, W, H)
  ctx.drawImage(prep.canvas, 0, 0, W, H)

  // 2) picture
  const a = extended ? GEO.artExtended : GEO.art
  const art: Rect = { x: px(a.x0), y: py(a.y0), w: px(a.x1 - a.x0), h: py(a.y1 - a.y0) }
  const keepScanArt = own && input.artIsDefault && spec.transform.scale === 1 && !spec.transform.x && !spec.transform.y && !spec.transform.rotate && !spec.transform.flipX
  if (input.art && !keepScanArt) drawArt(ctx, input.art, art, spec.transform)
  else if (!input.art && input.placeholder && !own) placeholder(ctx, art, W)
  if (extended && !keepScanArt) {
    // the floating title bar sits on top of the picture
    const n = GEO.nameBlock
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(px(n.x0), py(n.y0), px(n.x1 - n.x0), py(n.y1 - n.y0), px(n.r))
    ctx.clip()
    ctx.drawImage(prep.canvas, 0, 0, W, H)
    ctx.restore()
  } else if (input.art && !keepScanArt) {
    ctx.save()
    ctx.strokeStyle = 'rgba(8,7,6,.9)'
    ctx.lineWidth = W * 0.0028
    ctx.strokeRect(art.x, art.y, art.w, art.h)
    ctx.restore()
  }

  // 3) official name line under the title (flavor-name cards)
  if (spec.showOracleName && spec.name && spec.name.trim() !== spec.oracleName) drawNamePlate(ctx, W, H, spec.oracleName, prep.frameRgb, extended)

  // 4) title: name + mana cost
  const nameInk = prep.nameDark ? '#f7f5f0' : '#0f0d0b'
  let costLeft = px(0.925)
  if (!own) costLeft = drawCost(ctx, f.manaCost, px(0.9215), py(0.0752), px(0.0435), syms)
  if (nameChanged) {
    let limit = costLeft - px(0.015)
    if (own) {
      // printed cost still on the bar: stop before it
      limit = px(0.9215) - (f.manaCost.match(SYM_RE)?.length ?? 0) * px(0.0465) - px(0.012)
    }
    const x = px(0.0815)
    const s = fitFont(ctx, nameText, nameFont, py(0.0392), limit - x)
    const capH = capRatio(ctx, nameFont) * py(0.0392)
    ctx.font = nameFont(s)
    ctx.fillStyle = nameInk
    // keep the printed baseline: cap top measured on the scan + cap height of the full-size font
    ctx.fillText(nameText, x, prep.nameCap * H + capH)
  }

  // 5) type line + set symbol
  if (!own) {
    const right = px(0.9235)
    const setLeft = await drawSetSymbol(ctx, card.set, card.rarity, right, py(0.5895), py(0.026))
    const x = px(0.0835)
    const base = py(0.0325)
    const s = fitFont(ctx, f.typeLine, typeFont, base, setLeft - px(0.012) - x)
    const capH = capRatio(ctx, typeFont) * base
    ctx.font = typeFont(s)
    ctx.fillStyle = prep.typeDark ? '#f7f5f0' : '#0f0d0b'
    ctx.fillText(f.typeLine, x, prep.typeCap * H + capH)
  }

  // 6) rules + flavor text
  if (boxChanged) {
    const box = { x: px(0.0765), y: py(0.6285), w: px(0.847), h: py(0.2915) }
    const padX = px(0.0115)
    const maxW = box.w - 2 * padX
    const maxH = box.h - py(0.024)
    const block = layoutText(ctx, f.oracle, flavor, maxW, maxH, py(0.0353), syms, { color: '#0f0d0b' }, 'rgba(40,32,24,.55)')
    block.draw(box.x + padX, box.y + (box.h - block.height) / 2 - py(0.002))
  }

  // 7) power / toughness
  if (!own && stat) {
    const g = GEO.pt
    const s = fitFont(ctx, stat, nameFont, py(0.0425), px(g.x1 - g.x0) * 0.95)
    ctx.font = nameFont(s)
    ctx.fillStyle = '#0f0d0b'
    ctx.textAlign = 'center'
    ctx.fillText(stat, px((g.x0 + g.x1) / 2) + px(0.001), py(0.9262))
    ctx.textAlign = 'left'
  }

  // 8) credits
  ctx.fillStyle = '#0c0b0b'
  const hasBox = !!stat || f.loyalty != null
  ctx.fillRect(px(0.045), py(0.9345), px(hasBox ? 0.7 : 0.91), py(0.052))
  ctx.fillRect(px(0.045), py(0.9505), px(0.91), py(0.036))
  drawInfo(ctx, W, H, own ? tpl.card : card, spec.artist, hasBox ? 0.745 : 0.94, false)
  // rounded card corners exactly as on the scan
  ctx.save()
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(tpl.img, 0, 0, W, H)
  ctx.restore()
}

/**
 * The plate with the official name under the title, as on flavor-name cards (Godzilla series,
 * Universes Beyond, Secret Lair): a dark strip framed in the frame colour, with curved shoulders,
 * white italic name centred.
 */
function drawNamePlate(ctx: CanvasRenderingContext2D, W: number, H: number, text: string, rgb: readonly [number, number, number], extended: boolean) {
  const px = (fx: number) => fx * W
  const py = (fy: number) => fy * H
  const band = `rgb(${rgb.map((v) => Math.round(v)).join(',')})`
  const l = 0.0775
  const r = 0.9225
  const top = extended ? 0.1062 : 0.1125
  const bot = 0.1385
  const sh = 0.029 // shoulder width
  const lw = py(0.0042)
  const path = () => {
    ctx.beginPath()
    ctx.moveTo(px(l), py(top))
    ctx.lineTo(px(r), py(top))
    ctx.bezierCurveTo(px(r - sh * 0.15), py(bot), px(r - sh * 0.6), py(bot), px(r - sh), py(bot))
    ctx.lineTo(px(l + sh), py(bot))
    ctx.bezierCurveTo(px(l + sh * 0.6), py(bot), px(l + sh * 0.15), py(bot), px(l), py(top))
    ctx.closePath()
  }
  ctx.save()
  if (extended) {
    // on extended frames the strip hangs below the floating title bar: give it its own top rim
    ctx.fillStyle = '#0b0a09'
    ctx.fillRect(px(l - 0.006), py(top - 0.0045), px(r - l + 0.012), py(0.0065))
    ctx.fillStyle = band
    ctx.fillRect(px(l - 0.006), py(top - 0.003), px(r - l + 0.012), py(0.0032))
  }
  path()
  const g = ctx.createLinearGradient(0, py(top), 0, py(bot))
  g.addColorStop(0, '#262423')
  g.addColorStop(1, '#141312')
  ctx.fillStyle = g
  ctx.fill()
  // rim: black – frame colour – black
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#0b0a09'
  ctx.lineWidth = lw * 2.1
  ctx.stroke()
  ctx.strokeStyle = band
  ctx.lineWidth = lw
  ctx.stroke()
  ctx.restore()
  const size = py(0.0205)
  const font = (s: number) => `italic 500 ${s}px ${ITALIC_FONT}`
  const s = fitFont(ctx, text, font, size, px(r - l - 2 * sh) * 0.94)
  ctx.font = font(s)
  ctx.fillStyle = '#f4f2ee'
  ctx.textAlign = 'center'
  ctx.fillText(text, px(0.5), py((top + bot) / 2) + s * 0.33)
  ctx.textAlign = 'left'
}

// ------------------------------------------------------------------ full art (borderless, text on the art)

async function renderFullArt(ctx: CanvasRenderingContext2D, W: number, H: number, input: RenderInput, f: Face, textless: boolean, syms: Map<string, HTMLImageElement>) {
  const { spec, card } = input
  const px = (fx: number) => fx * W
  const py = (fy: number) => fy * H
  const flavor = spec.flavorText ?? f.flavor
  const white: Ink = { color: '#ffffff', outline: py(0.0046) }

  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(0, 0, W, H)
  const art: Rect = { x: 0, y: 0, w: W, h: H }
  if (input.art) drawArt(ctx, input.art, art, spec.transform)
  else if (input.placeholder) placeholder(ctx, art, W)

  // bottom: the black strip with the collector info (with a soft fade into the picture)
  const solid = py(0.928)
  const fade = ctx.createLinearGradient(0, py(0.885), 0, solid)
  fade.addColorStop(0, 'rgba(10,10,10,0)')
  fade.addColorStop(1, 'rgba(10,10,10,.85)')
  ctx.fillStyle = fade
  ctx.fillRect(0, py(0.885), W, solid - py(0.885))
  ctx.fillStyle = '#0a0a0a'
  ctx.fillRect(0, solid, W, H - solid)

  // title (measured on official full-art cards, e.g. Final Fantasy / Secret Lair)
  const left = px(0.0835)
  const costLeft = drawCost(ctx, f.manaCost, px(0.927), py(0.075), px(0.051), syms, py(0.0026))
  const nameText = spec.name || f.name
  const ns = fitFont(ctx, nameText, nameFont, py(0.045), costLeft - px(0.025) - left)
  ctx.font = nameFont(ns)
  putText(ctx, nameText, left, py(0.0894), { color: '#fff', outline: ns * 0.15 })
  if (spec.showOracleName && spec.name && spec.name.trim() !== spec.oracleName) {
    const font = (z: number) => `italic 700 ${z}px ${ITALIC_FONT}`
    const s = fitFont(ctx, spec.oracleName, font, py(0.0265), px(0.8))
    putText(ctx, spec.oracleName, left + px(0.002), py(0.1327), { color: '#fff', outline: s * 0.17 })
  }

  // bottom up: P/T, rules text, type line
  const stat = f.power != null && f.toughness != null ? `${f.power}/${f.toughness}` : (f.loyalty ?? f.defense)
  const lastBaseline = py(0.905)
  let typeBaseline: number
  if (!textless && (f.oracle || flavor)) {
    // the last line keeps room for the P/T next to it
    const block = layoutText(ctx, f.oracle, flavor, px(0.835), py(0.36), py(0.0291), syms, white, 'rgba(255,255,255,.7)', 0.32, stat ? px(0.14) : 0, 1.11)
    const lh = block.size * 1.11
    const top = lastBaseline - block.height + lh - block.size * 0.8
    block.draw(left, top)
    typeBaseline = top + block.size * 0.8 - py(0.047)
  } else typeBaseline = py(0.905)
  const ts = fitFont(ctx, f.typeLine, typeFont, py(0.0325), px(stat && textless ? 0.7 : 0.84))
  ctx.font = typeFont(ts)
  putText(ctx, f.typeLine, left, typeBaseline, { color: '#fff', outline: ts * 0.15 })
  if (stat) {
    const ss = py(0.044)
    ctx.font = nameFont(ss)
    ctx.textAlign = 'right'
    putText(ctx, stat, px(0.9), py(0.9106), { color: '#fff', outline: ss * 0.13 })
    ctx.textAlign = 'left'
  }
  drawInfo(ctx, W, H, card, spec.artist, 0.94, true)
}

// ------------------------------------------------------------------ info line

function drawInfo(ctx: CanvasRenderingContext2D, W: number, H: number, card: ScryfallCard, artist: string, rightLimit: number, fullArt: boolean) {
  const s = H * (fullArt ? 0.0128 : 0.0118)
  const x = W * (fullArt ? 0.064 : 0.058)
  const y1 = H * (fullArt ? 0.9465 : 0.9525)
  const y2 = H * (fullArt ? 0.9655 : 0.9665)
  ctx.save()
  ctx.fillStyle = '#f1efe9'
  ctx.font = `600 ${s}px ${INFO_FONT}`
  const num = String(card.collector_number ?? '').padStart(4, '0')
  ctx.fillText(`${RARITY_LETTER[card.rarity] ?? ''} ${num}`.trim(), x, y1)
  const setTxt = `${card.set.toUpperCase()} • DE`
  ctx.fillText(setTxt, x, y2)
  const bx = x + ctx.measureText(setTxt).width + s * 0.9
  brush(ctx, bx, y2 - s * 0.32, s * 0.9, '#f1efe9')
  const name = (artist || 'Unbekannt').toUpperCase()
  const maxArtist = W * rightLimit - (bx + s * 0.8) - W * 0.02
  const a = fitFont(ctx, name, (z) => `600 ${z}px ${INFO_FONT}`, s * 1.02, Math.max(W * 0.15, maxArtist))
  ctx.font = `600 ${a}px ${INFO_FONT}`
  ctx.fillText(name, bx + s * 0.8, y2)
  ctx.font = `400 ${s * 0.9}px ${INFO_FONT}`
  ctx.textAlign = 'right'
  ctx.globalAlpha = 0.8
  ctx.fillText('Proxy – nicht zum Verkauf', W * (fullArt ? 0.936 : 0.942), y2)
  ctx.restore()
}
