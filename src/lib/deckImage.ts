/**
 * Deck as a single image: header (commander, deck name, owner) + all cards in a grid,
 * grouped by card type. Rendered on a canvas from Scryfall images (CORS *).
 */
import { fetchBlob } from '@/components/print/printImages'
import { primaryType, TYPE_ORDER } from '@/components/deck/grouping'
import { imageById } from '@/lib/scryfall'
import { deckColorIdentity, type Deck } from '@/store/decks'
import type { DeckCard } from '@/store/deckCard'

export interface DeckImageOptions {
  owner: string
  /** cards per row */
  columns: number
  /** group by card type with headings (otherwise one grid) */
  grouped: boolean
}

export interface DeckImageResult {
  blob: Blob
  width: number
  height: number
  failed: string[]
}

const CARD_W = 244
const CARD_H = Math.round((CARD_W * 680) / 488)
const GAP = 14
const PAD = 56
const MAX_PIXELS = 16_000_000 // iOS Safari canvas limit is ~16.7 MP

const MANA: Record<string, string> = { W: '#f6eccb', U: '#4a9be8', B: '#a68bd6', R: '#ef5a3c', G: '#3fb069', C: '#b9b4ad' }

const FONT_DISPLAY = "'Bricolage Grotesque Variable', 'Inter Variable', sans-serif"
const FONT_SANS = "'Inter Variable', ui-sans-serif, system-ui, sans-serif"

function accent(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--acc-rgb').trim()
  return v ? `rgb(${v.split(/\s+/).join(',')})` : '#3dd6c6'
}

async function loadBitmap(url: string | undefined): Promise<ImageBitmap | null> {
  if (!url) return null
  try {
    return await createImageBitmap(await fetchBlob(url))
  } catch {
    // The browser may hold this image from a plain <img> (no CORS) – fetch a fresh copy
    try {
      const res = await fetch(url, { mode: 'cors', cache: 'reload' })
      return res.ok ? await createImageBitmap(await res.blob()) : null
    } catch {
      return null
    }
  }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>, onDone: () => void): Promise<R[]> {
  const out = new Array<R>(items.length)
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++
        out[k] = await fn(items[k])
        onDone()
      }
    }),
  )
  return out
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1)
  return `${t}…`
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width > max && cur) {
      lines.push(cur)
      cur = w
    } else cur = next
  }
  if (cur) lines.push(cur)
  return lines
}

interface Section {
  title: string
  cards: DeckCard[]
}

function sections(deck: Deck, grouped: boolean): Section[] {
  const byName = (a: DeckCard, b: DeckCard) => a.cmc - b.cmc || a.name.localeCompare(b.name)
  if (!grouped) return [{ title: '', cards: [...deck.cards].sort((a, b) => TYPE_ORDER.indexOf(primaryType(a.typeLine)) - TYPE_ORDER.indexOf(primaryType(b.typeLine)) || byName(a, b)) }]
  const m = new Map<string, DeckCard[]>()
  for (const c of deck.cards) {
    const t = primaryType(c.typeLine)
    m.set(t, [...(m.get(t) ?? []), c])
  }
  return TYPE_ORDER.filter((t) => m.has(t)).map((t) => ({ title: t, cards: m.get(t)!.sort(byName) }))
}

export async function renderDeckImage(deck: Deck, o: DeckImageOptions, onProgress?: (done: number, total: number) => void): Promise<DeckImageResult> {
  await Promise.all([
    document.fonts.load(`700 64px ${FONT_DISPLAY}`),
    document.fonts.load(`600 28px ${FONT_SANS}`),
    document.fonts.load(`400 24px ${FONT_SANS}`),
  ]).catch(() => undefined)

  const secs = sections(deck, o.grouped)
  // small decks: don't leave a wide empty canvas
  const widest = Math.max(1, ...secs.map((x) => x.cards.length))
  const cols = Math.max(6, Math.min(16, o.columns, widest))
  const width = PAD * 2 + cols * CARD_W + (cols - 1) * GAP

  // ---- layout
  const HEAD_H = 360
  const SEC_TITLE = o.grouped ? 64 : 0
  let y = PAD + HEAD_H + 28
  const placed: { card: DeckCard; x: number; y: number }[] = []
  const titles: { text: string; count: number; y: number }[] = []
  for (const s of secs) {
    if (s.title) {
      titles.push({ text: s.title, count: s.cards.reduce((n, c) => n + c.qty, 0), y })
      y += SEC_TITLE
    }
    s.cards.forEach((card, i) => {
      placed.push({ card, x: PAD + (i % cols) * (CARD_W + GAP), y: y + Math.floor(i / cols) * (CARD_H + GAP) })
    })
    y += Math.ceil(s.cards.length / cols) * (CARD_H + GAP) + 22
  }
  const FOOT_H = 70
  const height = y + FOOT_H

  // ---- images
  const commanders = deck.commanders
  const all = [...commanders.map((c) => c.id), ...placed.map((p) => p.card.id)]
  const unique = [...new Set(all)]
  const heroArt = commanders[0]?.art
  let done = 0
  const total = unique.length + (heroArt ? 1 : 0)
  const bitmaps = await pool(unique, 8, (id) => loadBitmap(imageById(id, 'normal')), () => onProgress?.(++done, total))
  const bmp = new Map(unique.map((id, i) => [id, bitmaps[i]]))
  const hero = heroArt ? await loadBitmap(heroArt) : null
  onProgress?.(total, total)

  // ---- canvas (scaled down if it would exceed mobile canvas limits)
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(width * scale)
  canvas.height = Math.floor(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  const acc = accent()

  // background
  ctx.fillStyle = '#0b0d12'
  ctx.fillRect(0, 0, width, height)

  // header panel with commander art
  const hx = PAD
  const hy = PAD
  const hw = width - PAD * 2
  ctx.save()
  roundRect(ctx, hx, hy, hw, HEAD_H, 28)
  ctx.clip()
  ctx.fillStyle = '#141821'
  ctx.fillRect(hx, hy, hw, HEAD_H)
  if (hero) {
    const artW = Math.min(hw * 0.62, (HEAD_H * hero.width) / hero.height * 1.4)
    const artH = (artW * hero.height) / hero.width
    const ax = hx + hw - artW
    ctx.drawImage(hero, ax, hy + (HEAD_H - artH) / 2, artW, artH)
    const g = ctx.createLinearGradient(ax, 0, ax + artW * 0.75, 0)
    g.addColorStop(0, '#141821')
    g.addColorStop(1, 'rgba(20,24,33,0.15)')
    ctx.fillStyle = g
    ctx.fillRect(ax, hy, artW, HEAD_H)
  }
  ctx.restore()
  ctx.strokeStyle = 'rgba(255,255,255,0.08)'
  ctx.lineWidth = 2
  roundRect(ctx, hx, hy, hw, HEAD_H, 28)
  ctx.stroke()

  // commander cards
  const cmdH = HEAD_H - 60
  const cmdW = Math.round((cmdH * 488) / 680)
  let tx = hx + 30
  for (const c of commanders) {
    drawCard(ctx, bmp.get(c.id) ?? null, c, tx, hy + 30, cmdW, cmdH, acc)
    tx += cmdW + 18
  }
  tx += 22

  // text block
  const textMax = hw * 0.62 - (tx - hx)
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = acc
  ctx.font = `600 24px ${FONT_SANS}`
  ctx.fillText(commanders.length ? 'COMMANDER-DECK' : 'DECK', tx, hy + 78)
  ctx.fillStyle = '#eef0f5'
  ctx.font = `700 66px ${FONT_DISPLAY}`
  const nameLines = wrap(ctx, deck.name || 'Unbenanntes Deck', Math.max(400, textMax)).slice(0, 2)
  nameLines.forEach((l, i) => ctx.fillText(ellipsize(ctx, l, Math.max(400, textMax)), tx, hy + 150 + i * 70))
  let ty = hy + 150 + (nameLines.length - 1) * 70 + 54
  if (o.owner.trim()) {
    ctx.fillStyle = '#b7bdcc'
    ctx.font = `500 30px ${FONT_SANS}`
    ctx.fillText(`von ${o.owner.trim()}`, tx, ty)
    ty += 50
  }
  // meta row: colours + counts
  let mx = tx
  for (const col of deckColorIdentity(deck)) {
    ctx.beginPath()
    ctx.arc(mx + 15, ty - 10, 15, 0, Math.PI * 2)
    ctx.fillStyle = MANA[col] ?? '#999'
    ctx.fill()
    mx += 38
  }
  if (deckColorIdentity(deck).length) mx += 10
  const count = commanders.length + deck.cards.reduce((n, c) => n + c.qty, 0)
  ctx.fillStyle = '#7f879a'
  ctx.font = `500 26px ${FONT_SANS}`
  const cmdNames = commanders.map((c) => c.name.split(' // ')[0]).join(' + ')
  ctx.fillText(ellipsize(ctx, `${count} Karten${cmdNames ? ` · ${cmdNames}` : ''}`, Math.max(300, textMax - (mx - tx))), mx, ty)

  // section titles
  for (const t of titles) {
    ctx.fillStyle = acc
    ctx.font = `700 34px ${FONT_DISPLAY}`
    ctx.fillText(t.text, PAD, t.y + 40)
    const w = ctx.measureText(t.text).width
    ctx.fillStyle = '#7f879a'
    ctx.font = `500 26px ${FONT_SANS}`
    ctx.fillText(String(t.count), PAD + w + 16, t.y + 40)
  }

  // cards
  const failed: string[] = []
  for (const p of placed) {
    const b = bmp.get(p.card.id) ?? null
    if (!b) failed.push(p.card.name)
    drawCard(ctx, b, p.card, p.x, p.y, CARD_W, CARD_H, acc)
  }

  // footer
  ctx.fillStyle = '#7f879a'
  ctx.font = `500 22px ${FONT_SANS}`
  const date = new Date().toLocaleDateString('de-DE')
  ctx.fillText(`Erstellt mit Command Zone · ${date}`, PAD, height - 32)
  ctx.textAlign = 'right'
  ctx.fillText('Kartenbilder: Scryfall · © Wizards of the Coast', width - PAD, height - 32)
  ctx.textAlign = 'left'

  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden'))), 'image/jpeg', 0.9))
  return { blob, width: canvas.width, height: canvas.height, failed }
}

function drawCard(ctx: CanvasRenderingContext2D, b: ImageBitmap | null, c: DeckCard, x: number, y: number, w: number, h: number, acc: string) {
  const r = w * 0.0475
  ctx.save()
  roundRect(ctx, x, y, w, h, r)
  ctx.clip()
  if (b) ctx.drawImage(b, x, y, w, h)
  else {
    ctx.fillStyle = '#1a1f2a'
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = '#b7bdcc'
    ctx.font = `600 ${Math.round(w / 12)}px ${FONT_SANS}`
    wrap(ctx, c.name, w - 24)
      .slice(0, 4)
      .forEach((l, i) => ctx.fillText(l, x + 12, y + 36 + i * (w / 10)))
  }
  ctx.restore()
  if (c.qty > 1) {
    const label = `×${c.qty}`
    ctx.font = `700 ${Math.round(w / 9)}px ${FONT_SANS}`
    const tw = ctx.measureText(label).width
    const bw = tw + 24
    const bh = w / 6.5
    const bx = x + w - bw - 10
    const by = y + h - bh - 12
    roundRect(ctx, bx, by, bw, bh, bh / 2)
    ctx.fillStyle = 'rgba(11,13,18,0.88)'
    ctx.fill()
    ctx.strokeStyle = acc
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#eef0f5'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + 12, by + bh / 2 + 1)
    ctx.textBaseline = 'alphabetic'
  }
}
