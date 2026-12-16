/**
 * PRINT PICKER – choose the exact printing (artwork, set, frame) for a deck entry.
 *
 * - All printings of the card (newest first, favourites on top), with set symbol, code,
 *   collector number, year, special labels and price.
 * - One compact strip: "Versionen" (every printing of this card in the deck with counts −/+ and
 *   "+ Version" to split e.g. lands into several artworks) and "Eigene Artworks".
 * - Keyboard: ←/→ (↑/↓ by row) moves the highlight, Enter applies, Esc closes. Click outside closes.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Check, ChevronLeft, Filter, Minus, Palette, Pause, Pencil, Plus, Search, SkipForward, Star, X } from 'lucide-react'
import { useCustomArts, useCustomArtUrl } from '@/store/customArts'
import { openCustomArtEditor } from '@/components/customArt/editorStore'
import { onWalkFinished, usePrintPicker, type PrintPickerTarget, type Walk } from './printPickerStore'
import { useDecks, variantsOf, type DeckCard } from '@/store/decks'
import { usePrints, useFavPrintIds } from '@/store/prints'
import { useSettings } from '@/store/settings'
import { dedupeArtworks, franchiseOfCard, loadPrints, loadSetMap, printLabels, printYear } from '@/lib/prints'
import { cardImage, priceEur, priceUsd, type ScryfallCard } from '@/lib/scryfall'
import { SetIcon } from '@/components/cards/SetIcon'
import { Spinner } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { toast } from '@/components/ui/toast'
import { useCardHover } from '@/components/cards/CardPreview'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

const TONE: Record<string, string> = {
  gold: 'bg-gold/15 text-gold-2 ring-gold/30',
  blue: 'bg-info/15 text-[#9cc9ff] ring-info/30',
  violet: 'bg-mana-b/15 text-[#cdb9f5] ring-mana-b/30',
  green: 'bg-success/15 text-success ring-success/30',
  muted: 'bg-white/5 text-ink-2 ring-line',
}

export function fmtPrice(c: { priceEur?: number | null; priceUsd?: number | null }, currency: 'eur' | 'usd') {
  const v = currency === 'usd' ? c.priceUsd ?? null : c.priceEur ?? null
  const alt = currency === 'usd' ? c.priceEur ?? null : c.priceUsd ?? null
  if (v != null) return currency === 'usd' ? `$${v.toFixed(2)}` : `${v.toFixed(2).replace('.', ',')} €`
  if (alt != null) return currency === 'usd' ? `${alt.toFixed(2).replace('.', ',')} €` : `$${alt.toFixed(2)}`
  return '–'
}

/** Mounted once in App – opens when usePrintPicker().open(...) is called. */
export function PrintPickerHost() {
  const target = usePrintPicker((s) => s.target)
  const close = usePrintPicker((s) => s.close)
  const walk = usePrintPicker((s) => s.walk)
  useEffect(() => {
    onWalkFinished((n) => toast.success(`Fertig – alle ${n} Karten durchgeklickt`))
  }, [])
  const closeOrPause = useCallback(() => {
    const w = usePrintPicker.getState().walk
    close()
    if (w) toast.success(`Pausiert bei Karte ${w.index + 1} von ${w.items.length} – über „Durchklicken fortsetzen“ geht es weiter`)
  }, [close])
  useEffect(() => {
    if (!target) return
    // opening the versions counts as "looked at" – even when nothing is changed
    if (!target.browse) useDecks.getState().markPrintSeen(target.deckId, [target.name])
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [target])
  return createPortal(
    <AnimatePresence>
      {target && (
        <div className="fixed inset-0 z-[85]">
          <motion.div className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeOrPause} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Version wählen"
            className="glass absolute inset-x-0 bottom-0 flex h-[94dvh] flex-col overflow-hidden rounded-t-3xl border-t border-white/10 shadow-2xl md:inset-auto md:left-1/2 md:top-1/2 md:h-[min(880px,92dvh)] md:w-[min(1220px,95vw)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
          >
            <PickerBody key={`${target.deckId}-${target.name}-${target.board}`} target={target} walk={walk} onClose={closeOrPause} />
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function PickerBody({ target, walk, onClose }: { target: PrintPickerTarget; walk: Walk | null; onClose: () => void }) {
  // in the walkthrough a finished choice moves on to the next card instead of closing
  const done = useCallback(() => (walk ? usePrintPicker.getState().next() : onClose()), [walk, onClose])
  const deck = useDecks((s) => s.decks.find((d) => d.id === target.deckId))
  const { swapPrint, setQty, addCard } = useDecks.getState()
  const currency = useSettings((s) => s.currency)
  const favIds = useFavPrintIds()
  // sort order uses the favourites as they were when the picker opened – starring a print
  // must not make it jump to the top (it moves up the next time the picker opens)
  const [sortFavIds] = useState(() => new Set(favIds))
  const toggleFav = usePrints((s) => s.toggle)
  const browse = !!target.browse || !deck
  // tokens: different tokens share a name ("Soldier") – only the entries of this very token
  const [tokenOracle] = useState(() => (target.board === 'tokens' ? target.oracleId ?? deck?.tokens?.find((c) => c.id === target.printId)?.oracleId : undefined))
  const variants = useMemo(
    () => (deck && !target.browse ? variantsOf(deck, target.name, target.board).filter((v) => !tokenOracle || v.oracleId === tokenOracle) : []),
    [deck, target.name, target.board, target.browse, tokenOracle],
  )
  const [selected, setSelected] = useState<string | 'new'>(target.addMode ? 'new' : target.printId ?? variants[0]?.id ?? 'new')
  const selectedVariant = variants.find((v) => v.id === selected)
  // if the selected variant disappeared (merged/removed) fall back to the first one
  useEffect(() => {
    if (selected !== 'new' && !variants.some((v) => v.id === selected)) setSelected(variants[0]?.id ?? 'new')
  }, [variants, selected])

  const ref = variants[0] ?? ({ name: target.name, oracleId: target.oracleId ?? tokenOracle } as DeckCard)
  const [prints, setPrints] = useState<ScryfallCard[] | null>(null)
  const [error, setError] = useState<Error>()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setError(undefined)
    void loadSetMap().catch(() => undefined)
    loadPrints({ oracleId: ref.oracleId, name: ref.name })
      .then((p) => alive && setPrints(p))
      .catch((e) => alive && setError(e))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref.oracleId, ref.name, tick])

  // ---- filters
  const [franchise, setFranchise] = useState<string>('')
  const [setQuery, setSetQuery] = useState('')
  const [dedupe, setDedupe] = useState(false)
  const [hideDigital, setHideDigital] = useState(true)
  const [onlyFav, setOnlyFav] = useState(false)
  const [showFilters, setShowFilters] = useState(false)

  const franchises = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of prints ?? []) {
      const f = franchiseOfCard(p)
      if (f) m.set(f.id, f.name)
    }
    return [...m].sort((a, b) => a[1].localeCompare(b[1]))
  }, [prints])

  const list = useMemo(() => {
    let l = prints ?? []
    if (hideDigital) l = l.filter((p) => !p.digital || favIds.has(p.id))
    if (franchise) l = l.filter((p) => franchiseOfCard(p)?.id === franchise)
    if (setQuery.trim()) {
      const q = setQuery.trim().toLowerCase()
      l = l.filter((p) => p.set_name.toLowerCase().includes(q) || p.set.includes(q) || p.collector_number.toLowerCase() === q || (p.artist ?? '').toLowerCase().includes(q))
    }
    if (onlyFav) l = l.filter((p) => favIds.has(p.id))
    if (dedupe) l = dedupeArtworks(l, (id) => favIds.has(id))
    // favourites first (as of opening), otherwise newest first (API order)
    return [...l].sort((a, b) => Number(sortFavIds.has(b.id)) - Number(sortFavIds.has(a.id)))
  }, [prints, hideDigital, franchise, setQuery, onlyFav, dedupe, favIds, sortFavIds])

  // ---- highlight + keyboard
  const [hi, setHi] = useState(0)
  /** how the next highlight change scrolls: on open instantly, keyboard smoothly, mouse hover never */
  const scrollMode = useRef<ScrollBehavior | null>('instant')
  useLayoutEffect(() => {
    const cur = selectedVariant ? list.findIndex((p) => p.id === selectedVariant.id) : -1
    scrollMode.current = 'instant'
    setHi(cur >= 0 ? cur : 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.length, selected])
  const gridRef = useRef<HTMLDivElement>(null)
  const highlighted = list[hi]

  const cols = () => {
    const g = gridRef.current
    if (!g) return 1
    return Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').length)
  }

  const apply = useCallback(
    (p: ScryfallCard) => {
      if (browse || !deck) {
        if (!requireAccount(NEEDS_ACCOUNT.prints)) return
        const on = toggleFav(p)
        toast.success(on ? `★ Favorit: ${p.set_name}` : `Favorit entfernt: ${p.set_name}`)
        return
      }
      if (selected === 'new' || !selectedVariant) {
        addCard(deck.id, p, { qty: 1, board: target.board, explicitPrint: true })
        setSelected(p.id)
        toast.success(`Version hinzugefügt: ${p.set_name}`)
        return
      }
      if (p.id === selectedVariant.id) {
        // picking the official print again drops an own artwork
        if (selectedVariant.custom) useDecks.getState().setCustomArt(deck.id, target.board, selectedVariant.id, undefined)
        if (variants.length <= 1) done()
        return
      }
      swapPrint(deck.id, selectedVariant.id, p, target.board)
      setSelected(p.id)
      if (variants.length <= 1) done()
    },
    [browse, deck, selected, selectedVariant, variants.length, target.board, addCard, swapPrint, done, toggleFav],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && !['Escape', 'Enter'].includes(e.key)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        scrollMode.current = 'smooth'
        setHi((h) => Math.min(list.length - 1, h + 1))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        scrollMode.current = 'smooth'
        setHi((h) => Math.max(0, h - 1))
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        scrollMode.current = 'smooth'
        setHi((h) => Math.min(list.length - 1, h + cols()))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        scrollMode.current = 'smooth'
        setHi((h) => Math.max(0, h - cols()))
      } else if (e.key === 'Enter' && highlighted) {
        e.preventDefault()
        apply(highlighted)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [list.length, highlighted, apply, onClose])

  // the picker opens right at the selected print (no visible scrolling); keyboard moves animate,
  // hovering a half visible row must not scroll the grid
  useLayoutEffect(() => {
    const mode = scrollMode.current
    scrollMode.current = null
    if (mode) gridRef.current?.querySelector(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest', behavior: mode })
  }, [hi])

  const usedIds = new Set(variants.map((v) => v.id))
  const total = variants.reduce((s, v) => s + v.qty, 0)

  return (
    <>
      {/* header */}
      <div className="flex items-center gap-3 border-b border-line px-4 py-3 md:px-5">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-white/15 md:hidden" style={{ position: 'absolute', left: 0, right: 0, top: 6 }} />
        <div className="min-w-0 flex-1">
          <div className={clsx('text-xs', !browse && selected === 'new' ? 'text-gold-2' : 'text-muted')}>
            {browse
              ? 'Alle Versionen · Klick = als Favorit merken'
              : selected === 'new'
                ? 'Weitere Version: unten eine wählen – sie kommt 1× dazu'
                : `Version wählen${total > 0 ? ` · ${total}× im Deck` : ''}`}
          </div>
          <h2 className="truncate text-lg font-semibold">{target.name}</h2>
        </div>
        {walk && <WalkControls walk={walk} onPause={onClose} />}
        <button onClick={() => setShowFilters((v) => !v)} className={clsx('grid h-10 w-10 place-items-center rounded-xl text-ink-2 hover:bg-white/8 md:hidden', showFilters && 'bg-white/10 text-ink')} aria-label="Filter">
          <Filter size={18} />
        </button>
        <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-xl text-ink-2 hover:bg-white/8" aria-label="Schließen (Esc)">
          <X size={20} />
        </button>
      </div>

      {walk && (
        <div className="h-1 w-full bg-white/5" aria-hidden>
          <div className="h-full bg-gradient-to-r from-gold to-gold-2 transition-[width] duration-300" style={{ width: `${((walk.index + 1) / walk.items.length) * 100}%` }} />
        </div>
      )}
      {/* your versions + own artworks: one compact row */}
      <div className="scroll-x items-center gap-1.5 border-b border-line px-4 py-2 md:px-5">
        {!browse && (
          <>
            <span className="mr-0.5 text-[11px] font-medium uppercase tracking-wide text-muted" title="Version anklicken und dann unten eine neue wählen">
              Versionen
            </span>
            {variants.map((v) => (
              <div
                key={v.id}
                className={clsx('flex h-9 items-center gap-1 rounded-lg pl-1 pr-0.5 ring-1 transition', selected === v.id ? 'bg-gold/10 ring-gold/60' : 'bg-surface-2 ring-line hover:ring-line-strong')}
              >
                <button onClick={() => setSelected(v.id)} className="flex h-full items-center gap-1.5 text-left" title={`${v.setName ?? v.set.toUpperCase()} #${v.collector}`}>
                  {v.image && <img src={v.image} alt="" className="card-frame w-5 rounded-[4.75%/3.5%]" />}
                  <SetIcon code={v.set} rarity={v.rarity} size={12} />
                  <span className="text-xs font-medium">
                    {v.set.toUpperCase()} <span className="font-normal text-muted">#{v.collector}</span>
                  </span>
                </button>
                <span className="ml-0.5 flex items-center rounded-md bg-black/30 ring-1 ring-line">
                  <button className="grid h-6 w-6 place-items-center text-ink-2 hover:text-ink" aria-label="Weniger" onClick={() => deck && setQty(deck.id, v.id, v.qty - 1, target.board)}>
                    <Minus size={12} />
                  </button>
                  <span className="min-w-4 text-center text-xs font-semibold tabular-nums">{v.qty}</span>
                  <button className="grid h-6 w-6 place-items-center text-ink-2 hover:text-ink" aria-label="Mehr" onClick={() => deck && setQty(deck.id, v.id, v.qty + 1, target.board)}>
                    <Plus size={12} />
                  </button>
                </span>
              </div>
            ))}
            <button
              onClick={() => setSelected('new')}
              title="Weitere Version hinzufügen (z. B. verschiedene Artworks bei Standardländern)"
              className={clsx(
                'flex h-9 items-center gap-1 rounded-lg border border-dashed px-2.5 text-xs transition',
                selected === 'new' ? 'border-gold bg-gold/10 text-gold-2' : 'border-line-strong text-ink-2 hover:text-ink',
              )}
            >
              <Plus size={13} /> Version
            </button>
            <span className="mx-1.5 h-6 w-px bg-line" aria-hidden />
          </>
        )}
        <OwnArtworks
          oracleId={ref.oracleId}
          name={target.name}
          current={selectedVariant?.custom}
          onPick={
            deck && selectedVariant && !browse
              ? (id) => useDecks.getState().setCustomArt(deck.id, target.board, selectedVariant.id, selectedVariant.custom === id ? undefined : id)
              : undefined
          }
          onNew={() =>
            openCustomArtEditor({
              cardId: selectedVariant?.id ?? target.printId,
              name: target.name,
              deck: deck && selectedVariant && !browse ? { deckId: deck.id, board: target.board, printId: selectedVariant.id } : undefined,
            })
          }
        />
      </div>

      {/* filters */}
      <div className={clsx('flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 md:flex md:px-5', showFilters ? 'flex' : 'hidden')}>
        <label className="relative flex min-w-[180px] flex-1 items-center md:max-w-xs">
          <Search size={15} className="pointer-events-none absolute left-3 text-muted" />
          <input
            value={setQuery}
            onChange={(e) => setSetQuery(e.target.value)}
            placeholder="Set, Code, Nummer, Künstler…"
            className="h-9 w-full rounded-lg bg-surface-2 pl-9 pr-3 text-[15px] ring-1 ring-line outline-none focus:ring-gold/50"
          />
        </label>
        <select
          value={franchise}
          onChange={(e) => setFranchise(e.target.value)}
          className="h-9 rounded-lg bg-surface-2 px-2.5 text-sm ring-1 ring-line outline-none focus:ring-gold/50"
          aria-label="Franchise"
        >
          <option value="">Alle Franchises</option>
          {franchises.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <FilterToggle on={dedupe} onClick={() => setDedupe((v) => !v)}>Gleiche Artworks ausblenden</FilterToggle>
        <FilterToggle on={hideDigital} onClick={() => setHideDigital((v) => !v)}>Digitale ausblenden</FilterToggle>
        <FilterToggle on={onlyFav} onClick={() => setOnlyFav((v) => !v)}>
          <Star size={13} className={onlyFav ? 'fill-gold text-gold' : ''} /> Nur Favoriten
        </FilterToggle>
        <span className="ml-auto text-xs text-muted">{prints ? `${list.length} von ${prints.length} Versionen` : ''}</span>
      </div>

      {/* body */}
      <div className="flex min-h-0 flex-1">
        {/* preview (desktop) */}
        <aside className="hidden w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-line p-5 lg:flex">
          {highlighted ? (
            <>
              <img src={cardImage(highlighted, 'large') ?? cardImage(highlighted)} alt={highlighted.name} className="card-frame w-full rounded-[4.75%/3.5%] shadow-[0_24px_50px_-20px_rgba(0,0,0,.9)] ring-1 ring-white/10" />
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center gap-2 font-medium">
                  <SetIcon code={highlighted.set} rarity={highlighted.rarity} size={18} />
                  <span className="truncate">{highlighted.set_name}</span>
                </div>
                <div className="text-muted">
                  {highlighted.set.toUpperCase()} · #{highlighted.collector_number} · {printYear(highlighted)}
                </div>
                {highlighted.artist && <div className="text-muted">Illustration: {highlighted.artist}</div>}
                <div className="flex flex-wrap gap-1">
                  {printLabels(highlighted).map((l) => (
                    <span key={l.text} className={clsx('rounded-full px-2 py-0.5 text-[11px] font-medium ring-1', TONE[l.tone])}>
                      {l.text}
                    </span>
                  ))}
                </div>
                <div className="font-semibold">{fmtPrice({ priceEur: priceEur(highlighted), priceUsd: priceUsd(highlighted) }, currency)}</div>
              </div>
              <div className="mt-auto flex gap-2">
                <button onClick={() => apply(highlighted)} className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold text-sm font-semibold text-on-gold">
                  {browse ? <Star size={16} /> : <Check size={16} />} {browse ? (favIds.has(highlighted.id) ? 'Favorit entfernen' : 'Als Favorit') : selected === 'new' ? 'Hinzufügen' : walk && variants.length <= 1 ? 'Übernehmen & weiter' : 'Übernehmen'} <kbd className="rounded bg-black/15 px-1 text-[10px]">↵</kbd>
                </button>
                <button
                  onClick={() => toggleFav(highlighted)}
                  className="grid h-10 w-10 place-items-center rounded-xl bg-surface-3 ring-1 ring-line hover:ring-line-strong"
                  aria-label="Als Favorit"
                  title="Als Favorit markieren"
                >
                  <Star size={17} className={favIds.has(highlighted.id) ? 'fill-gold text-gold' : 'text-ink-2'} />
                </button>
              </div>
              <div className="text-[11px] text-muted">← → wählen · ↵ übernehmen{walk ? ' & weiter · Esc pausieren' : ' · Esc schließen'}</div>
            </>
          ) : (
            <div className="card-frame skeleton w-full rounded-[4.75%/3.5%]" />
          )}
        </aside>

        {/* grid */}
        <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
          {error && <ErrorState error={error} onRetry={() => setTick((t) => t + 1)} />}
          {!prints && !error && (
            <div className="grid h-40 place-items-center">
              <Spinner />
            </div>
          )}
          {prints && list.length === 0 && <div className="py-16 text-center text-sm text-muted">Keine Version passt zu den Filtern.</div>}
          <div ref={gridRef} className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] md:gap-4">
            {list.map((p, i) => (
              <PrintTile
                key={p.id}
                p={p}
                idx={i}
                highlighted={i === hi}
                inDeck={usedIds.has(p.id)}
                isSelected={selectedVariant?.id === p.id}
                fav={favIds.has(p.id)}
                currency={currency}
                onHover={() => {
                  scrollMode.current = null
                  setHi(i)
                }}
                onApply={() => apply(p)}
                onFav={() => toggleFav(p)}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  )
}

function FilterToggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={clsx('inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm ring-1 transition', on ? 'bg-gold/12 text-gold-2 ring-gold/40' : 'bg-surface-2 text-ink-2 ring-line hover:text-ink')}
    >
      {children}
    </button>
  )
}

function PrintTile({
  p, idx, highlighted, inDeck, isSelected, fav, currency, onHover, onApply, onFav,
}: {
  p: ScryfallCard
  idx: number
  highlighted: boolean
  inDeck: boolean
  isSelected: boolean
  fav: boolean
  currency: 'eur' | 'usd'
  onHover: () => void
  onApply: () => void
  onFav: () => void
}) {
  const labels = printLabels(p)
  const hover = useCardHover({ name: p.name, image: cardImage(p, 'normal') })
  return (
    <div data-idx={idx} className="group/pt flex flex-col gap-1.5" onPointerEnter={(e) => e.pointerType === "mouse" && onHover()}>
      <div
        {...hover}
        role="button"
        tabIndex={-1}
        onClick={onApply}
        className={clsx(
          'card-frame relative cursor-pointer overflow-hidden rounded-[4.75%/3.5%] bg-surface-2 ring-2 transition duration-150',
          highlighted ? 'ring-gold shadow-[var(--shadow-glow)]' : isSelected ? 'ring-gold/50' : 'ring-transparent hover:ring-white/25',
        )}
      >
        <img src={cardImage(p, 'normal')} alt={`${p.name} – ${p.set_name}`} loading="lazy" decoding="async" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
        <button
          onClick={(e) => {
            e.stopPropagation()
            onFav()
          }}
          className={clsx('absolute right-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full bg-black/60 backdrop-blur transition', fav ? 'opacity-100' : 'opacity-70 md:opacity-0 md:group-hover/pt:opacity-100')}
          aria-label={fav ? 'Favorit entfernen' : 'Als Favorit'}
        >
          <Star size={15} className={fav ? 'fill-gold text-gold' : 'text-white'} />
        </button>
        {inDeck && <span className="absolute left-1.5 top-1.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-bold text-on-gold shadow">Im Deck</span>}
      </div>
      <div className="px-0.5 text-[11px] leading-tight">
        <div className="flex items-center gap-1.5">
          <SetIcon code={p.set} rarity={p.rarity} size={13} />
          <span className="truncate font-medium text-ink-2" title={p.set_name}>{p.set_name}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-1 text-muted">
          <span className="truncate">
            {p.set.toUpperCase()} #{p.collector_number} · {printYear(p)}
          </span>
          <span className="shrink-0 tabular-nums text-ink-2">{fmtPrice({ priceEur: priceEur(p), priceUsd: priceUsd(p) }, currency)}</span>
        </div>
        {labels.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {labels.slice(0, 2).map((l) => (
              <span key={l.text} className={clsx('rounded-full px-1.5 py-px text-[10px] font-medium ring-1', TONE[l.tone])}>
                {l.text}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Own artworks of this card (inline in the versions row): pick one for the selected deck entry, edit, or create a new one. */
function OwnArtworks({ oracleId, name, current, onPick, onNew }: { oracleId?: string; name: string; current?: string; onPick?: (id: string) => void; onNew: () => void }) {
  const all = useCustomArts((s) => s.arts)
  const arts = useMemo(() => all.filter((a) => (oracleId && a.oracleId === oracleId) || a.oracleName === name || a.name === name), [all, oracleId, name])
  return (
    <>
      {arts.map((a) => (
        <OwnArtTile key={a.id} id={a.id} label={a.name} active={current === a.id} onPick={onPick ? () => onPick(a.id) : undefined} />
      ))}
      <button
        type="button"
        onClick={onNew}
        title="Eigenes Artwork erstellen"
        className="flex h-9 items-center gap-1 rounded-lg border border-dashed border-line-strong px-2.5 text-xs text-ink-2 transition hover:border-gold/60 hover:text-gold-2"
      >
        <Palette size={13} /> Eigenes Artwork
      </button>
    </>
  )
}

function OwnArtTile({ id, label, active, onPick }: { id: string; label: string; active: boolean; onPick?: () => void }) {
  const url = useCustomArtUrl(id)
  return (
    <div className={clsx('flex h-9 items-center gap-1 rounded-lg pl-1 pr-0.5 ring-1 transition', active ? 'bg-gold/10 ring-gold/60' : 'bg-surface-2 ring-line hover:ring-line-strong')}>
      <button
        type="button"
        onClick={onPick}
        disabled={!onPick}
        className="flex h-full items-center gap-1.5 text-left disabled:cursor-default"
        title={onPick ? (active ? 'Wieder das offizielle Bild verwenden' : 'Eigenes Artwork für die gewählte Version verwenden') : label}
      >
        {url ? <img src={url} alt="" className="card-frame w-5 rounded-[4.75%/3.5%]" /> : <span className="card-frame skeleton w-5 rounded-[4.75%/3.5%]" />}
        <span className="max-w-[96px] truncate text-xs font-medium">{label}</span>
        {active && <Check size={12} className="text-gold" />}
      </button>
      <button type="button" aria-label="Artwork bearbeiten" onClick={() => openCustomArtEditor({ artId: id })} className="grid h-6 w-6 place-items-center rounded-md text-muted hover:bg-white/8 hover:text-ink">
        <Pencil size={12} />
      </button>
    </div>
  )
}

/** Walkthrough ("Alle Karten durchklicken"): position, back, skip, pause. */
function WalkControls({ walk, onPause }: { walk: Walk; onPause: () => void }) {
  const { next, prev } = usePrintPicker.getState()
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <span className="mr-1 hidden text-sm tabular-nums text-ink-2 sm:inline">
        Karte <b className="text-ink">{walk.index + 1}</b> / {walk.items.length}
      </span>
      <button onClick={prev} disabled={walk.index === 0} className="grid h-10 w-10 place-items-center rounded-xl text-ink-2 hover:bg-white/8 disabled:opacity-30" aria-label="Vorherige Karte" title="Vorherige Karte">
        <ChevronLeft size={19} />
      </button>
      <button onClick={next} className="flex h-10 items-center gap-1.5 rounded-xl bg-surface-3 px-3 text-sm ring-1 ring-line hover:ring-line-strong" title="Diese Version behalten und zur nächsten Karte">
        <SkipForward size={16} /> <span className="hidden sm:inline">{walk.index + 1 >= walk.items.length ? 'Fertig' : 'Weiter'}</span>
      </button>
      <button onClick={onPause} className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-ink-2 hover:bg-white/8" title="Pausieren – später an dieser Stelle fortsetzen (Esc)">
        <Pause size={16} /> <span className="hidden md:inline">Pause</span>
      </button>
    </div>
  )
}
