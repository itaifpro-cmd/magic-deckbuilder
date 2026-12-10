/**
 * Renders a custom card on a canvas: your picture in a frame modelled on the official Magic
 * frames (M15 standard, Extended Art, Full Art, borderless, textless) – or, with "original",
 * inside the card's own official scan. Card text, mana and set symbols come from Scryfall
 * (official symbol SVGs); only picture, name and artist are yours.
 */
import { setIconUrl, symbolUrl, type ScryfallCard } from '@/lib/scryfall'
import type { ArtTransform, CustomArt, FrameColor, FrameStyle } from './types'

export const CARD_RATIO = 88 / 63
export const FONT = "'Crimson Pro Variable', 'Crimson Pro', Georgia, 'Times New Roman', serif"
const SANS = "'Inter Variable', Inter, 'Segoe UI', Roboto, Arial, sans-serif"

export type RenderSpec = Pick<CustomArt, 'name' | 'oracleName' | 'showOracleName' | 'artist' | 'frame' | 'color' | 'transform' | 'flavorText' | 'face'>

export interface RenderInput {
  card: ScryfallCard
  spec: RenderSpec
  art?: CanvasImageSource & { width: number; height: number }
  /** official scan (for frame "original") */
  scan?: CanvasImageSource & { width: number; height: number }
  /** the print the scan belongs to (collector number / set for the info line) */
  scanCard?: ScryfallCard
  width?: number
  /** draw the "drop a picture here" placeholder when there is no art (editor only) */
  placeholder?: boolean
}

// ------------------------------------------------------------------ palette

interface Pal {
  frame: [string, string]
  bar: string
  box: string
  pin: string
}
const PAL: Record<Exclude<FrameColor, 'auto'>, Pal> = {
  W: { frame: ['#f2eedc', '#d6cdae'], bar: '#f5f2e6', box: '#f2eee1', pin: '#b9b092' },
  U: { frame: ['#1f78bd', '#0b4c82'], bar: '#c9dae9', box: '#d3e1ec', pin: '#6d9bc2' },
  B: { frame: ['#433c39', '#1b1817'], bar: '#c7c2bf', box: '#d3cecb', pin: '#8a827f' },
  R: { frame: ['#de4b32', '#a3281a'], bar: '#f0cdb9', box: '#f2dbcd', pin: '#c77b62' },
  G: { frame: ['#2f8c55', '#135a31'], bar: '#c7d9c8', box: '#d6e3d4', pin: '#73a283' },
  M: { frame: ['#e9c96f', '#b48d2c'], bar: '#f3de98', box: '#f4e7c2', pin: '#c8a24a' },
  A: { frame: ['#bcc6cc', '#7b8790'], bar: '#dfe5e9', box: '#e7ebee', pin: '#97a3aa' },
  L: { frame: ['#b9a688', '#7c6a52'], bar: '#e8ddcc', box: '#efe6d8', pin: '#a59276' },
}

/** Swatch colour of each frame colour (editor UI). */
export const FRAME_SWATCH = Object.fromEntries(Object.entries(PAL).map(([k, v]) => [k, v.frame[0]])) as Record<Exclude<FrameColor, 'auto'>, string>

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

/** Text box / bar tint (lands take the colour of the mana they make). */
function tintFor(card: ScryfallCard, color: Exclude<FrameColor, 'auto'>, face: number): Pal {
  const base = PAL[color]
  if (color !== 'L') return base
  const id = card.color_identity ?? []
  if (id.length === 1) return { ...base, bar: PAL[id[0] as 'W'].bar, box: PAL[id[0] as 'W'].box, pin: PAL[id[0] as 'W'].pin }
  if (id.length >= 2) return { ...base, bar: PAL.M.bar, box: PAL.M.box, pin: PAL.M.pin }
  void face
  return base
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

let fontsReady: Promise<unknown> | undefined
export function loadCardFonts() {
  fontsReady ??= Promise.all([
    document.fonts.load(`700 40px ${FONT}`),
    document.fonts.load(`400 40px ${FONT}`),
    document.fonts.load(`italic 400 40px ${FONT}`),
    document.fonts.load(`600 20px ${SANS}`),
  ]).catch(() => undefined)
  return fontsReady
}

// ------------------------------------------------------------------ helpers

/** Blend two #rrggbb colours (returns #rrggbb so results can be mixed again). */
function mix(hex: string, other: string, t: number) {
  const a = parseInt(hex.slice(1), 16)
  const b = parseInt(other.slice(1), 16)
  const ch = (v: number, s: number) => (v >> s) & 255
  const m = (s: number) => Math.round(ch(a, s) * (1 - t) + ch(b, s) * t)
  return '#' + ((m(16) << 16) | (m(8) << 8) | m(0)).toString(16).padStart(6, '0')
}

function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

let noise: HTMLCanvasElement | undefined
function noisePattern(ctx: CanvasRenderingContext2D) {
  if (!noise) {
    noise = document.createElement('canvas')
    noise.width = noise.height = 160
    const n = noise.getContext('2d')!
    const img = n.createImageData(160, 160)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (Math.random() - 0.5) * 90
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    n.putImageData(img, 0, 0)
  }
  return ctx.createPattern(noise, 'repeat')!
}

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

function drawArt(ctx: CanvasRenderingContext2D, art: RenderInput['art'], r: Rect, t: ArtTransform, blur = 0) {
  if (!art) return
  const iw = art.width
  const ih = art.height
  const s = Math.max(r.w / iw, r.h / ih) * t.scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(r.x, r.y, r.w, r.h)
  ctx.clip()
  if (blur) ctx.filter = `blur(${blur}px)`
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
  ctx.font = `600 ${W * 0.042}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('Bild hierher ziehen', r.x + r.w / 2, r.y + r.h / 2 - W * 0.02)
  ctx.font = `400 ${W * 0.028}px ${FONT}`
  ctx.fillText('oder einfügen / auswählen', r.x + r.w / 2, r.y + r.h / 2 + W * 0.03)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
}

/** M15-style bar (name / type line / P/T): dark rim, bevelled light fill, soft drop shadow. */
function drawBar(ctx: CanvasRenderingContext2D, r: Rect, fill: string, W: number) {
  const rad = r.h * 0.3
  const rim = W * 0.0042
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.5)'
  ctx.shadowBlur = W * 0.008
  ctx.shadowOffsetY = W * 0.003
  rrect(ctx, r.x - rim, r.y - rim, r.w + 2 * rim, r.h + 2 * rim, rad + rim)
  ctx.fillStyle = '#16120f'
  ctx.fill()
  ctx.restore()
  const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h)
  g.addColorStop(0, mix(fill, '#ffffff', 0.45))
  g.addColorStop(0.18, fill)
  g.addColorStop(0.85, mix(fill, '#000000', 0.06))
  g.addColorStop(1, mix(fill, '#000000', 0.22))
  rrect(ctx, r.x, r.y, r.w, r.h, rad)
  ctx.fillStyle = g
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.globalAlpha = 0.18
  ctx.globalCompositeOperation = 'multiply'
  ctx.fillStyle = noisePattern(ctx)
  ctx.fillRect(r.x, r.y, r.w, r.h)
  ctx.restore()
}

// ------------------------------------------------------------------ rich text (rules / flavor)

type Piece = { kind: 'text'; text: string; italic: boolean } | { kind: 'sym'; sym: string }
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

function fontFor(size: number, italic: boolean) {
  return `${italic ? 'italic ' : ''}400 ${size}px ${FONT}`
}

function wordWidth(ctx: CanvasRenderingContext2D, w: Word, size: number) {
  let x = 0
  for (const p of w) {
    if (p.kind === 'sym') x += size * 0.82 + size * 0.06
    else {
      ctx.font = fontFor(size, p.italic)
      x += ctx.measureText(p.text).width
    }
  }
  return x
}

interface Laid {
  lines: { words: Word[]; width: number }[]
  gapAfter: number
}

function layoutParas(ctx: CanvasRenderingContext2D, paras: Word[][], size: number, maxW: number): Laid[] {
  ctx.font = fontFor(size, false)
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
    return { lines, gapAfter: size * 0.38 }
  })
}

function drawWords(ctx: CanvasRenderingContext2D, words: Word[], x: number, baseline: number, size: number, syms: Map<string, HTMLImageElement>, color: string) {
  ctx.font = fontFor(size, false)
  const space = ctx.measureText(' ').width
  let cx = x
  words.forEach((word, wi) => {
    if (wi) cx += space
    for (const p of word) {
      if (p.kind === 'sym') {
        const d = size * 0.82
        const img = syms.get(p.sym)
        const top = baseline - d * 0.86
        if (img) {
          ctx.save()
          ctx.beginPath()
          ctx.arc(cx + d / 2 + size * 0.03, top + d / 2, d / 2, 0, Math.PI * 2)
          ctx.fillStyle = 'rgba(0,0,0,0)'
          ctx.restore()
          ctx.drawImage(img, cx + size * 0.03, top, d, d)
        } else {
          ctx.font = fontFor(size, false)
          ctx.fillStyle = color
          ctx.fillText(p.sym, cx, baseline)
        }
        cx += d + size * 0.06
      } else {
        ctx.font = fontFor(size, p.italic)
        ctx.fillStyle = color
        ctx.fillText(p.text, cx, baseline)
        cx += ctx.measureText(p.text).width
      }
    }
  })
}

/** Rules + flavor text, shrunk until it fits, vertically centred like on printed cards. */
function drawTextBox(ctx: CanvasRenderingContext2D, r: Rect, oracle: string, flavor: string, syms: Map<string, HTMLImageElement>, H: number, pin: string, color = '#141210') {
  const padX = r.w * 0.045
  const padY = r.h * 0.07
  const maxW = r.w - 2 * padX
  const maxH = r.h - 2 * padY
  const rules = oracle ? tokenize(oracle) : []
  const fl = flavor ? tokenize(flavor, true) : []
  let size = H * 0.038
  let laidR: Laid[] = []
  let laidF: Laid[] = []
  let total = 0
  const sep = () => (rules.length && fl.length ? size * 1.0 : 0)
  for (; size > H * 0.011; size *= 0.965) {
    laidR = layoutParas(ctx, rules, size, maxW)
    laidF = layoutParas(ctx, fl, size, maxW)
    const lh = size * 1.17
    const hOf = (l: Laid[]) => l.reduce((s, p, i) => s + p.lines.length * lh + (i < l.length - 1 ? p.gapAfter : 0), 0)
    total = hOf(laidR) + sep() + hOf(laidF)
    if (total <= maxH) break
  }
  const lh = size * 1.17
  let y = r.y + padY + Math.max(0, (maxH - total) / 2) + size * 0.95
  // a single short line without flavor text is centred, like "Counter target spell."
  const centre = !fl.length && laidR.length === 1 && laidR[0].lines.length === 1
  // single short lines are centred horizontally on real cards only for flavor-less vanilla text – keep left aligned
  const draw = (laid: Laid[]) =>
    laid.forEach((p, i) => {
      for (const line of p.lines) {
        drawWords(ctx, line.words, centre ? r.x + (r.w - line.width) / 2 : r.x + padX, y, size, syms, color)
        y += lh
      }
      if (i < laid.length - 1) y += p.gapAfter
    })
  draw(laidR)
  if (rules.length && fl.length) {
    const ly = y - lh + size * 0.55 + sep() / 2 - size * 0.1
    ctx.save()
    ctx.strokeStyle = pin
    ctx.globalAlpha = 0.9
    ctx.lineWidth = Math.max(1, H * 0.0012)
    ctx.beginPath()
    ctx.moveTo(r.x + r.w * 0.06, ly)
    ctx.lineTo(r.x + r.w * 0.94, ly)
    ctx.stroke()
    ctx.restore()
    y += sep()
  }
  draw(laidF)
}

function drawSymbolsRight(ctx: CanvasRenderingContext2D, cost: string, right: number, cy: number, d: number, syms: Map<string, HTMLImageElement>) {
  const list = cost.match(SYM_RE) ?? []
  const gap = d * 0.1
  let x = right - list.length * (d + gap) + gap
  const start = x
  for (const s of list) {
    // official cost symbols sit on a small dark "shadow" offset down-left
    ctx.beginPath()
    ctx.arc(x + d / 2 - d * 0.07, cy + d * 0.07, d / 2, 0, Math.PI * 2)
    ctx.fillStyle = '#0d0b0a'
    ctx.fill()
    const img = syms.get(s)
    if (img) ctx.drawImage(img, x, cy - d / 2, d, d)
    x += d + gap
  }
  return list.length ? start - d * 0.25 : right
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
  const w = (img.width / img.height) * h
  const x = right - w
  const off = document.createElement('canvas')
  const pad = Math.ceil(h * 0.12)
  off.width = Math.ceil(w + 2 * pad)
  off.height = Math.ceil(h + 2 * pad)
  const o = off.getContext('2d')!
  // outline: draw the black shape around
  for (let a = 0; a < 16; a++) {
    const dx = Math.cos((a / 16) * Math.PI * 2) * pad * 0.55
    const dy = Math.sin((a / 16) * Math.PI * 2) * pad * 0.55
    o.drawImage(img, pad + dx, pad + dy, w, h)
  }
  o.globalCompositeOperation = 'source-in'
  o.fillStyle = rarity === 'common' ? '#f4f1e8' : '#0d0d0d'
  o.fillRect(0, 0, off.width, off.height)
  const inner = document.createElement('canvas')
  inner.width = off.width
  inner.height = off.height
  const i = inner.getContext('2d')!
  i.drawImage(img, pad, pad, w, h)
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
  ctx.drawImage(off, x - pad, cy - h / 2 - pad)
  return x - h * 0.25
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxW: number, italic = false, family = FONT) {
  let s = size
  for (; s > size * 0.5; s *= 0.97) {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${s}px ${family}`
    if (ctx.measureText(text).width <= maxW) break
  }
  return s
}

function brush(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  // tiny paintbrush (artist credit icon)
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

// ------------------------------------------------------------------ layouts

const BORDER = 0.034
const BORDER_Y = BORDER / CARD_RATIO

/** Picture window of a frame, as fractions of the card (the editor maps drags onto it). */
export function artWindow(frame: FrameStyle): { x0: number; y0: number; x1: number; y1: number } {
  switch (frame) {
    case 'original':
      return SCAN.art
    case 'borderless':
      return { x0: 0, y0: 0, x1: 1, y1: 1 }
    case 'fullart':
    case 'textless':
      return { x0: BORDER, y0: BORDER_Y, x1: 1 - BORDER, y1: 0.9445 }
    case 'extended':
      return { x0: BORDER, y0: BORDER_Y, x1: 1 - BORDER, y1: 0.5625 }
    default:
      return { x0: 0.0765, y0: 0.1115, x1: 0.9235, y1: 0.5625 }
  }
}

const RARITY_LETTER: Record<string, string> = { common: 'C', uncommon: 'U', rare: 'R', mythic: 'M', special: 'S', bonus: 'B' }

export async function renderCustomCard(input: RenderInput): Promise<HTMLCanvasElement> {
  const W = Math.round(input.width ?? 1500)
  const H = Math.round(W * CARD_RATIO)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const { card, spec } = input
  const f = faceOf(card, spec.face)
  const flavor = spec.flavorText ?? f.flavor
  await loadCardFonts()
  const syms = await loadSymbols([f.manaCost, f.oracle])

  if (spec.frame === 'original' && input.scan) {
    await renderOriginal(ctx, W, H, input, f)
    return canvas
  }

  const color = spec.color === 'auto' ? autoColor(card, spec.face) : spec.color
  const pal = tintFor(card, color, spec.face)
  const frame: FrameStyle = spec.frame === 'original' ? 'standard' : spec.frame
  const px = (fx: number) => fx * W
  const py = (fy: number) => fy * H
  const R = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: px(x0), y: py(y0), w: px(x1 - x0), h: py(y1 - y0) })

  const border = BORDER
  const borderY = BORDER_Y
  const bottomY = 0.9405
  const full = frame === 'fullart' || frame === 'borderless' || frame === 'textless'
  const name = R(0.055, 0.0455, 0.945, 0.1005)
  const typeTop = frame === 'textless' ? 0.846 : 0.5585
  const type = R(0.055, typeTop, 0.945, typeTop + 0.0535)
  const box = R(0.0765, 0.612, 0.9235, 0.9225)
  const aw = artWindow(frame)
  const art: Rect = R(aw.x0, aw.y0, aw.x1, aw.y1)

  // 1) black card
  ctx.fillStyle = '#0c0b0b'
  ctx.fillRect(0, 0, W, H)

  // 2) art (behind everything for full frames)
  if (input.art) drawArt(ctx, input.art, art, spec.transform)
  else if (input.placeholder) placeholder(ctx, art, W)

  // 3) frame body
  if (!full) {
    const top = frame === 'extended' ? typeTop - 0.012 : borderY
    const body = R(border, top, 1 - border, bottomY)
    ctx.save()
    rrect(ctx, body.x, body.y, body.w, body.h, frame === 'extended' ? 0 : W * 0.012)
    if (frame === 'extended') {
      ctx.beginPath()
      ctx.rect(body.x, body.y, body.w, body.h)
    }
    const g = ctx.createLinearGradient(body.x, body.y, body.x + body.w, body.y + body.h)
    g.addColorStop(0, pal.frame[0])
    g.addColorStop(0.55, mix(pal.frame[0], pal.frame[1], 0.5))
    g.addColorStop(1, pal.frame[1])
    ctx.fillStyle = g
    if (frame === 'extended') {
      ctx.fillRect(body.x, body.y, body.w, body.h)
    } else {
      // frame with the art window cut out
      ctx.beginPath()
      ctx.roundRect(body.x, body.y, body.w, body.h, W * 0.012)
      ctx.rect(art.x + art.w, art.y, -art.w, art.h)
      ctx.fill('evenodd')
    }
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = 0.55
    ctx.fillStyle = noisePattern(ctx)
    if (frame === 'extended') ctx.fillRect(body.x, body.y, body.w, body.h)
    else {
      ctx.beginPath()
      ctx.roundRect(body.x, body.y, body.w, body.h, W * 0.012)
      ctx.rect(art.x + art.w, art.y, -art.w, art.h)
      ctx.fill('evenodd')
    }
    ctx.restore()
    // inner art border
    if (frame === 'standard') {
      ctx.save()
      ctx.strokeStyle = '#141110'
      ctx.lineWidth = W * 0.005
      ctx.strokeRect(art.x, art.y, art.w, art.h)
      ctx.strokeStyle = 'rgba(255,255,255,.18)'
      ctx.lineWidth = W * 0.0015
      ctx.strokeRect(art.x - W * 0.004, art.y - W * 0.004, art.w + W * 0.008, art.h + W * 0.008)
      ctx.restore()
    }
  } else if (frame !== 'borderless') {
    // thin black edge remains around full art
    ctx.save()
    ctx.strokeStyle = '#0c0b0b'
    ctx.lineWidth = W * 0.004
    ctx.strokeRect(art.x, art.y, art.w, art.h)
    ctx.restore()
  }

  // 4) text box
  if (frame !== 'textless') {
    ctx.save()
    if (full) {
      // frosted glass over the art
      drawArt(ctx, input.art, box, spec.transform, W * 0.012)
      ctx.globalAlpha = 0.8
    }
    const g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h)
    g.addColorStop(0, mix(pal.box, '#ffffff', 0.25))
    g.addColorStop(1, pal.box)
    ctx.fillStyle = g
    ctx.fillRect(box.x, box.y, box.w, box.h)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'multiply'
    ctx.globalAlpha = 0.14
    ctx.fillStyle = noisePattern(ctx)
    ctx.fillRect(box.x, box.y, box.w, box.h)
    ctx.restore()
    ctx.save()
    ctx.strokeStyle = '#191511'
    ctx.lineWidth = W * 0.004
    ctx.strokeRect(box.x, box.y, box.w, box.h)
    ctx.strokeStyle = pal.pin
    ctx.lineWidth = W * 0.002
    ctx.strokeRect(box.x + W * 0.004, box.y + W * 0.004, box.w - W * 0.008, box.h - W * 0.008)
    ctx.restore()
    drawTextBox(ctx, box, f.oracle, flavor, syms, H, pal.pin)
  }

  // 5) name bar + cost
  drawBar(ctx, name, pal.bar, W)
  const symD = name.h * 0.6
  const costLeft = drawSymbolsRight(ctx, f.manaCost, name.x + name.w - W * 0.02, name.y + name.h / 2, symD, syms)
  const nameText = spec.name || f.name
  const nameMax = costLeft - (name.x + W * 0.025) - W * 0.01
  const ns = fitFont(ctx, nameText, 700, name.h * 0.6, nameMax)
  ctx.font = `700 ${ns}px ${FONT}`
  ctx.fillStyle = '#100e0c'
  ctx.textBaseline = 'middle'
  ctx.fillText(nameText, name.x + W * 0.025, name.y + name.h * 0.54)
  ctx.textBaseline = 'alphabetic'

  // 5b) official name under the title (flavor-name cards)
  if (spec.showOracleName && spec.name && spec.name.trim() !== spec.oracleName) {
    const h = name.h * 0.62
    const s = fitFont(ctx, spec.oracleName, 600, h * 0.62, name.w * 0.7, true)
    ctx.font = `italic 600 ${s}px ${FONT}`
    const tw = ctx.measureText(spec.oracleName).width
    const plate = { x: name.x + W * 0.028, y: name.y + name.h + W * 0.012, w: tw + W * 0.05, h }
    drawBar(ctx, plate, mix(pal.bar, '#ffffff', 0.15), W * 0.75)
    ctx.fillStyle = '#16120f'
    ctx.textBaseline = 'middle'
    ctx.fillText(spec.oracleName, plate.x + W * 0.025, plate.y + plate.h * 0.54)
    ctx.textBaseline = 'alphabetic'
  }

  // 6) type bar + set symbol
  drawBar(ctx, type, pal.bar, W)
  const setLeft = await drawSetSymbol(ctx, card.set, card.rarity, type.x + type.w - W * 0.022, type.y + type.h / 2, type.h * 0.6)
  const ts = fitFont(ctx, f.typeLine, 650, type.h * 0.56, setLeft - (type.x + W * 0.025) - W * 0.01)
  ctx.font = `650 ${ts}px ${FONT}`
  ctx.fillStyle = '#100e0c'
  ctx.textBaseline = 'middle'
  ctx.fillText(f.typeLine, type.x + W * 0.025, type.y + type.h * 0.54)
  ctx.textBaseline = 'alphabetic'

  // 7) P/T, loyalty, defense
  const stat = f.power != null && f.toughness != null ? `${f.power}/${f.toughness}` : f.loyalty ?? f.defense
  if (stat) {
    const pt = R(0.765, frame === 'textless' ? 0.9035 : 0.8955, 0.943, (frame === 'textless' ? 0.9035 : 0.8955) + 0.051)
    drawBar(ctx, pt, pal.bar, W)
    const ss = fitFont(ctx, stat, 700, pt.h * 0.66, pt.w * 0.8)
    ctx.font = `700 ${ss}px ${FONT}`
    ctx.fillStyle = '#100e0c'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(stat, pt.x + pt.w / 2, pt.y + pt.h * 0.54)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
  }

  // 8) info line (collector, set, artist) + proxy note
  drawInfo(ctx, W, H, card, spec.artist, frame === 'borderless', stat ? 0.745 : 0.94)
  return canvas
}

function drawInfo(ctx: CanvasRenderingContext2D, W: number, H: number, card: ScryfallCard, artist: string, onArt: boolean, rightLimit: number) {
  const s = H * 0.0118
  const x = W * 0.058
  const y1 = H * 0.9525
  const y2 = H * 0.9665
  ctx.save()
  if (onArt) {
    const g = ctx.createLinearGradient(0, H * 0.9, 0, H)
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,.65)')
    ctx.fillStyle = g
    ctx.fillRect(0, H * 0.9, W, H * 0.1)
    ctx.shadowColor = 'rgba(0,0,0,.9)'
    ctx.shadowBlur = s * 0.4
  }
  ctx.fillStyle = '#f1efe9'
  ctx.font = `600 ${s}px ${SANS}`
  ctx.fillText(`${card.collector_number ?? ''} ${RARITY_LETTER[card.rarity] ?? ''}`.trim(), x, y1)
  const setTxt = `${card.set.toUpperCase()} • DE`
  ctx.fillText(setTxt, x, y2)
  const bx = x + ctx.measureText(setTxt).width + s * 0.9
  brush(ctx, bx, y2 - s * 0.32, s * 0.9, '#f1efe9')
  const name = (artist || 'Unbekannt').toUpperCase()
  const maxArtist = W * rightLimit - (bx + s * 0.8) - W * 0.02
  const a = fitFont(ctx, name, 600, s * 1.02, Math.max(W * 0.15, maxArtist), false, SANS)
  ctx.font = `600 ${a}px ${SANS}`
  ctx.fillText(name, bx + s * 0.8, y2)
  ctx.font = `400 ${s * 0.9}px ${SANS}`
  ctx.textAlign = 'right'
  ctx.globalAlpha = 0.8
  ctx.fillText('Proxy – nicht zum Verkauf', W * 0.942, y2)
  ctx.restore()
}

// ------------------------------------------------------------------ original scan

/** M15 standard-frame scans: picture window and name area (fractions of the card). */
const SCAN = { art: { x0: 0.0775, y0: 0.1125, x1: 0.9225, y1: 0.5565 }, name: { x0: 0.07, y0: 0.052, x1: 0.94, y1: 0.0945 } }

async function renderOriginal(ctx: CanvasRenderingContext2D, W: number, H: number, input: RenderInput, f: Face) {
  const { scan, spec, card } = input
  if (!scan) return
  ctx.fillStyle = '#0c0b0b'
  ctx.fillRect(0, 0, W, H)
  ctx.drawImage(scan, 0, 0, W, H)
  const a = SCAN.art
  const art: Rect = { x: a.x0 * W, y: a.y0 * H, w: (a.x1 - a.x0) * W, h: (a.y1 - a.y0) * H }
  if (input.art) drawArt(ctx, input.art, art, spec.transform)
  else if (input.placeholder) placeholder(ctx, art, W)
  ctx.save()
  ctx.strokeStyle = 'rgba(10,9,8,.85)'
  ctx.lineWidth = W * 0.003
  ctx.strokeRect(art.x, art.y, art.w, art.h)
  ctx.restore()

  // name: wipe the printed name with the bar's own background, then write ours
  const nameText = spec.name || f.name
  if (nameText !== f.name) {
    const n = SCAN.name
    const x0 = Math.round(n.x0 * W)
    const x1 = Math.round(n.x1 * W)
    const y0 = Math.round(n.y0 * H)
    const y1 = Math.round(n.y1 * H)
    const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0)
    const cols = x1 - x0
    const rows = y1 - y0
    // a column is "ink" when it has dark pixels (letters / symbols)
    const ink: boolean[] = []
    for (let cx = 0; cx < cols; cx++) {
      let dark = 0
      for (let ry = Math.round(rows * 0.15); ry < rows * 0.85; ry++) {
        const i = (ry * cols + cx) * 4
        if (data.data[i] + data.data[i + 1] + data.data[i + 2] < 210) dark++
      }
      ink.push(dark > 1)
    }
    // longest ink-free run = the empty bar between name and mana cost
    let best = [0, 0]
    for (let cx = 0, start = -1; cx <= cols; cx++) {
      if (cx < cols && !ink[cx]) {
        if (start < 0) start = cx
      } else if (start >= 0) {
        if (cx - start > best[1] - best[0]) best = [start, cx]
        start = -1
      }
    }
    const gapMid = Math.round((best[0] + best[1]) / 2)
    const costStart = best[1]
    if (best[1] - best[0] > 4) {
      const src = x0 + gapMid
      for (let cx = 0; cx < gapMid; cx++) ctx.drawImage(ctx.canvas, src, y0, 1, rows, x0 + cx, y0, 1, rows)
    }
    const maxW = costStart - W * 0.025
    const s = fitFont(ctx, nameText, 700, H * 0.031, Math.max(W * 0.2, maxW - W * 0.01))
    ctx.font = `700 ${s}px ${FONT}`
    ctx.fillStyle = '#0f0d0b'
    ctx.textBaseline = 'middle'
    ctx.fillText(nameText, x0 + W * 0.012, (y0 + y1) / 2 + H * 0.001)
    ctx.textBaseline = 'alphabetic'
  }
  if (spec.showOracleName && spec.name && spec.name.trim() !== spec.oracleName) {
    const h = H * 0.031
    const s = fitFont(ctx, spec.oracleName, 600, h * 0.62, W * 0.6, true)
    ctx.font = `italic 600 ${s}px ${FONT}`
    const tw = ctx.measureText(spec.oracleName).width
    const plate = { x: W * 0.085, y: art.y + W * 0.012, w: tw + W * 0.05, h }
    drawBar(ctx, plate, '#efece4', W * 0.75)
    ctx.fillStyle = '#16120f'
    ctx.textBaseline = 'middle'
    ctx.fillText(spec.oracleName, plate.x + W * 0.025, plate.y + plate.h * 0.54)
    ctx.textBaseline = 'alphabetic'
  }
  // flavor text override is not possible on a scan; info line: cover the printed credits
  ctx.fillStyle = '#0c0b0b'
  const hasBox = f.power != null || f.loyalty != null
  // the printed credits start right under the frame – left of the P/T box they reach up to it
  ctx.fillRect(W * 0.045, H * 0.9345, W * (hasBox ? 0.7 : 0.91), H * 0.052)
  ctx.fillRect(W * 0.045, H * 0.9505, W * 0.91, H * 0.036)
  drawInfo(ctx, W, H, input.scanCard ?? card, spec.artist, false, hasBox ? 0.745 : 0.94)
}
