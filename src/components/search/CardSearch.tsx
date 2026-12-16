/**
 * Reusable card search: full-text (name, rules text, type, keywords), many filters, sort,
 * image grid with size slider and infinite scroll.
 *
 * Used by /cards (full page, sidebar filters) and embeddable e.g. in the deck editor:
 *   <CardSearch compact colorIdentity={['G','U']} onAdd={(card) => …} dragSource isInDeck={(c) => qty} />
 * Drag & drop: with `dragSource`, tiles are HTML5-draggable; dataTransfer carries the full
 * Scryfall card JSON as 'application/x-mf-card' (CARD_DRAG_MIME) and the name as text/plain.
 */
import { SearchScope, scopePlaceholder } from '@/components/search/SearchScope'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ArtScope } from '@/components/cards/artDisplay'
import { formatDecks, useCommanderDeckCounts } from '@/hooks/useCommanderDeckCounts'
import { useSettings } from '@/store/settings'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, Grid2x2, Plus, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { CardTile } from '@/components/cards/CardTile'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Chip, SearchInput, Spinner } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { SetIcon } from '@/components/cards/SetIcon'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { useDebounced } from '@/hooks/useAsync'
import { useInfiniteScroll, useScryfallSearch } from '@/hooks/useScryfallSearch'
import { getFranchise } from '@/lib/franchises'
import { type Color, type ScryfallCard } from '@/lib/scryfall'
import {
  SORT_OPTIONS, TYPE_OPTIONS, buildQuery, countActiveFilters, defaultFilters, filtersFromParam, filtersToParam, scryfallOrder, type SearchFilters,
} from '@/lib/searchQuery'
import { FilterPanel } from './FilterPanel'

export const CARD_DRAG_MIME = 'application/x-mf-card'

export interface CardSearchProps {
  /** Shows a "+" on every card; called with the clicked card. */
  onAdd?: (card: ScryfallCard) => void
  /** Overrides the default click (opens the card detail modal). */
  onCardClick?: (card: ScryfallCard) => void
  /** Make result tiles HTML5-draggable (see CARD_DRAG_MIME). */
  dragSource?: boolean
  /** Embedded mode: filters live in a sheet, smaller default grid. */
  compact?: boolean
  initialQuery?: string
  initialFilters?: Partial<SearchFilters>
  /** Commander colour identity of the deck – offered (and enabled by default) as a filter. */
  colorIdentity?: Color[]
  /** Quantity of the card already in the deck (shows a badge). */
  isInDeck?: (card: ScryfallCard) => number | boolean
  /** Keep filters in the URL (?s=…) – for the /cards page. */
  syncUrl?: boolean
  /** Extra content on the right of the toolbar */
  toolbarExtra?: ReactNode
  /**
   * Search only within this Scryfall query (e.g. tokens: `(t:token or t:emblem)`) – also without
   * any filter, then sorted by name instead of the most-played commander cards.
   */
  scope?: { query: string; label: string; placeholder?: string }
  className?: string
}

const SIZE_KEY = 'mf-grid-size'
/** "Meiste Decks": how many results (in EDHREC order) are loaded and re-sorted by deck count */
const DECK_SORT_LIMIT = 700
const EXAMPLES: { label: string; text?: string; patch?: Partial<SearchFilters> }[] = [
  { label: 'Drachen', patch: { subtype: 'Dragon', types: ['creature'] } },
  { label: 'Kartenziehen', text: 'o:"draw" o:"card"' },
  { label: 'Ramp', text: 'o:"search your library for" o:"land" t:sorcery' },
  { label: 'Brettlöscher', text: 'o:"destroy all creatures"' },
  { label: 'Meistgespielte Commander', patch: { isCommander: true, order: 'decks' } },
  { label: 'Avatar-Commander', patch: { franchise: 'avatar', isCommander: true, order: 'decks' } },
  { label: 'Günstige Staples < 1 €', patch: { commanderLegal: true, priceMax: '1' } },
  { label: 'Game Changers', patch: { gameChanger: true } },
]

function readSize(compact: boolean) {
  try {
    const v = Number(localStorage.getItem(SIZE_KEY + (compact ? '-c' : '')))
    if (v >= 90 && v <= 320) return v
  } catch {
    /* ignore */
  }
  return compact ? 130 : 180
}

export function CardSearch({
  onAdd, onCardClick, dragSource, compact = false, initialQuery, initialFilters, colorIdentity, isInDeck, syncUrl, toolbarExtra, className, scope,
}: CardSearchProps) {
  const [params, setParams] = useSearchParams()
  const [filters, setFilters] = useState<SearchFilters>(() => {
    const fromUrl = syncUrl ? filtersFromParam(params.get('s')) : {}
    const text = syncUrl && params.get('q') ? params.get('q')! : initialQuery ?? ''
    return { ...defaultFilters(), identity: colorIdentity ?? null, ...initialFilters, ...fromUrl, text: fromUrl.text ?? text }
  })
  const [sheet, setSheet] = useState(false)
  const [size, setSize] = useState(() => readSize(compact))
  const patch = (p: Partial<SearchFilters>) => setFilters((f) => ({ ...f, ...p }))

  // keep the identity in sync when the deck's commander changes
  const idKey = colorIdentity?.join('')
  useEffect(() => {
    if (colorIdentity) setFilters((f) => ({ ...f, identity: f.identity ? colorIdentity : f.identity ?? colorIdentity }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idKey])

  const debouncedText = useDebounced(filters.text, 320)
  const effective = useMemo(() => ({ ...filters, text: debouncedText }), [filters, debouncedText])
  const searchFields = useSettings((s) => s.searchFields)
  const built = buildQuery(effective, searchFields)
  const isDefault = !built
  const query = scope
    ? `${built || 'game:paper'} ${scope.query}`
    : built || `legal:commander game:paper${effective.identity ? ` id<=${effective.identity.join('').toLowerCase() || 'c'}` : ''}`
  const deckSort = !isDefault && effective.order === 'decks'
  const order = isDefault ? (scope ? 'name' : 'edhrec') : scryfallOrder(effective.order)
  const { cards, total, hasMore, loading, stale, error, loadMore, retry } = useScryfallSearch(query, { order, dir: deckSort ? 'auto' : effective.dir, unique: effective.unique })
  const sentinel = useInfiniteScroll(loadMore, hasMore && !loading && !deckSort)

  // commander deck counts (EDHREC): shown for commander searches, sorted by with "Meiste Decks"
  const showCounts = deckSort || (!isDefault && effective.isCommander)
  const counts = useCommanderDeckCounts(cards, showCounts)
  useEffect(() => {
    if (deckSort && hasMore && !loading && cards.length < DECK_SORT_LIMIT) loadMore()
  }, [deckSort, hasMore, loading, cards.length, loadMore])
  const deckSortReady = deckSort && counts.ready && !stale && (!hasMore || cards.length >= DECK_SORT_LIMIT)
  const shownCards = useMemo(() => {
    if (!deckSortReady) return cards
    const sign = effective.dir === 'asc' ? -1 : 1
    return [...cards].sort((a, b) => sign * ((counts.count(b) ?? 0) - (counts.count(a) ?? 0)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, deckSortReady, effective.dir])
  const subFor = showCounts ? (c: ScryfallCard) => { const n = counts.count(c); return n === undefined ? undefined : formatDecks(n) } : undefined

  // URL sync
  useEffect(() => {
    if (!syncUrl) return
    const s = filtersToParam(effective)
    const next = new URLSearchParams(params)
    if (s) next.set('s', s)
    else next.delete('s')
    next.delete('q')
    if (next.toString() !== params.toString()) setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncUrl, filtersToParam(effective)])

  useEffect(() => {
    try {
      localStorage.setItem(SIZE_KEY + (compact ? '-c' : ''), String(size))
    } catch {
      /* ignore */
    }
  }, [size, compact])

  const activeCount = countActiveFilters(filters)
  const sidebar = !compact

  return (
    <div className={clsx('flex gap-6', className)}>
      {sidebar && (
        <aside className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] w-72 shrink-0 overflow-y-auto pr-2 lg:block">
          <FilterPanel filters={filters} onChange={patch} deckIdentity={colorIdentity} />
        </aside>
      )}

      <div className="min-w-0 flex-1">
        {/* toolbar */}
        <div className={clsx('flex flex-wrap items-center gap-2', compact ? 'mb-3' : 'mb-4')}>
          <SearchInput
            wrapperClassName="min-w-[220px] flex-1"
            value={filters.text}
            onChange={(e) => patch({ text: e.target.value })}
            onClear={() => patch({ text: '' })}
            placeholder={scope?.placeholder ?? scopePlaceholder(searchFields, compact ? 'Karten suchen…' : 'Name, Effekt, Typ, Schlüsselwort …')}
            aria-label="Karten suchen"
          />
          <SearchScope small={compact} />
          <ArtModeMenu small={compact} />
          <button
            type="button"
            onClick={() => setSheet(true)}
            className={clsx(
              'relative flex h-11 items-center gap-2 rounded-xl bg-surface-2 px-3.5 text-sm font-medium ring-1 ring-line transition hover:ring-line-strong',
              sidebar && 'lg:hidden',
            )}
          >
            <SlidersHorizontal size={16} />
            Filter
            {activeCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-bold text-on-gold">{activeCount}</span>}
          </button>
          <SortControl filters={filters} onChange={patch} disabled={isDefault} allowDecks />
          <label className="hidden h-11 items-center gap-2 rounded-xl bg-surface-2 px-3 text-muted ring-1 ring-line sm:flex" title="Kartengröße">
            <Grid2x2 size={15} />
            <input type="range" min={compact ? 90 : 110} max={compact ? 220 : 300} step={10} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-20 accent-[var(--color-gold)] md:w-24" aria-label="Kartengröße" />
          </label>
          {toolbarExtra}
        </div>

        <ActiveChips filters={filters} onChange={patch} />

        {/* status line */}
        <div className="mb-3 flex items-center gap-2 text-sm text-muted">
          {isDefault ? (
            <span className="flex items-center gap-1.5">
              <Sparkles size={14} className="text-gold" /> {scope ? scope.label : `Beliebteste Commander-Karten${effective.identity ? ' in deinen Farben' : ''}`}
            </span>
          ) : stale ? (
            <span>Suche läuft…</span>
          ) : deckSort && !deckSortReady ? (
            <span>Lade Deckzahlen von EDHREC …</span>
          ) : (
            <span>
              <b className="font-semibold text-ink">{total.toLocaleString('de-DE')}</b> {total === 1 ? 'Karte' : 'Karten'}
              {deckSort && <> · nach Anzahl Decks auf EDHREC{total > cards.length ? ` (die ${cards.length.toLocaleString('de-DE')} beliebtesten)` : ''}</>}
            </span>
          )}
          {loading && <Spinner className="h-4 w-4" />}
        </div>

        {isDefault && !compact && !scope && (
          <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
            {EXAMPLES.map((ex) => (
              <Chip key={ex.label} onClick={() => setFilters((f) => ({ ...f, ...(ex.patch ?? {}), text: ex.text ?? f.text }))}>
                {ex.label}
              </Chip>
            ))}
          </div>
        )}

        {error && !cards.length ? (
          <ErrorState error={error} onRetry={retry} />
        ) : !loading && cards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
            <div className="text-base font-semibold">Keine Karten gefunden</div>
            <p className="mt-1 text-sm text-muted">Probier weniger Filter oder andere Begriffe. Tipp: Englische Kartentexte durchsuchen, z. B. „flying“ oder „draw a card“.</p>
          </div>
        ) : (
          <div className={clsx('transition-opacity duration-150', stale && cards.length > 0 && 'pointer-events-none opacity-50')} aria-busy={loading}>
            {stale && !cards.length ? (
              <div className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${size}px, 44%), 1fr))` }}>
                {Array.from({ length: 12 }, (_, i) => (
                  <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
                ))}
              </div>
            ) : (
              <ArtScope franchise={effective.franchise ? getFranchise(effective.franchise) : null}>
              <ResultGrid cards={shownCards} size={size} subFor={subFor} dim={deckSort && !deckSortReady} favArt={effective.unique === 'cards' && effective.sets.length === 0} onAdd={onAdd} onCardClick={onCardClick} dragSource={dragSource} isInDeck={isInDeck} loadingMore={loading && !stale && cards.length > 0 && !deckSort} />
              </ArtScope>
            )}
          </div>
        )}
        <div ref={sentinel} className="h-8" />
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Filter"
        footer={
          <Button variant="primary" className="w-full" onClick={() => setSheet(false)}>
            {loading ? 'Suche läuft…' : `${total.toLocaleString('de-DE')} Karten anzeigen`}
          </Button>
        }
      >
        <FilterPanel filters={filters} onChange={patch} embedded={compact} deckIdentity={colorIdentity} />
      </Sheet>
    </div>
  )
}

export function SortControl({ filters, onChange, disabled, allowDecks = false }: { filters: SearchFilters; onChange: (p: Partial<SearchFilters>) => void; disabled?: boolean; /** offer "Meiste Decks (Commander)" */ allowDecks?: boolean }) {
  const desc = filters.dir === 'desc'
  return (
    <div className={clsx('flex h-11 items-center rounded-xl bg-surface-2 ring-1 ring-line', disabled && 'opacity-60')}>
      <select
        aria-label="Sortierung"
        value={filters.order}
        onChange={(e) => onChange({ order: e.target.value as SearchFilters['order'] })}
        className="h-full max-w-[11rem] cursor-pointer appearance-none bg-transparent pl-3.5 pr-2 text-sm outline-none [&>option]:bg-surface-2"
      >
        {SORT_OPTIONS.filter((o) => allowDecks || o.value !== 'decks').map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        title={desc ? 'Absteigend' : 'Aufsteigend'}
        onClick={() => onChange({ dir: desc ? 'asc' : 'desc' })}
        className="grid h-full w-10 place-items-center border-l border-line text-ink-2 hover:text-ink"
      >
        {desc ? <ArrowDownWideNarrow size={16} /> : <ArrowUpNarrowWide size={16} />}
      </button>
    </div>
  )
}

/** Removable chips for every active filter (quick overview, one tap to remove). */
export function ActiveChips({ filters, onChange }: { filters: SearchFilters; onChange: (p: Partial<SearchFilters>) => void }) {
  const chips: { key: string; label: ReactNode; clear: () => void }[] = []
  if (filters.colors.length)
    chips.push({
      key: 'c',
      label: (
        <span className="flex items-center gap-1">
          {filters.colorMode === 'exact' ? 'Genau' : filters.colorMode === 'atMost' ? 'Höchstens' : 'Enthält'}
          {filters.colors.map((c) => <ManaSymbol key={c} symbol={`{${c}}`} size={14} />)}
        </span>
      ),
      clear: () => onChange({ colors: [] }),
    })
  if (filters.colorless) chips.push({ key: 'cl', label: <span className="flex items-center gap-1">Farblos <ManaSymbol symbol="{C}" size={14} /></span>, clear: () => onChange({ colorless: false }) })
  if (filters.identity) chips.push({ key: 'id', label: <span className="flex items-center gap-1">Farbidentität {filters.identity.length ? filters.identity.map((c) => <ManaSymbol key={c} symbol={`{${c}}`} size={14} />) : <ManaSymbol symbol="{C}" size={14} />}</span>, clear: () => onChange({ identity: null }) })
  if (filters.mv.length) chips.push({ key: 'mv', label: `MW ${filters.mv.map((v) => (v === 7 ? '7+' : v)).join(', ')}`, clear: () => onChange({ mv: [] }) })
  if (filters.types.length) chips.push({ key: 't', label: filters.types.map((t) => TYPE_OPTIONS.find((o) => o.value === t)?.label ?? t).join(' / '), clear: () => onChange({ types: [] }) })
  if (filters.subtype.trim()) chips.push({ key: 'st', label: filters.subtype, clear: () => onChange({ subtype: '' }) })
  if (filters.rarities.length) chips.push({ key: 'r', label: filters.rarities.join(', '), clear: () => onChange({ rarities: [] }) })
  for (const s of filters.sets) chips.push({ key: `s-${s}`, label: <span className="flex items-center gap-1"><SetIcon code={s} rarity="rare" size={13} />{s.toUpperCase()}</span>, clear: () => onChange({ sets: filters.sets.filter((x) => x !== s) }) })
  if (filters.franchise) {
    const f = getFranchise(filters.franchise)
    chips.push({ key: 'fr', label: <span className="flex items-center gap-1">{f && <SetIcon code={f.icon} rarity="mythic" size={13} />}{f?.name ?? filters.franchise}</span>, clear: () => onChange({ franchise: '' }) })
  }
  for (const k of filters.keywords) chips.push({ key: `k-${k}`, label: k, clear: () => onChange({ keywords: filters.keywords.filter((x) => x !== k) }) })
  if (filters.commanderLegal) chips.push({ key: 'cl2', label: 'Commander-legal', clear: () => onChange({ commanderLegal: false }) })
  if (filters.isCommander) chips.push({ key: 'ic', label: 'Kann Commander sein', clear: () => onChange({ isCommander: false }) })
  if (filters.gameChanger) chips.push({ key: 'gc', label: 'Game Changer', clear: () => onChange({ gameChanger: false }) })
  if (filters.priceMin || filters.priceMax) chips.push({ key: 'p', label: `${filters.priceMin || '0'}–${filters.priceMax || '∞'} €`, clear: () => onChange({ priceMin: '', priceMax: '' }) })
  if (filters.artist.trim()) chips.push({ key: 'a', label: `Illustrator: ${filters.artist}`, clear: () => onChange({ artist: '' }) })
  if (!chips.length) return null
  return (
    <div className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={c.clear} className="flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-surface-2 pl-2.5 pr-1.5 text-xs text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong">
          {c.label}
          <X size={12} className="text-muted" />
        </button>
      ))}
    </div>
  )
}

const ResultGrid = memo(function ResultGrid({
  cards, size, favArt, onAdd, onCardClick, dragSource, isInDeck, loadingMore, subFor, dim,
}: {
  cards: ScryfallCard[]
  size: number
  /** line under the name, e.g. the deck count */
  subFor?: (c: ScryfallCard) => ReactNode
  dim?: boolean
  /** Lieblingsdrucke zeigen – nur in der Ansicht „Karten“ ohne Set-Filter, sonst zählt der echte Druck */
  favArt: boolean
  onAdd?: (c: ScryfallCard) => void
  onCardClick?: (c: ScryfallCard) => void
  dragSource?: boolean
  isInDeck?: (c: ScryfallCard) => number | boolean
  loadingMore: boolean
}) {
  return (
    <div className={clsx('grid gap-3 transition-opacity md:gap-4', dim && 'opacity-50')} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${size}px, 44%), 1fr))` }}>
      {cards.map((c, i) => (
        <ResultTile key={c.id} card={c} index={i} favArt={favArt} sub={subFor?.(c)} onAdd={onAdd} onCardClick={onCardClick} dragSource={dragSource} inDeck={isInDeck?.(c)} />
      ))}
      {loadingMore && Array.from({ length: 6 }, (_, i) => <div key={`sk-${i}`} className="card-frame skeleton rounded-[4.75%/3.5%]" />)}
    </div>
  )
})

const ResultTile = memo(function ResultTile({
  card, index, favArt, onAdd, onCardClick, dragSource, inDeck, sub,
}: {
  card: ScryfallCard
  index: number
  sub?: ReactNode
  favArt: boolean
  onAdd?: (c: ScryfallCard) => void
  onCardClick?: (c: ScryfallCard) => void
  dragSource?: boolean
  inDeck?: number | boolean
}) {
  const [added, setAdded] = useState(false)
  const t = useRef<number | undefined>(undefined)
  const count = typeof inDeck === 'number' ? inDeck : inDeck ? 1 : 0
  return (
    <div
      draggable={dragSource}
      onDragStart={
        dragSource
          ? (e) => {
              e.dataTransfer.effectAllowed = 'copy'
              e.dataTransfer.setData(CARD_DRAG_MIME, JSON.stringify(card))
              e.dataTransfer.setData('text/plain', card.name)
            }
          : undefined
      }
      className={clsx(dragSource && 'cursor-grab active:cursor-grabbing')}
    >
      <CardTile
        card={card}
        index={index}
        favArt={favArt}
        sub={sub}
        onClick={onCardClick ? () => onCardClick(card) : undefined}
        badge={count > 0 ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-black/75 px-1.5 text-xs font-bold text-gold-2 ring-1 ring-gold/40 backdrop-blur">{count}×</span> : undefined}
        action={
          onAdd ? (
            <button
              type="button"
              aria-label={`${card.name} hinzufügen`}
              title="Zum Deck hinzufügen"
              onClick={(e) => {
                e.stopPropagation()
                onAdd(card)
                setAdded(true)
                window.clearTimeout(t.current)
                t.current = window.setTimeout(() => setAdded(false), 900)
              }}
              className={clsx(
                'grid h-9 w-9 place-items-center rounded-full shadow-lg ring-1 backdrop-blur transition active:scale-90',
                added ? 'bg-success text-[#06251a] ring-success' : 'bg-gold text-on-gold ring-gold-2/60 hover:brightness-110',
              )}
            >
              {added ? <Check size={18} /> : <Plus size={18} />}
            </button>
          ) : undefined
        }
      />
    </div>
  )
})
