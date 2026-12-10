/**
 * PDF (pdf-lib) and ZIP (fflate) export of a deck's print sheet. Both libraries are loaded
 * on demand so they don't weigh on the initial bundle.
 */
import { cropMarks, paginate, slotRect, type PrintItem, type PrintOptions, type SheetLayout } from './printLayout'
import { pool, printImage } from './printImages'

export interface ExportProgress {
  phase: 'images' | 'pdf' | 'zip'
  done: number
  total: number
}

const PT = 72 / 25.4

function uniqueFaces(items: PrintItem[]) {
  const m = new Map<string, PrintItem>()
  for (const it of items) m.set(`${it.id}|${it.back ? 'b' : 'f'}`, it)
  return [...m.values()]
}

async function loadAll(items: PrintItem[], o: PrintOptions, cardW: number, onProgress: (p: ExportProgress) => void, signal?: AbortSignal) {
  const faces = uniqueFaces(items)
  const failed: PrintItem[] = []
  const bytes = await pool(
    faces,
    6,
    async (f) => {
      try {
        return await printImage(f.id, f.back, { quality: o.quality, bleed: o.bleed, cardW }, signal)
      } catch (e) {
        if (signal?.aborted) throw e
        failed.push(f)
        return null
      }
    },
    (done) => onProgress({ phase: 'images', done, total: faces.length }),
    signal,
  )
  const map = new Map<string, Uint8Array>()
  faces.forEach((f, i) => bytes[i] && map.set(`${f.id}|${f.back ? 'b' : 'f'}`, bytes[i]!))
  return { map, failed }
}

export async function buildPdf(
  items: PrintItem[],
  layout: SheetLayout,
  o: PrintOptions,
  meta: { title: string },
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; failed: PrintItem[]; pages: number }> {
  const { map, failed } = await loadAll(items, o, layout.cardW, onProgress, signal)
  const { PDFDocument, rgb } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(meta.title)
  pdf.setCreator('Command Zone')
  pdf.setProducer('Command Zone (pdf-lib)')
  const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedJpg>>>()
  const pages = paginate(items, layout.perPage)
  const b = layout.bleed
  let k = 0
  for (const pageItems of pages) {
    if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError')
    const page = pdf.addPage([layout.pageW * PT, layout.pageH * PT])
    for (let i = 0; i < pageItems.length; i++) {
      const it = pageItems[i]
      const key = `${it.id}|${it.back ? 'b' : 'f'}`
      const r = slotRect(layout, i)
      const x = (r.x - b) * PT
      const y = (layout.pageH - r.y - r.h - b) * PT
      const w = (r.w + 2 * b) * PT
      const h = (r.h + 2 * b) * PT
      const data = map.get(key)
      if (!data) {
        page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 })
        page.drawText(it.name.slice(0, 40), { x: x + 8, y: y + h / 2, size: 8, color: rgb(0.3, 0.3, 0.3) })
        continue
      }
      let img = embedded.get(key)
      if (!img) {
        img = await pdf.embedJpg(data)
        embedded.set(key, img)
      }
      page.drawImage(img, { x, y, width: w, height: h })
    }
    if (o.cropMarks)
      for (const m of cropMarks(layout, pageItems.length))
        page.drawLine({ start: { x: m.x1 * PT, y: (layout.pageH - m.y1) * PT }, end: { x: m.x2 * PT, y: (layout.pageH - m.y2) * PT }, thickness: 0.5, color: rgb(0, 0, 0) })
    onProgress({ phase: 'pdf', done: ++k, total: pages.length })
    // yield to keep the UI responsive
    await new Promise((r) => setTimeout(r, 0))
  }
  const out = await pdf.save()
  return { blob: new Blob([out as BlobPart], { type: 'application/pdf' }), failed, pages: pages.length }
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)

/** Single images (one file per printing, quantity in the file name) – e.g. for MakePlayingCards. */
export async function buildZip(
  items: PrintItem[],
  o: PrintOptions,
  cardW: number,
  extraFiles: Record<string, string>,
  onProgress: (p: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; failed: PrintItem[] }> {
  const { map, failed } = await loadAll(items, o, cardW, onProgress, signal)
  const counts = new Map<string, { item: PrintItem; n: number }>()
  for (const it of items) {
    const key = `${it.id}|${it.back ? 'b' : 'f'}`
    const e = counts.get(key)
    if (e) e.n++
    else counts.set(key, { item: it, n: 1 })
  }
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {}
  let idx = 0
  for (const [key, { item, n }] of counts) {
    const data = map.get(key)
    if (!data) continue
    const name = `${String(++idx).padStart(3, '0')} - ${n}x ${safe(item.name.replace(' (Rückseite)', ''))} [${item.set.toUpperCase()}-${item.collector ?? ''}]${item.back ? ' - Rueckseite' : ''}.jpg`
    files[name] = [data, { level: 0 }]
  }
  const enc = new TextEncoder()
  for (const [name, text] of Object.entries(extraFiles)) files[name] = enc.encode(text)
  onProgress({ phase: 'zip', done: 0, total: 1 })
  const { zip } = await import('fflate')
  const data = await new Promise<Uint8Array>((resolve, reject) => zip(files, (err, d) => (err ? reject(err) : resolve(d))))
  onProgress({ phase: 'zip', done: 1, total: 1 })
  return { blob: new Blob([data as BlobPart], { type: 'application/zip' }), failed }
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
