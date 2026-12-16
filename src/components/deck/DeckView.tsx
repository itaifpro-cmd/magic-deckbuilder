/**
 * Read-only deck view in the look of the deck editor: commanders, count, price, bracket, Game
 * Changers, grouping / sorting / card size, statistics and sample hand. Used for decks that are not
 * (yet) your own – shared decks (/s/:id) and real player decks from EDHREC (/deck/edhrec/:hash).
 * The page passes its own actions ("In meine Decks", "Drucken" …) and extra chips.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, BarChart3, ChevronDown, Layers, Shuffle, SlidersHorizontal, Zap } from 'lucide-react'
import { Button, IconButton } from '@/components/ui/Button'
import { Chip } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { CardImage } from '@/components/cards/CardImage'
import { ColorBar, ColorPips } from '@/components/cards/ColorPips'
import { SetIcon } from '@/components/cards/SetIcon'
import { GROUP_LABELS, SORT_LABELS, groupCards, sortCards, type GroupMode, type SortMode } from '@/components/deck/grouping'
import { DeckStats } from '@/components/deck/DeckStats'
import { SampleHand } from '@/components/deck/SampleHand'
import { BracketChip, BracketSheet } from '@/components/deck/BracketPanel'
import { useDeckBracket } from '@/lib/bracket'
import { cardStatusOf, useCardStatus } from '@/lib/cardStatus'
import { deckColorIdentity, deckCount, deckPrice, type Board, type Deck, type DeckCard } from '@/store/decks'
import { useSettings } from '@/store/settings'
import { isChosenPrint, useFavPrintIds } from '@/store/prints'
import { useStyledArt } from '@/components/cards/artDisplay'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { useDeckTokens } from './useDeckTokens'

// same view settings as the editor, so both look alike
const SIZE_KEY = 'mf-deck-card-size'
const VIEW_KEY = 'mf-deck-view'

function readView(): { group: GroupMode; sort: SortMode; dir: 1 | -1; size: number } {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}')
    const size = Number(localStorage.getItem(SIZE_KEY)) || 150
    return { group: v.group ?? 'type', sort: v.sort ?? 'name', dir: v.dir ?? 1, size: Math.min(260, Math.max(90, size)) }
  } catch {
    return { group: 'type', sort: 'name', dir: 1, size: 150 }
  }
}

function money(v: number, currency: 'eur' | 'usd') {
  return currency === 'usd' ? `$${v.toFixed(2)}` : `${v.toFixed(2).replace('.', ',')} €`
}

export function DeckView({
  deck,
  kicker,
  chips,
  actions,
  notice,
  children,
}: {
  deck: Deck
  /** small line above the name, e.g. "Spieler-Deck · EDHREC" */
  kicker: ReactNode
  /** extra chips next to count / price / bracket */
  chips?: ReactNode
  /** buttons on the right of the header */
  actions: ReactNode
  /** hint shown under the header (e.g. cards that were not found) */
  notice?: ReactNode
  /** extra content under the cards */
  children?: ReactNode
}) {
  const currency = useSettings((s) => s.currency)
  const [view, setView] = useState(readView)
  const [board, setBoard] = useState<Board>('main')
  const [viewSheet, setViewSheet] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [handOpen, setHandOpen] = useState(false)
  const [gcOpen, setGcOpen] = useState(false)
  const [bracketOpen, setBracketOpen] = useState(false)

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ group: view.group, sort: view.sort, dir: view.dir }))
      localStorage.setItem(SIZE_KEY, String(view.size))
    } catch {
      /* ignore */
    }
  }, [view])

  const ci = deckColorIdentity(deck)
  const count = deckCount(deck)
  const bracket = useDeckBracket(deck)
  const statusAt = useCardStatus((s) => s.updatedAt)
  const gcCards = useMemo(() => {
    const out: DeckCard[] = []
    for (const c of [...deck.commanders, ...deck.cards]) if (cardStatusOf(c.name, undefined, { gameChanger: c.gameChanger, legal: c.legal }) === 'gc' && !out.some((o) => o.name === c.name)) out.push(c)
    return out
  }, [deck.commanders, deck.cards, statusAt])

  // tokens: the deck's own list, or (EDHREC decks, older shares) the ones its cards make
  const tokenInfo = useDeckTokens(deck, false)
  const tokens = deck.tokens ?? tokenInfo.needed ?? []
  const list = board === 'main' ? deck.cards : board === 'side' ? deck.side ?? [] : board === 'tokens' ? tokens : deck.maybe
  const groups = useMemo(() => groupCards(sortCards(list, view.sort, currency, view.dir), view.group), [list, view.sort, view.group, view.dir, currency])
  const boards: { value: Board; label: string }[] = [
    { value: 'main', label: `Deck · ${count}` },
    ...(deck.side?.length ? [{ value: 'side' as Board, label: `Sideboard · ${deck.side.reduce((s, c) => s + c.qty, 0)}` }] : []),
    ...(deck.maybe.length ? [{ value: 'maybe' as Board, label: `Vielleicht · ${deck.maybe.reduce((s, c) => s + c.qty, 0)}` }] : []),
    ...(tokens.length ? [{ value: 'tokens' as Board, label: `Token · ${tokens.reduce((s, c) => s + c.qty, 0)}` }] : []),
  ]

  /** Scroll to a card and flash it. */
  const jumpTo = (c: DeckCard) => {
    if (board !== 'main' && deck.cards.some((x) => x.id === c.id)) setBoard('main')
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-view-card="${c.id}"]`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.remove('mf-flash')
      void el.offsetWidth
      el.classList.add('mf-flash')
      setTimeout(() => el.classList.remove('mf-flash'), 2200)
    }, 120)
  }

  const cover = deck.coverArt ?? deck.commanders[0]?.art
  // Kartenbilder "Beste Version": for automatically picked prints only – chosen prints stay
  const styled = useStyledArt()
  const favIds = useFavPrintIds()
  const swapArt = (c: DeckCard) => styled && !isChosenPrint(c, deck.source, favIds)
  return (
    <>
      {/* ---------------- header */}
      <header className="relative -mx-4 -mt-4 mb-5 px-4 pb-5 pt-6 md:-mx-6 md:-mt-8 md:px-6 md:pt-10">
        {cover && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <img src={cover} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover object-[center_30%] opacity-50 blur-xl" />
            <div className="absolute inset-0 bg-gradient-to-b from-bg/10 via-bg/55 to-bg" />
          </div>
        )}
        <div className="relative mx-auto flex max-w-[1400px] flex-col gap-5 md:flex-row md:items-end">
          {deck.commanders.length > 0 && (
            <div className="flex shrink-0 gap-3">
              {deck.commanders.map((c) => (
                <div key={c.id} className="w-[112px] md:w-[150px]" data-view-card={c.id}>
                  <CardImage detail favArt={swapArt(c)} card={{ name: c.name, id: c.id, image: c.image, backImage: c.backImage, typeLine: c.typeLine }} />
                </div>
              ))}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2 text-sm text-muted">
              <ColorPips colors={ci} size={16} />
              <span>{kicker}</span>
            </div>
            <h1 className="text-[26px] font-semibold leading-tight tracking-tight md:text-4xl">{deck.name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className={clsx('rounded-full px-3 py-1 font-semibold ring-1', count === 100 ? 'bg-success/10 text-success ring-success/30' : 'bg-white/5 text-ink-2 ring-line')}>{count}/100</span>
              <span className="rounded-full bg-white/5 px-3 py-1 text-ink-2 ring-1 ring-line" title="Preis der Karten in diesen Drucken (Scryfall)">
                {money(deckPrice(deck, currency), currency)}
              </span>
              <BracketChip state={bracket} onOpen={() => setBracketOpen(true)} />
              <button
                onClick={() => setGcOpen((v) => !v)}
                aria-expanded={gcOpen}
                className={clsx('flex items-center gap-1.5 rounded-full px-3 py-1 ring-1', gcCards.length ? 'bg-[var(--mark-gc)]/10 text-ink ring-[var(--mark-gc)]/40 hover:bg-[var(--mark-gc)]/15' : 'bg-white/5 text-ink-2 ring-line hover:bg-white/8')}
                title="Game Changer im Deck (wichtig für die Brackets)"
              >
                <Zap size={14} className="text-[var(--mark-gc)]" /> {gcCards.length} Game Changer
                <ChevronDown size={14} className={clsx('transition', gcOpen && 'rotate-180')} />
              </button>
              {chips}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {actions}
              <Button icon={<BarChart3 size={16} />} onClick={() => setStatsOpen(true)}>
                Statistik
              </Button>
              <Button icon={<Shuffle size={16} />} onClick={() => setHandOpen(true)}>
                Probehand
              </Button>
            </div>
          </div>
        </div>
        {gcOpen && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="relative mx-auto mt-4 max-w-[1400px] rounded-xl bg-white/[.03] p-3 text-sm ring-1 ring-line">
            <div className="font-medium">
              {gcCards.length ? `${gcCards.length} Game Changer im Deck` : 'Keine Game Changer im Deck'}
              <span className="ml-2 text-xs font-normal text-muted">
                {gcCards.length === 0 ? 'passt zu Bracket 1–2' : gcCards.length <= 3 ? 'bis 3 erlaubt in Bracket 3 (ohne Fast Mana)' : gcCards.length <= 6 ? 'bis 6 erlaubt in Bracket 4' : 'mehr als 6 → Bracket 5'} ·{' '}
                <button type="button" onClick={() => setBracketOpen(true)} className="underline decoration-dotted hover:text-ink">
                  Bracket-Details
                </button>{' '}
                ·{' '}
                <Link to="/gamechangers" className="underline decoration-dotted hover:text-ink">
                  offizielle Liste
                </Link>
              </span>
            </div>
            {gcCards.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {gcCards.map((c) => (
                  <button key={c.id} type="button" onClick={() => jumpTo(c)} className="flex items-center gap-2 rounded-xl bg-surface-2 p-1.5 pr-3 text-left text-xs ring-1 ring-line transition hover:ring-[var(--mark-gc)]">
                    <img src={c.image} alt="" className="card-frame w-8 rounded-[4.75%/3.5%]" />
                    <span className="max-w-[160px] truncate font-medium">{c.name}</span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
        {notice && <div className="relative mx-auto mt-4 max-w-[1400px]">{notice}</div>}
        <ColorBar colors={ci} className="absolute inset-x-0 bottom-0 opacity-60" />
      </header>

      {/* ---------------- toolbar */}
      <div className="sticky top-14 z-30 -mx-4 mb-4 border-b border-line bg-bg/85 px-4 py-2.5 backdrop-blur md:top-16 md:-mx-6 md:px-6">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2">
          {boards.length > 1 ? (
            <div className="flex gap-1.5">
              {boards.map((b) => (
                <Chip key={b.value} active={board === b.value} onClick={() => setBoard(b.value)}>
                  {b.label}
                </Chip>
              ))}
            </div>
          ) : (
            <span className="text-sm font-medium text-ink-2">{boards[0].label}</span>
          )}
          <button type="button" onClick={() => setViewSheet(true)} className="ml-auto flex h-8 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-sm text-ink-2 ring-1 ring-line md:hidden">
            <SlidersHorizontal size={15} /> Ansicht
          </button>
          <div className="ml-auto hidden flex-wrap items-center gap-2 md:flex">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Gruppieren
              <select value={view.group} onChange={(e) => setView((v) => ({ ...v, group: e.target.value as GroupMode }))} className="h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none">
                {(Object.keys(GROUP_LABELS) as GroupMode[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              Sortieren
              <select value={view.sort} onChange={(e) => setView((v) => ({ ...v, sort: e.target.value as SortMode }))} className="h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none">
                {(Object.keys(SORT_LABELS) as SortMode[]).map((g) => (
                  <option key={g} value={g}>
                    {SORT_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
            <IconButton label={view.dir === 1 ? 'Aufsteigend' : 'Absteigend'} onClick={() => setView((v) => ({ ...v, dir: v.dir === 1 ? -1 : 1 }))} className="h-8 w-8">
              {view.dir === 1 ? <ArrowUpNarrowWide size={16} /> : <ArrowDownWideNarrow size={16} />}
            </IconButton>
            <label className="flex items-center gap-2 text-xs text-muted" title="Kartengröße">
              <Layers size={14} />
              <input type="range" min={90} max={260} step={10} value={view.size} onChange={(e) => setView((v) => ({ ...v, size: Number(e.target.value) }))} className="w-24 accent-[var(--color-gold)]" aria-label="Kartengröße" />
            </label>
          </div>
          <ArtModeMenu small align="right" />
        </div>
      </div>

      {/* ---------------- cards */}
      <div className="mx-auto max-w-[1400px] space-y-7" style={{ ['--card-w' as string]: `${view.size}px` }}>
        {groups.map((g) => (
          <section key={g.key}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-2">
              {g.icon && <SetIcon code={g.icon} rarity="rare" size={16} />}
              {g.label}
              <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{g.count}</span>
            </h3>
            <div className="grid gap-2.5 md:gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(var(--card-w), 42vw), 1fr))' }}>
              {g.cards.map((c) => (
                <div key={c.id} data-view-card={c.id} className="rounded-[4.75%/3.5%]">
                  <CardImage
                    detail
                    favArt={swapArt(c)}
                    card={{ name: c.name, id: c.id, image: c.image, backImage: c.backImage, typeLine: c.typeLine }}
                    badge={c.qty > 1 ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-black/75 px-1.5 text-xs font-bold text-gold-2 ring-1 ring-gold/40">{c.qty}×</span> : undefined}
                  />
                </div>
              ))}
            </div>
          </section>
        ))}
        {children}
      </div>

      <Sheet open={viewSheet} onClose={() => setViewSheet(false)} title="Ansicht">
        <div className="space-y-5">
          <div>
            <div className="mb-2 text-sm font-medium">Gruppieren nach</div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(GROUP_LABELS) as GroupMode[]).map((g) => (
                <Chip key={g} active={view.group === g} onClick={() => setView((v) => ({ ...v, group: g }))}>
                  {GROUP_LABELS[g]}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm font-medium">Sortieren nach</div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(SORT_LABELS) as SortMode[]).map((g) => (
                <Chip key={g} active={view.sort === g} onClick={() => setView((v) => ({ ...v, sort: g }))}>
                  {SORT_LABELS[g]}
                </Chip>
              ))}
              <Chip active={view.dir === -1} onClick={() => setView((v) => ({ ...v, dir: v.dir === 1 ? -1 : 1 }))}>
                {view.dir === 1 ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />} {view.dir === 1 ? 'Aufsteigend' : 'Absteigend'}
              </Chip>
            </div>
          </div>
          <label className="block">
            <div className="mb-2 text-sm font-medium">Kartengröße</div>
            <input type="range" min={90} max={260} step={10} value={view.size} onChange={(e) => setView((v) => ({ ...v, size: Number(e.target.value) }))} className="w-full accent-[var(--color-gold)]" aria-label="Kartengröße" />
          </label>
        </div>
      </Sheet>

      <BracketSheet deck={deck} state={bracket} open={bracketOpen} onClose={() => setBracketOpen(false)} onJump={jumpTo} readOnly />
      <Sheet open={statsOpen} onClose={() => setStatsOpen(false)} title="Statistik" wide>
        <DeckStats deck={deck} />
      </Sheet>
      <Sheet open={handOpen} onClose={() => setHandOpen(false)} title="Probehand" wide side="center">
        <SampleHand deck={deck} />
      </Sheet>
    </>
  )
}
