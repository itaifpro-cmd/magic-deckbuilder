/**
 * Decklists for a commander, shown on its card page: average deck + theme / budget / bracket
 * variants from EDHREC. 5 at first, "Mehr Decks" reveals more. Shared view options
 * (images vs. list, cards per row) apply to every opened list.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ChevronDown, Download, ExternalLink, Image as ImageIcon, LayoutList, Layers, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner } from '@/components/ui/controls'
import { useAsync } from '@/hooks/useAsync'
import { useUi } from '@/store/ui'
import { EDHREC_BRACKETS, edhrecSlug, getAverageDeckDetailed, getCommanderPage, type EdhrecDeckGroup } from '@/lib/edhrec'
import { DeckImageList, PerRowSlider, formatDecks, useEdhrecDeckCreate, usePerRow } from '@/pages/discover/shared'

interface Entry {
  variant: string
  label: string
  kind: string
  count?: number
}

type View = 'images' | 'list'
const STEP = 5

export function CommanderDecklists({ name }: { name: string }) {
  const page = useAsync(() => getCommanderPage(name), [name])
  const [shown, setShown] = useState(STEP)
  const [open, setOpen] = useState<string | null>('')
  const [view, setView] = useState<View>(() => (localStorage.getItem('mf-decklist-view') as View) || 'images')
  const [perRow, setPerRow] = usePerRow('carddecks', 6)
  const changeView = (v: View) => {
    setView(v)
    try {
      localStorage.setItem('mf-decklist-view', v)
    } catch {
      /* ignore */
    }
  }

  const entries = useMemo<Entry[]>(() => {
    const p = page.data
    if (!p) return []
    const out: Entry[] = [{ variant: '', label: 'Durchschnittsdeck', kind: 'Alle Decks', count: p.numDecks }]
    const themes = [...(p.tags ?? [])].sort((a, b) => b.count - a.count)
    for (const t of themes.slice(0, 3)) out.push({ variant: t.slug, label: t.value, kind: 'Thema', count: t.count })
    out.push({ variant: 'budget', label: 'Budget', kind: 'Preis' })
    for (const t of themes.slice(3, 6)) out.push({ variant: t.slug, label: t.value, kind: 'Thema', count: t.count })
    out.push({ variant: 'expensive', label: 'High-End', kind: 'Preis' })
    for (const b of EDHREC_BRACKETS) {
      const n = p.bracketCounts[String(b.n)] ?? 0
      if (n >= 20) out.push({ variant: b.value, label: `Bracket ${b.n} · ${b.label}`, kind: 'Bracket', count: n })
    }
    for (const t of themes.slice(6, 16)) out.push({ variant: t.slug, label: t.value, kind: 'Thema', count: t.count })
    return out
  }, [page.data])

  if (page.error) return null

  return (
    <section aria-labelledby="decklists-h" className="border-t border-line pt-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="decklists-h" className="flex items-center gap-2 text-lg font-semibold">
            <Layers size={18} className="text-gold" /> Decklisten
          </h3>
          <p className="text-xs text-muted">
            Gemittelt aus {page.data?.numDecks != null ? formatDecks(page.data.numDecks) : 'den Decks'} auf EDHREC ·{' '}
            <Link to={`/commander/${edhrecSlug(name)}?name=${encodeURIComponent(name)}`} onClick={() => useUi.getState().closeCard()} className="text-gold hover:underline">
              Commander-Seite
            </Link>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<View>
            value={view}
            onChange={changeView}
            size="sm"
            layoutId="decklist-view"
            options={[
              { value: 'images', label: 'Bilder', icon: <ImageIcon size={14} /> },
              { value: 'list', label: 'Liste', icon: <LayoutList size={14} /> },
            ]}
          />
          {view === 'images' && <PerRowSlider value={perRow} onChange={setPerRow} min={3} max={10} />}
        </div>
      </div>

      {page.loading && !page.data ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="skeleton h-14 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {entries.slice(0, shown).map((e) => (
            <DeckEntry key={e.variant || 'avg'} name={name} entry={e} open={open === e.variant} onToggle={() => setOpen((o) => (o === e.variant ? null : e.variant))} view={view} perRow={perRow} />
          ))}
          {shown < entries.length && (
            <Button variant="secondary" className="w-full" icon={<ChevronDown size={16} />} onClick={() => setShown((s) => s + STEP)}>
              Mehr Decks anzeigen ({entries.length - shown})
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

function DeckEntry({ name, entry, open, onToggle, view, perRow }: { name: string; entry: Entry; open: boolean; onToggle: () => void; view: View; perRow: number }) {
  const id = `deck-${entry.variant || 'avg'}`
  return (
    <div className={clsx('overflow-hidden rounded-xl ring-1 transition', open ? 'bg-surface-2/60 ring-line-strong' : 'bg-surface-2/30 ring-line')}>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-white/4">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{entry.label}</span>
          <span className="text-[11px] text-muted">
            {entry.kind}
            {entry.count != null && ` · ${formatDecks(entry.count)}`}
          </span>
        </span>
        <ChevronDown size={17} className={clsx('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div id={id} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
            <DeckBody name={name} entry={entry} view={view} perRow={perRow} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function DeckBody({ name, entry, view, perRow }: { name: string; entry: Entry; view: View; perRow: number }) {
  const deck = useAsync(() => getAverageDeckDetailed(name, entry.variant || undefined), [name, entry.variant])
  const { create, isBusy } = useEdhrecDeckCreate()
  const v = entry.variant || undefined
  const label = entry.variant ? entry.label : undefined
  const take = (then: 'open' | 'print') => {
    useUi.getState().closeCard()
    void create(name, v, label, then)
  }
  return (
    <div className="border-t border-line p-3">
      {deck.error ? (
        <p className="text-sm text-muted">Für diese Variante gibt es keine Deckliste.</p>
      ) : !deck.data ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted">
          <Spinner className="h-4 w-4" /> Lade Deckliste …
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-xs text-muted">{deck.data.total} Karten</span>
            <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(name, v, 'open')} onClick={() => take('open')}>
              Übernehmen
            </Button>
            <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={isBusy(name, v, 'print')} onClick={() => take('print')}>
              Drucken
            </Button>
            <a href={deck.data.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:text-ink">
              EDHREC <ExternalLink size={12} />
            </a>
          </div>
          {view === 'images' ? <DeckImageList groups={deck.data.groups} perRow={perRow} /> : <DeckTextList groups={deck.data.groups} />}
        </>
      )}
    </div>
  )
}

export function DeckTextList({ groups }: { groups: EdhrecDeckGroup[] }) {
  const openCard = useUi((s) => s.openCard)
  return (
    <div className="columns-1 gap-6 sm:columns-2 lg:columns-3">
      {groups.map((g) => (
        <div key={g.header} className="mb-4 break-inside-avoid">
          <div className="mb-1 flex items-baseline gap-2 border-b border-line pb-1 text-sm font-semibold">
            {g.header}
            <span className="text-xs font-normal text-muted">{g.cards.reduce((s, c) => s + c.qty, 0)}</span>
          </div>
          <ul>
            {g.cards.map((c) => (
              <li key={c.name}>
                <button type="button" onClick={() => openCard({ name: c.name, id: c.id })} className="flex w-full gap-2 rounded px-1 py-0.5 text-left text-[13px] text-ink-2 hover:bg-white/5 hover:text-ink">
                  <span className="w-5 shrink-0 text-right text-muted">{c.qty}</span>
                  <span className="truncate">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
