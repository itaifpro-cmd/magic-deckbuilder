/**
 * Deck editor – all cards as images, grouped and sorted like Dreamborn/Moxfield,
 * every printing variant as its own image with quantity badge.
 */
import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { AlertTriangle, ArrowDownWideNarrow, ArrowUpNarrowWide, BarChart3, ChevronDown, Copy, Crown, Download, Layers, MoreHorizontal, Pencil, Plus, Printer, Search, Shuffle, SlidersHorizontal, Swords, Trash2, Wand2, Images, X, Share2, Save, CloudOff, Zap } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button, IconButton } from '@/components/ui/Button'
import { Chip, EmptyState, Segmented, Spinner } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { ColorBar, ColorPips } from '@/components/cards/ColorPips'
import { SetIcon } from '@/components/cards/SetIcon'
import { DeckCardTile } from '@/components/deck/DeckCardTile'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { GROUP_LABELS, SORT_LABELS, groupCards, sortCards, type GroupMode, type SortMode } from '@/components/deck/grouping'
import { deckWarnings } from '@/components/deck/validation'
import { DeckTools } from '@/components/deck/DeckTools'
import { resumeWalk, useWalkProgress } from '@/components/deck/printPickerStore'
import { DeckExportSheet } from '@/components/deck/DeckExportSheet'
import { DeckStats } from '@/components/deck/DeckStats'
import { SampleHand } from '@/components/deck/SampleHand'
import { DeckDetails } from '@/components/deck/DeckDetails'
import { BracketChip, BracketSheet } from '@/components/deck/BracketPanel'
import { DeckSuggestions } from '@/components/deck/DeckSuggestions'
import { TokenBoard, TOKEN_SEARCH_SCOPE } from '@/components/deck/TokenBoard'
import { useDeckTokens } from '@/components/deck/useDeckTokens'
import { useDeckBracket } from '@/lib/bracket'
import { CardSearch, CARD_DRAG_MIME } from '@/components/search/CardSearch'
import { useDecks, deckColorIdentity, deckCount, deckPrice, boardList, deckVisibility, type Board, type Deck, type DeckCard } from '@/store/decks'
import { useSettings } from '@/store/settings'
import { loadSetMap } from '@/lib/prints'
import type { ScryfallCard } from '@/lib/scryfall'
import { cardStatusOf, useCardStatus } from '@/lib/cardStatus'
import { NEEDS_ACCOUNT, requireAccount, useAccountLoading, useHasAccount } from '@/lib/account/gate'
import { useAuth } from '@/store/auth'
import { VISIBILITY } from '@/components/deck/ShareBlock'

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

export function formatMoney(v: number, currency: 'eur' | 'usd') {
  return currency === 'usd' ? `$${v.toFixed(2)}` : `${v.toFixed(2).replace('.', ',')} €`
}

export default function DeckEditor() {
  const { id } = useParams()
  const deck = useDecks((s) => s.decks.find((d) => d.id === id))
  const loading = useAccountLoading()
  if (!deck && loading) {
    return (
      <Page>
        <div className="mt-16 flex items-center justify-center gap-2 text-muted">
          <Spinner className="h-5 w-5" /> Deck wird geladen …
        </div>
      </Page>
    )
  }
  if (!deck) {
    return (
      <Page>
        <EmptyState icon={<Layers size={26} />} title="Deck nicht gefunden" text="Vielleicht wurde es gelöscht." action={<Link to="/decks"><Button variant="primary">Zu meinen Decks</Button></Link>} className="mt-10" />
      </Page>
    )
  }
  return <Editor deck={deck} />
}

function Editor({ deck }: { deck: Deck }) {
  const navigate = useNavigate()
  const currency = useSettings((s) => s.currency)
  const [view, setView] = useState(readView)
  const [board, setBoard] = useState<Board>('main')
  const [search, setSearch] = useState(false)
  const [searchSheet, setSearchSheet] = useState(false)
  const [viewSheet, setViewSheet] = useState(false)
  const [cmdPicker, setCmdPicker] = useState<0 | 1 | null>(null)
  const [franchise, setFranchise] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [handOpen, setHandOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [warnOpen, setWarnOpen] = useState(false)
  const [gcOpen, setGcOpen] = useState(false)
  const [bracketOpen, setBracketOpen] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const { updateDeck, addCard, setCommander, duplicateDeck, deleteDeck, restoreDeck } = useDecks.getState()

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ group: view.group, sort: view.sort, dir: view.dir }))
      localStorage.setItem(SIZE_KEY, String(view.size))
    } catch {
      /* ignore */
    }
  }, [view])
  useEffect(() => {
    void loadSetMap().catch(() => undefined)
  }, [])
  // desktop: open the search side panel by default on wide screens
  useEffect(() => {
    if (window.matchMedia('(min-width: 1280px)').matches) setSearch(true)
  }, [])

  const ci = deckColorIdentity(deck)
  const ciSet = new Set(ci)
  const count = deckCount(deck)
  // re-evaluate Game Changer / banned marks when the live lists arrive
  const statusAt = useCardStatus((s) => s.updatedAt)
  const warnings = useMemo(() => deckWarnings(deck), [deck, statusAt])
  const bracket = useDeckBracket(deck)
  // tokens the cards make – kept in sync with the deck automatically
  const tokenInfo = useDeckTokens(deck, true)
  const gcCards = useMemo(() => {
    const out: { card: DeckCard; board: Board }[] = []
    for (const [b, l] of [['commander', deck.commanders], ['main', deck.cards]] as [Board, DeckCard[]][])
      for (const c of l) if (cardStatusOf(c.name, undefined, { gameChanger: c.gameChanger, legal: c.legal }) === 'gc' && !out.some((o) => o.card.name === c.name)) out.push({ card: c, board: b })
    return out
  }, [deck.commanders, deck.cards, statusAt])
  /** Scroll (animated) to a card in the deck and flash it. */
  const jumpTo = (c: DeckCard, b?: Board) => {
    const target = b ?? (deck.commanders.some((x) => x.id === c.id) ? 'commander' : (['main', 'side', 'maybe', 'tokens'] as Board[]).find((x) => boardList(deck, x).some((y) => y.id === c.id)) ?? 'main')
    if (target !== 'commander' && target !== board) setBoard(target)
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-deck-card="${target}:${c.id}"]`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.remove('mf-flash')
      void el.offsetWidth
      el.classList.add('mf-flash')
      setTimeout(() => el.classList.remove('mf-flash'), 2200)
    }, target !== board ? 120 : 0)
  }
  const list = boardList(deck, board)
  const groups = useMemo(() => groupCards(sortCards(list, view.sort, currency, view.dir), view.group), [list, view.sort, view.group, view.dir, currency])
  const tokenQty = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of deck.tokens ?? []) if (c.oracleId) m.set(c.oracleId, (m.get(c.oracleId) ?? 0) + c.qty)
    return m
  }, [deck.tokens])
  const inDeckQty = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of [...deck.commanders, ...deck.cards]) m.set(c.name, (m.get(c.name) ?? 0) + c.qty)
    return m
  }, [deck])

  const onAdd = (card: ScryfallCard) => {
    addCard(deck.id, card, { board: board === 'commander' ? 'main' : board })
    navigator.vibrate?.(8)
  }

  const onDrop = (e: DragEvent) => {
    setDropActive(false)
    const raw = e.dataTransfer.getData(CARD_DRAG_MIME)
    if (!raw) return
    e.preventDefault()
    try {
      const card = JSON.parse(raw) as ScryfallCard
      onAdd(card)
      toast.success(`${card.name} hinzugefügt`)
    } catch {
      /* ignore */
    }
  }

  const remove = async () => {
    if (!(await confirmDialog({ title: `„${deck.name}“ löschen?`, text: `Das Deck mit ${count} Karten wird gelöscht. Direkt danach kannst du es noch über „Rückgängig“ zurückholen.`, image: deck.coverArt ?? deck.commanders[0]?.art }))) return
    const snapshot = structuredClone(deck)
    deleteDeck(deck.id)
    navigate('/decks')
    toast.info(`„${deck.name}“ gelöscht`, { label: 'Rückgängig', onClick: () => restoreDeck(snapshot) })
  }

  const boards: { value: Board; label: string }[] = [
    { value: 'main', label: `Deck · ${count}` },
    ...(deck.side?.length ? [{ value: 'side' as Board, label: `Sideboard · ${deck.side.reduce((s, c) => s + c.qty, 0)}` }] : []),
    { value: 'maybe', label: `Vielleicht · ${deck.maybe.reduce((s, c) => s + c.qty, 0)}` },
    { value: 'tokens', label: `Token · ${(deck.tokens ?? []).reduce((s, c) => s + c.qty, 0)}` },
  ]

  const searchPanel = board === 'tokens' ? (
    <CardSearch
      key="tokens"
      compact
      dragSource
      scope={TOKEN_SEARCH_SCOPE}
      initialFilters={{ order: 'name' }}
      onAdd={onAdd}
      isInDeck={(c) => (c.oracle_id ? tokenQty.get(c.oracle_id) ?? 0 : 0)}
    />
  ) : (
    <CardSearch
      key="cards"
      compact
      dragSource
      colorIdentity={ci.length ? ci : undefined}
      initialFilters={deck.franchise ? { franchise: deck.franchise } : undefined}
      onAdd={onAdd}
      isInDeck={(c) => inDeckQty.get(c.name) ?? 0}
    />
  )

  return (
    <Page>
      {/* ---------------- header */}
      <header className={clsx('relative -mx-4 -mt-4 mb-5 px-4 pb-5 pt-6 md:-mx-6 md:-mt-8 md:px-6 md:pt-10', menuOpen && 'z-[45]')}>
        {(deck.coverArt ?? deck.commanders[0]?.art) && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <img src={deck.coverArt ?? deck.commanders[0]?.art} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover object-[center_30%] opacity-50 blur-xl" />
            <div className="absolute inset-0 bg-gradient-to-b from-bg/10 via-bg/55 to-bg" />
          </div>
        )}
        <div className="relative mx-auto flex max-w-[1400px] flex-col gap-5 md:flex-row md:items-end">
          {/* commanders */}
          <div className="flex shrink-0 gap-3">
            {deck.commanders.map((c, i) => (
              <div key={c.id} className="w-[112px] md:w-[150px]">
                <DeckCardTile card={c} deckId={deck.id} board="commander" />
              </div>
            ))}
            {deck.commanders.length < 2 && (
              <button
                onClick={() => setCmdPicker(deck.commanders.length as 0 | 1)}
                className="card-frame flex w-[112px] flex-col items-center justify-center gap-2 rounded-[4.75%/3.5%] border border-dashed border-line-strong text-xs text-muted transition hover:border-gold/60 hover:text-gold-2 md:w-[150px]"
              >
                <Crown size={22} />
                {deck.commanders.length ? 'Partner / Hintergrund' : 'Commander wählen'}
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2 text-sm text-muted">
              <ColorPips colors={ci} size={16} />
              <span>{deck.source === 'import' ? 'Importiert' : deck.source === 'edhrec' ? 'EDHREC' : 'Eigenes Deck'}</span>
            </div>
            <label className="group flex items-center gap-2">
              <input
                value={deck.name}
                onChange={(e) => updateDeck(deck.id, { name: e.target.value })}
                className="w-full min-w-0 bg-transparent text-[26px] font-semibold leading-tight tracking-tight outline-none md:text-4xl"
                aria-label="Deckname"
              />
              <Pencil size={16} className="shrink-0 text-muted opacity-0 transition group-hover:opacity-100" />
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className={clsx('rounded-full px-3 py-1 font-semibold ring-1', count === 100 ? 'bg-success/10 text-success ring-success/30' : 'bg-white/5 text-ink-2 ring-line')}>{count}/100</span>
              <span className="rounded-full bg-white/5 px-3 py-1 text-ink-2 ring-1 ring-line">{formatMoney(deckPrice(deck, currency), currency)}</span>
              <SaveState />
              <VisibilityChip deck={deck} onOpen={() => setExportOpen(true)} />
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
              {warnings.length > 0 && (
                <button onClick={() => setWarnOpen((v) => !v)} className="flex items-center gap-1.5 rounded-full bg-gold/10 px-3 py-1 text-gold-2 ring-1 ring-gold/30 hover:bg-gold/15">
                  <AlertTriangle size={14} /> {warnings.length} Hinweis{warnings.length > 1 ? 'e' : ''}
                  <ChevronDown size={14} className={clsx('transition', warnOpen && 'rotate-180')} />
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SaveButton />
            <Button variant="primary" icon={<Printer size={16} />} onClick={() => navigate(`/decks/${deck.id}/print`)}>
              Druckdatei
            </Button>
            <Button icon={<Share2 size={16} />} onClick={() => setExportOpen(true)} className="hidden sm:inline-flex">
              Teilen
            </Button>
            <Button icon={<Wand2 size={16} />} onClick={() => setFranchise(true)} title="Favoriten, Franchise, Rahmen & mehr für das ganze Deck">
              Werkzeuge
            </Button>
            <ResumeWalkButton deck={deck} />
            <Button icon={<BarChart3 size={16} />} onClick={() => setStatsOpen(true)} className="hidden sm:inline-flex">
              Statistik
            </Button>
            <div className="relative">
              <IconButton label="Mehr" onClick={() => setMenuOpen((v) => !v)} className="bg-surface-3 ring-1 ring-line">
                <MoreHorizontal size={18} />
              </IconButton>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-white/10 bg-surface-2 p-1.5 shadow-2xl">
                    {[
                      { icon: <Share2 size={16} />, label: 'Teilen / Exportieren', run: () => setExportOpen(true) },
                      { icon: <BarChart3 size={16} />, label: 'Statistik', run: () => setStatsOpen(true) },
                      { icon: <Shuffle size={16} />, label: 'Probehand', run: () => setHandOpen(true) },
                      { icon: <Swords size={16} />, label: 'Testspiel', run: () => navigate(`/play?deck=${deck.id}`) },
                      {
                        icon: <Copy size={16} />,
                        label: 'Duplizieren',
                        run: () => {
                          const c = duplicateDeck(deck.id)
                          if (c) {
                            toast.success('Kopie erstellt')
                            navigate(`/decks/${c.id}`)
                          }
                        },
                      },
                      { icon: <Trash2 size={16} />, label: 'Löschen', run: remove, danger: true },
                    ].map((it) => (
                      <button
                        key={it.label}
                        onClick={() => {
                          setMenuOpen(false)
                          it.run()
                        }}
                        className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/8', it.danger && 'text-[#ff8a87]')}
                      >
                        {it.icon}
                        {it.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        {gcOpen && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="relative mx-auto mt-4 max-w-[1400px] rounded-xl bg-white/[.03] p-3 text-sm ring-1 ring-line">
            <div className="font-medium">
              {gcCards.length ? `${gcCards.length} Game Changer im Deck` : 'Keine Game Changer im Deck'}
              <span className="ml-2 text-xs font-normal text-muted">
                {gcCards.length === 0 ? 'passt zu Bracket 1–2' : gcCards.length <= 3 ? 'bis 3 erlaubt in Bracket 3 (ohne Fast Mana)' : gcCards.length <= 6 ? 'bis 6 erlaubt in Bracket 4' : 'mehr als 6 → Bracket 5'} ·{' '}
                <button type="button" onClick={() => setBracketOpen(true)} className="underline decoration-dotted hover:text-ink">Bracket-Details</button> ·{' '}
                <Link to="/gamechangers" className="underline decoration-dotted hover:text-ink">offizielle Liste</Link>
              </span>
            </div>
            {gcCards.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {gcCards.map(({ card: c, board: b }) => (
                  <button key={`${b}:${c.id}`} type="button" onClick={() => jumpTo(c, b)} className="flex items-center gap-2 rounded-xl bg-surface-2 p-1.5 pr-3 text-left text-xs ring-1 ring-line transition hover:ring-[var(--mark-gc)]">
                    <img src={c.image} alt="" className="card-frame w-8 rounded-[4.75%/3.5%]" />
                    <span className="max-w-[160px] truncate font-medium">{c.name}</span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
        {warnOpen && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="relative mx-auto mt-4 grid max-w-[1400px] gap-2 md:grid-cols-2">
            {warnings.map((w) => (
              <div key={w.id} className={clsx('rounded-xl p-3 text-sm ring-1', w.level === 'warn' ? 'bg-gold/5 ring-gold/25' : 'bg-white/[.03] ring-line')}>
                <div className="font-medium">{w.title}</div>
                {w.detail && <div className="mt-0.5 text-xs text-muted">{w.detail}</div>}
                {w.cards && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {w.cards.slice(0, 24).map((c) => (
                      <button key={c.id} type="button" onClick={() => jumpTo(c)} title={`${c.name} – im Deck zeigen`} className="rounded-[4.75%/3.5%] transition hover:-translate-y-0.5 hover:ring-2 hover:ring-gold">
                        <img src={c.image} alt={c.name} className="card-frame w-10 rounded-[4.75%/3.5%]" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </motion.div>
        )}
        <ColorBar colors={ci} className="absolute inset-x-0 bottom-0 opacity-60" />
      </header>

      {/* ---------------- toolbar */}
      <div className="sticky top-14 z-30 -mx-4 mb-4 border-b border-line bg-bg/85 px-4 py-2.5 backdrop-blur md:top-16 md:-mx-6 md:px-6">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2">
          <Segmented value={board} onChange={setBoard} options={boards} size="sm" layoutId="deck-board" />
          <button
            type="button"
            onClick={() => setViewSheet(true)}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-sm text-ink-2 ring-1 ring-line md:hidden"
          >
            <SlidersHorizontal size={15} /> Ansicht
          </button>
          <div className="ml-auto hidden flex-wrap items-center gap-2 md:flex">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span className="hidden sm:inline">Gruppieren</span>
              <select value={view.group} onChange={(e) => setView((v) => ({ ...v, group: e.target.value as GroupMode }))} className="h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none">
                {(Object.keys(GROUP_LABELS) as GroupMode[]).map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span className="hidden sm:inline">Sortieren</span>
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
            <label className="hidden items-center gap-2 text-xs text-muted md:flex" title="Kartengröße">
              <Layers size={14} />
              <input type="range" min={90} max={260} step={10} value={view.size} onChange={(e) => setView((v) => ({ ...v, size: Number(e.target.value) }))} className="w-24 accent-[var(--color-gold)]" aria-label="Kartengröße" />
            </label>
            <span className="hidden lg:block">
              <Button size="sm" variant={search ? 'outline' : 'primary'} icon={search ? <X size={15} /> : <Plus size={15} />} onClick={() => setSearch((v) => !v)}>
                {search ? 'Suche schließen' : 'Karten hinzufügen'}
              </Button>
            </span>
          </div>
          <ArtModeMenu small align="right" />
        </div>
      </div>

      {/* ---------------- content */}
      <div className="flex gap-6">
        <div
          className={clsx('min-w-0 flex-1 rounded-2xl transition', dropActive && 'bg-gold/5 ring-2 ring-dashed ring-gold/50')}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(CARD_DRAG_MIME)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setDropActive(true)
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropActive(false)
          }}
          onDrop={onDrop}
        >
          {board === 'tokens' ? (
            <TokenBoard deck={deck} info={tokenInfo} size={view.size} onSearch={() => (window.matchMedia('(min-width: 1024px)').matches ? setSearch(true) : setSearchSheet(true))} />
          ) : list.length === 0 ? (
            <EmptyState
              icon={<Plus size={26} />}
              title={board === 'main' ? 'Noch keine Karten im Deck' : 'Hier ist noch nichts'}
              text={board === 'main' ? 'Suche Karten und ziehe sie hierher – oder importiere eine Liste von Moxfield & Co.' : 'Lege Karten per Rechtsklick → „Zu Deck hinzufügen“ oder über die Suche ab.'}
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" icon={<Search size={16} />} onClick={() => (window.matchMedia('(min-width: 1024px)').matches ? setSearch(true) : setSearchSheet(true))}>
                    Karten suchen
                  </Button>
                  <Link to="/decks?tab=import">
                    <Button icon={<Download size={16} />}>Liste importieren</Button>
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="space-y-7" style={{ ['--card-w' as string]: `${view.size}px` }}>
              {groups.map((g) => (
                <section key={g.key}>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-2">
                    {g.icon && <SetIcon code={g.icon} rarity="rare" size={16} />}
                    {g.label}
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{g.count}</span>
                  </h3>
                  <div className="grid gap-2.5 md:gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(var(--card-w), 42vw), 1fr))' }}>
                    {g.cards.map((c, i) => (
                      <DeckCardTile key={`${c.name}#${variantIndex(g.cards, i)}`} card={c} deckId={deck.id} board={board} warn={board === 'main' && ci.length > 0 && c.colorIdentity.some((x) => !ciSet.has(x))} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
          <DeckSuggestions deck={deck} bracket={bracket} onJump={jumpTo} />
          <DeckDetails deck={deck} />
        </div>

        {search && (
          <aside className="sticky top-32 hidden h-[calc(100dvh-9rem)] w-[min(460px,38vw)] shrink-0 flex-col overflow-hidden rounded-2xl bg-surface/60 ring-1 ring-line lg:flex">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <span className="text-sm font-semibold">{board === 'tokens' ? 'Token hinzufügen' : 'Karten hinzufügen'}</span>
              <span className="text-xs text-muted">Klick auf + oder ins Deck ziehen</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">{searchPanel}</div>
          </aside>
        )}
      </div>

      {/* mobile: floating add button */}
      <button
        onClick={() => setSearchSheet(true)}
        className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-gradient-to-b from-gold-2 to-gold px-5 font-semibold text-on-gold shadow-[0_10px_30px_-6px_rgb(var(--acc-rgb)/.6)] lg:hidden"
      >
        <Plus size={20} /> Karten
      </button>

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

      <Sheet open={searchSheet} onClose={() => setSearchSheet(false)} title={board === 'tokens' ? 'Token hinzufügen' : 'Karten hinzufügen'} wide>
        {searchPanel}
      </Sheet>

      <Sheet open={cmdPicker !== null} onClose={() => setCmdPicker(null)} title={cmdPicker === 1 ? 'Partner / Hintergrund wählen' : 'Commander wählen'} wide>
        <CardSearch
          compact
          initialFilters={{ isCommander: true }}
          onAdd={(c) => {
            setCommander(deck.id, c, cmdPicker ?? 0)
            setCmdPicker(null)
            toast.success(`${c.name} ist Commander`)
          }}
          onCardClick={(c) => {
            setCommander(deck.id, c, cmdPicker ?? 0)
            setCmdPicker(null)
            toast.success(`${c.name} ist Commander`)
          }}
        />
      </Sheet>

      <BracketSheet deck={deck} state={bracket} open={bracketOpen} onClose={() => setBracketOpen(false)} onJump={jumpTo} />
      <DeckTools open={franchise} onClose={() => setFranchise(false)} deck={deck} />
      <DeckExportSheet open={exportOpen} onClose={() => setExportOpen(false)} deck={deck} />
      <Sheet open={statsOpen} onClose={() => setStatsOpen(false)} title="Statistik" wide>
        <DeckStats deck={deck} />
      </Sheet>
      <Sheet open={handOpen} onClose={() => setHandOpen(false)} title="Probehand" wide side="center">
        <SampleHand deck={deck} />
      </Sheet>
    </Page>
  )
}

/** Stable key for printing variants of the same name within a group. */
/**
 * Decks live in the account and every change is saved right away – nothing to show then. Signed
 * out a deck can be tried out but is not saved: say so, "Speichern" opens the sign-in.
 */
/** Private / with link / public – opens the share sheet (only for signed-in users). */
function VisibilityChip({ deck, onOpen }: { deck: Deck; onOpen: () => void }) {
  const signedIn = useHasAccount()
  const configured = useAuth((s) => s.configured)
  if (!signedIn || !configured) return null
  const v = VISIBILITY[deckVisibility(deck)]
  const Icon = v.icon
  return (
    <button type="button" onClick={onOpen} title={`${v.hint} Klicken zum Ändern.`} className={clsx('flex items-center gap-1.5 rounded-full px-3 py-1 ring-1 transition', deck.shareId ? 'bg-gold/10 text-gold-2 ring-gold/30 hover:bg-gold/15' : 'bg-white/5 text-ink-2 ring-line hover:bg-white/8')}>
      <Icon size={13} /> {v.label}
    </button>
  )
}

function SaveState() {
  const signedIn = useHasAccount()
  if (signedIn) return null
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/10 px-3 py-1 text-xs text-gold-2 ring-1 ring-gold/30" title="Ohne Konto wird das Deck nicht gespeichert und ist nach dem Schließen weg">
      <CloudOff size={13} className="shrink-0" /> Nicht gespeichert
    </span>
  )
}

function SaveButton() {
  const signedIn = useHasAccount()
  if (signedIn) return null
  return (
    <Button variant="primary" icon={<Save size={16} />} onClick={() => requireAccount(NEEDS_ACCOUNT.deck)}>
      Speichern
    </Button>
  )
}

function variantIndex(list: DeckCard[], i: number) {
  const name = list[i].name
  let n = 0
  for (let k = 0; k < i; k++) if (list[k].name === name) n++
  return n
}

/** Shown while a walkthrough ("Alle Karten durchklicken") of this deck is paused. */
function ResumeWalkButton({ deck }: { deck: Deck }) {
  const saved = useWalkProgress((s) => s.byDeck[deck.id])
  if (!saved) return null
  return (
    <Button icon={<Images size={16} />} onClick={() => resumeWalk(deck)} title="Alle Karten durchklicken – an der pausierten Stelle weitermachen" aria-label="Durchklicken fortsetzen">
      <span className="tabular-nums">{saved.index + 1}/{saved.total}</span>
    </Button>
  )
}
