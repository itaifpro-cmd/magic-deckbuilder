/**
 * /decks/:id/print – print file (proxies): PDF with crop marks/bleed or single images as ZIP.
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Check, ExternalLink, FileArchive, FileText, Info, ListChecks, Minus, Plus, Printer, RotateCcw, Settings2, X } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { EmptyState, Segmented, Toggle } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'
import { SetIcon } from '@/components/cards/SetIcon'
import {
  CARD_SIZES, DEFAULT_PRINT_OPTIONS, PAPERS, computeLayout, cropMarks, customArtIdOf, paginate, printEntries, printItems, slotRect,
  type CardSize, type Paper, type PrintEntry, type PrintItem, type PrintOptions, type Quality, type SheetLayout,
} from '@/components/print/printLayout'
import { buildPdf, buildZip, downloadBlob, type ExportProgress } from '@/components/print/exporters'
import { exportDeck } from '@/lib/deckText'
import { useCustomArtUrl } from '@/store/customArts'
import { TokenSync } from '@/components/deck/useDeckTokens'
import { useDecks } from '@/store/decks'

const OPT_KEY = 'mf-print-options'

function readOptions(): PrintOptions {
  try {
    return { ...DEFAULT_PRINT_OPTIONS, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') }
  } catch {
    return DEFAULT_PRINT_OPTIONS
  }
}

const fileBase = (name: string) => name.replace(/[^\p{L}\p{N}\- ]+/gu, '').trim().replace(/\s+/g, '-') || 'deck'

export default function DeckPrint() {
  const { id } = useParams()
  const deck = useDecks((s) => s.decks.find((d) => d.id === id))
  const [o, setO] = useState<PrintOptions>(readOptions)
  const set = <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]) => setO((x) => ({ ...x, [k]: v }))
  useEffect(() => localStorage.setItem(OPT_KEY, JSON.stringify(o)), [o])
  const [qty, setQty] = useState<Record<string, number>>({})
  const [settingsSheet, setSettingsSheet] = useState(false)
  const [cardsSheet, setCardsSheet] = useState(false)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [failed, setFailed] = useState<PrintItem[]>([])
  const abortRef = useRef<AbortController | null>(null)

  const layout = useMemo(() => computeLayout(o), [o])
  const entries = useMemo(() => (deck ? printEntries(deck, o) : []), [deck, o])
  const items = useMemo(() => printItems(entries, qty, o.includeBacks), [entries, qty, o.includeBacks])
  const pages = useMemo(() => paginate(items, layout.perPage), [items, layout.perPage])

  useEffect(() => () => abortRef.current?.abort(), [])

  if (!deck)
    return (
      <Page>
        <EmptyState icon={<Printer size={26} />} title="Deck nicht gefunden" action={<Link to="/decks"><Button>Zu den Decks</Button></Link>} />
      </Page>
    )

  const run = async (kind: 'pdf' | 'zip') => {
    if (!items.length) return
    const ac = new AbortController()
    abortRef.current = ac
    setFailed([])
    setProgress({ phase: 'images', done: 0, total: 1 })
    try {
      if (kind === 'pdf') {
        const r = await buildPdf(items, layout, o, { title: `${deck.name} – Proxies` }, setProgress, ac.signal)
        downloadBlob(r.blob, `${fileBase(deck.name)}-proxies-${PAPERS[o.paper].label.replace(/\s/g, '')}.pdf`)
        setFailed(r.failed)
        toast.success(`PDF erstellt – ${r.pages} Seiten, ${(r.blob.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)
      } else {
        const r = await buildZip(items, o, layout.cardW, { 'deckliste.txt': exportDeck(deck, 'moxfield') }, setProgress, ac.signal)
        downloadBlob(r.blob, `${fileBase(deck.name)}-bilder.zip`)
        setFailed(r.failed)
        toast.success(`ZIP erstellt – ${(r.blob.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') toast.info('Abgebrochen')
      else toast.error(`Fehler: ${e instanceof Error ? e.message : e}`)
    } finally {
      setProgress(null)
      abortRef.current = null
    }
  }

  const totalCards = items.length
  const backs = items.filter((i) => i.back).length
  const changed = Object.keys(qty).length > 0

  const settings = <PrintSettings o={o} set={set} layout={layout} />

  return (
    <Page>
      <TokenSync deck={deck} />
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-[260px] flex-1">
          <Link to={`/decks/${deck.id}`} className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <ArrowLeft size={15} /> {deck.name}
          </Link>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight md:text-4xl">Druckdatei</h1>
          <p className="mt-1 text-sm text-muted">
            {totalCards} Karten{backs ? ` (davon ${backs} Rückseiten)` : ''} · {pages.length} {pages.length === 1 ? 'Seite' : 'Seiten'} · {layout.cols}×{layout.rows} pro Seite · {PAPERS[o.paper].label}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="lg:hidden" icon={<Settings2 size={16} />} onClick={() => setSettingsSheet(true)}>
            Einstellungen
          </Button>
          <Button icon={<ListChecks size={16} />} onClick={() => setCardsSheet(true)}>
            Karten{changed ? ' (angepasst)' : ''}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[330px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-4">
            <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">{settings}</div>
            <ExportBox items={items.length} progress={progress} onPdf={() => run('pdf')} onZip={() => run('zip')} onCancel={() => abortRef.current?.abort()} />
            <PrintTips />
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          <div className="lg:hidden">
            <ExportBox items={items.length} progress={progress} onPdf={() => run('pdf')} onZip={() => run('zip')} onCancel={() => abortRef.current?.abort()} />
          </div>
          <AnimatePresence>
            {failed.length > 0 && (
              <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl bg-danger/10 p-4 text-sm ring-1 ring-danger/30">
                <div className="font-medium">{failed.length} Bilder konnten nicht geladen werden – dort ist ein Platzhalter-Rahmen:</div>
                <div className="mt-1 text-ink-2">{failed.map((f) => f.name).join(', ')}</div>
              </motion.div>
            )}
          </AnimatePresence>
          {!items.length ? (
            <EmptyState icon={<Printer size={26} />} title="Nichts zu drucken" text="Alle Karten sind abgewählt oder das Deck ist leer." action={<Button onClick={() => setQty({})}>Auswahl zurücksetzen</Button>} />
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {pages.map((p, i) => (
                <PagePreview key={i} index={i} total={pages.length} items={p} layout={layout} marks={o.cropMarks} />
              ))}
            </div>
          )}
          <div className="lg:hidden">
            <PrintTips />
          </div>
        </div>
      </div>

      <Sheet open={settingsSheet} onClose={() => setSettingsSheet(false)} title="Einstellungen">
        {settings}
      </Sheet>
      <Sheet
        open={cardsSheet}
        onClose={() => setCardsSheet(false)}
        title="Karten & Anzahl"
        wide
        footer={
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">{totalCards} Karten im Druck</span>
            <Button className="ml-auto" variant="ghost" icon={<RotateCcw size={15} />} disabled={!changed} onClick={() => setQty({})}>
              Zurücksetzen
            </Button>
            <Button variant="primary" icon={<Check size={16} />} onClick={() => setCardsSheet(false)}>
              Fertig
            </Button>
          </div>
        }
      >
        <QuantityList entries={entries} qty={qty} setQty={setQty} />
      </Sheet>
    </Page>
  )
}

function PrintSettings({ o, set, layout }: { o: PrintOptions; set: <K extends keyof PrintOptions>(k: K, v: PrintOptions[K]) => void; layout: SheetLayout }) {
  return (
    <div className="space-y-5">
      <Field label="Papier">
        <Segmented<Paper> value={o.paper} onChange={(v) => set('paper', v)} size="sm" layoutId="print-paper" options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'US Letter' }]} />
      </Field>
      <Field label="Kartengröße">
        <select value={o.cardSize} onChange={(e) => set('cardSize', e.target.value as CardSize)} className="h-9 w-full rounded-lg bg-surface-2 px-2.5 text-sm ring-1 ring-line outline-none">
          {(Object.keys(CARD_SIZES) as CardSize[]).map((k) => (
            <option key={k} value={k}>
              {CARD_SIZES[k].label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Beschnitt (Bleed)" hint="Verlängert den Kartenrand – verzeiht ungenaues Schneiden.">
        <Segmented<string>
          value={String(o.bleed)}
          onChange={(v) => set('bleed', Number(v))}
          size="sm"
          layoutId="print-bleed"
          options={[{ value: '0', label: 'Kein' }, { value: '1', label: '1 mm' }, { value: '3', label: '3 mm' }]}
        />
      </Field>
      <Field label={`Abstand zwischen Karten: ${String(o.gap).replace('.', ',')} mm`} hint={layout.spacing > o.gap ? `Mit Beschnitt mindestens ${layout.spacing} mm.` : undefined}>
        <input type="range" min={0} max={6} step={0.5} value={o.gap} onChange={(e) => set('gap', Number(e.target.value))} className="w-full accent-[var(--color-gold)]" aria-label="Abstand" />
      </Field>
      <Field label="Bildqualität">
        <Segmented<Quality>
          value={o.quality}
          onChange={(v) => set('quality', v)}
          size="sm"
          layoutId="print-quality"
          options={[{ value: 'png', label: 'Höchste (PNG)' }, { value: 'large', label: 'Schnell (JPG)' }]}
        />
        <p className="mt-1 text-[11px] text-muted">{o.quality === 'png' ? '745×1040 px ≈ 300 dpi – beste Wahl für den Druck.' : '672×936 px ≈ 270 dpi – kleinere Datei.'}</p>
      </Field>
      <div className="space-y-3 border-t border-line pt-4">
        <Toggle checked={o.cropMarks} onChange={(v) => set('cropMarks', v)} label="Schnittmarken" />
        <Toggle checked={o.includeBacks} onChange={(v) => set('includeBacks', v)} label="Rückseiten doppelseitiger Karten" description="Als eigene Karte direkt nach der Vorderseite." />
        <Toggle checked={o.includeBasics} onChange={(v) => set('includeBasics', v)} label="Standardländer drucken" />
        <Toggle checked={o.includeCommanders} onChange={(v) => set('includeCommanders', v)} label="Commander drucken" />
        <Toggle checked={o.includeSide} onChange={(v) => set('includeSide', v)} label="Sideboard drucken" />
        <Toggle checked={o.includeMaybe} onChange={(v) => set('includeMaybe', v)} label="„Vielleicht“ drucken" />
        <Toggle checked={o.includeTokens} onChange={(v) => set('includeTokens', v)} label="Token drucken" description="Alle Token des Decks, mit gewählter Version bzw. eigenem Artwork." />
      </div>
    </div>
  )
}

function Field({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium">{label}</div>
      {children}
      {hint && <p className="mt-1 text-[11px] text-muted">{hint}</p>}
    </div>
  )
}

function ExportBox({ items, progress, onPdf, onZip, onCancel }: { items: number; progress: ExportProgress | null; onPdf: () => void; onZip: () => void; onCancel: () => void }) {
  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0
  const label = !progress ? '' : progress.phase === 'images' ? `Lade Bilder in hoher Auflösung … ${progress.done}/${progress.total}` : progress.phase === 'pdf' ? `Erstelle PDF … Seite ${progress.done}/${progress.total}` : 'Packe ZIP …'
  return (
    <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">
      {progress ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>{label}</span>
            <button type="button" onClick={onCancel} className="flex items-center gap-1 text-xs text-muted hover:text-ink">
              <X size={13} /> Abbrechen
            </button>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-3">
            <motion.div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-2" animate={{ width: `${Math.max(4, pct)}%` }} transition={{ duration: 0.2 }} />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <Button variant="primary" size="lg" icon={<FileText size={18} />} disabled={!items} onClick={onPdf} className="flex-1">
            PDF erstellen
          </Button>
          <Button icon={<FileArchive size={16} />} disabled={!items} onClick={onZip} className="flex-1">
            Einzelbilder als ZIP
          </Button>
          <p className="text-[11px] text-muted">ZIP: eine Datei pro Version (Anzahl im Dateinamen) – z. B. für MakePlayingCards oder Druckereien.</p>
        </div>
      )}
    </div>
  )
}

function PrintTips() {
  return (
    <div className="rounded-2xl bg-surface p-4 text-sm ring-1 ring-line">
      <div className="mb-2 flex items-center gap-2 font-medium">
        <Info size={15} className="text-info" /> Drucktipps
      </div>
      <ul className="space-y-1.5 text-ink-2">
        <li>• Mit <b>100 % / „Tatsächliche Größe“</b> drucken – nicht „An Seite anpassen“.</li>
        <li>• Mattes Papier mit 200–300 g/m² oder normales Papier + eine Basic-Karte im Sleeve.</li>
        <li>• Ecken danach mit einem 3-mm-Eckenabrunder abrunden.</li>
        <li>• Proxies nur für den privaten Gebrauch – nicht verkaufen.</li>
      </ul>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <a href="https://www.makeplayingcards.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line hover:text-ink">
          MakePlayingCards <ExternalLink size={11} />
        </a>
        <a href="https://scryfall.com/docs/api/images" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line hover:text-ink">
          Bilder: Scryfall <ExternalLink size={11} />
        </a>
      </div>
    </div>
  )
}

const PagePreview = memo(function PagePreview({ index, total, items, layout, marks }: { index: number; total: number; items: PrintItem[]; layout: SheetLayout; marks: boolean }) {
  const pctX = (mm: number) => `${(mm / layout.pageW) * 100}%`
  const pctY = (mm: number) => `${(mm / layout.pageH) * 100}%`
  const b = layout.bleed
  return (
    <motion.figure initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 6) * 0.04 }}>
      <div className="relative w-full overflow-hidden rounded-sm bg-white shadow-[0_20px_50px_-20px_rgba(0,0,0,.9)]" style={{ aspectRatio: `${layout.pageW} / ${layout.pageH}` }}>
        {items.map((it, i) => {
          const r = slotRect(layout, i)
          return (
            <div
              key={it.key}
              className="absolute bg-neutral-900"
              style={{ left: pctX(r.x - b), top: pctY(r.y - b), width: pctX(r.w + 2 * b), height: pctY(r.h + 2 * b) }}
              title={it.name}
            >
              {it.preview || customArtIdOf(it.id) ? (
                <SlotImg item={it} alt={it.name} loading="lazy" className="absolute object-fill" style={{ left: `${(b / (r.w + 2 * b)) * 100}%`, top: `${(b / (r.h + 2 * b)) * 100}%`, width: `${(r.w / (r.w + 2 * b)) * 100}%`, height: `${(r.h / (r.h + 2 * b)) * 100}%` }} />
              ) : (
                <div className="grid h-full place-items-center p-1 text-center text-[9px] text-white/70">{it.name}</div>
              )}
            </div>
          )
        })}
        {marks &&
          cropMarks(layout, items.length).map((m, i) => (
            <div
              key={i}
              className="absolute bg-black"
              style={
                m.x1 === m.x2
                  ? { left: pctX(m.x1), top: pctY(Math.min(m.y1, m.y2)), width: 1, height: pctY(Math.abs(m.y2 - m.y1)) }
                  : { top: pctY(m.y1), left: pctX(Math.min(m.x1, m.x2)), height: 1, width: pctX(Math.abs(m.x2 - m.x1)) }
              }
            />
          ))}
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted">
        Seite {index + 1} von {total} · {items.length} Karten
      </figcaption>
    </motion.figure>
  )
})

function QuantityList({ entries, qty, setQty }: { entries: PrintEntry[]; qty: Record<string, number>; setQty: (fn: (q: Record<string, number>) => Record<string, number>) => void }) {
  const change = (e: PrintEntry, n: number) =>
    setQty((q) => {
      const next = { ...q }
      if (n === e.deckQty) delete next[e.key]
      else next[e.key] = Math.max(0, n)
      return next
    })
  const label: Record<PrintEntry['board'], string> = { commander: 'Commander', main: 'Deck', side: 'Sideboard', maybe: 'Vielleicht', tokens: 'Token' }
  return (
    <div className="space-y-1">
      <div className="mb-3 flex flex-wrap gap-2 text-xs">
        <button type="button" className="rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line hover:text-ink" onClick={() => setQty(() => Object.fromEntries(entries.map((e) => [e.key, 0])))}>
          Alle abwählen
        </button>
        <button type="button" className="rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line hover:text-ink" onClick={() => setQty(() => ({}))}>
          Wie im Deck
        </button>
        <span className="ml-auto self-center text-muted">Tipp: Karten, die du besitzt, auf 0 setzen.</span>
      </div>
      {entries.map((e) => {
        const n = qty[e.key] ?? e.deckQty
        return (
          <div key={e.key} className={clsx('flex items-center gap-3 rounded-xl px-2 py-1.5 transition', n === 0 ? 'opacity-45' : 'hover:bg-surface-2')}>
            {e.card.image && <img src={e.card.image} alt="" className="card-frame w-10 rounded-[4.75%/3.5%]" loading="lazy" />}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{e.card.name}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted">
                <SetIcon code={e.card.set} rarity={e.card.rarity} size={12} /> {e.card.set.toUpperCase()} #{e.card.collector}
                {e.board !== 'main' && <span className="rounded bg-surface-3 px-1">{label[e.board]}</span>}
                {e.card.backImage && <span className="rounded bg-surface-3 px-1">doppelseitig</span>}
              </div>
            </div>
            <span className="flex items-center rounded-lg bg-black/30 ring-1 ring-line">
              <button type="button" className="grid h-8 w-8 place-items-center text-ink-2 hover:text-ink" aria-label="Weniger" onClick={() => change(e, n - 1)}>
                <Minus size={14} />
              </button>
              <span className={clsx('min-w-6 text-center text-sm font-semibold tabular-nums', n !== e.deckQty && 'text-gold-2')}>{n}</span>
              <button type="button" className="grid h-8 w-8 place-items-center text-ink-2 hover:text-ink" aria-label="Mehr" onClick={() => change(e, n + 1)}>
                <Plus size={14} />
              </button>
            </span>
          </div>
        )
      })}
      {!entries.length && <div className="py-8 text-center text-sm text-muted">Keine Karten.</div>}
    </div>
  )
}

/** Preview image of a print slot (own artworks come from this device's storage). */
function SlotImg({ item, ...rest }: { item: PrintItem } & React.ImgHTMLAttributes<HTMLImageElement>) {
  const own = useCustomArtUrl(customArtIdOf(item.id))
  const src = own ?? item.preview
  return src ? <img src={src} {...rest} /> : null
}
