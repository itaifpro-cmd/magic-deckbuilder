/**
 * Deck-Werkzeuge: bulk changes to the printings of a whole deck, always with a before/after
 * preview (per card: switch version, (de)select) and one-click undo.
 *   Favoriten · Franchise · Besondere Rahmen · Neueste · Original · Günstigste
 * Plus: "Alle Karten durchklicken" (print picker card by card, pausable) and
 * "Deck-Artworks als Favoriten" (save every printing of the deck as favourite).
 */
import { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Clock, Coins, History, Images, Library, Play, RotateCcw, Search, Sparkles, Star, StarOff, type LucideIcon } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { SearchInput, Spinner, Toggle } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { SetIcon } from '@/components/cards/SetIcon'
import { FRANCHISES, getFranchise, isSecretLairOnly, type Franchise } from '@/lib/franchises'
import { commanderFranchise } from '@/lib/franchiseDeck'
import { useAsync } from '@/hooks/useAsync'
import { printsByQuery, printsInFranchise } from '@/lib/prints'
import { cardImage, getCardsByIdentifiers, priceEur, type ScryfallCard } from '@/lib/scryfall'
import { isTokenLike, useDecks, type Board, type Deck, type DeckCard } from '@/store/decks'
import { usePrints, useFavPrintIds } from '@/store/prints'
import { useCardHover } from '@/components/cards/CardPreview'
import { ensureArtCounts, resumeWalk, usePrintPicker, useWalkProgress, walkItems } from './printPickerStore'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

interface Row {
  key: string
  board: Board
  from: DeckCard
  options: ScryfallCard[]
  pick: number
  checked: boolean
  already: boolean
}

const isLand = (c: DeckCard) => /\bLand\b/.test(c.typeLine)
const isBasic = (c: DeckCard) => /\bBasic\b/.test(c.typeLine)

type ToolId = 'favorites' | 'franchise' | 'special' | 'newest' | 'original' | 'cheapest' | 'saveFavs'
interface Tool {
  id: ToolId
  label: string
  desc: string
  icon: LucideIcon
  /** keep the current print when it already qualifies */
  keep: boolean
  /** basic lands have hundreds of prints – leave them out of the search */
  skipBasics?: boolean
  query?: string
  sort?: (a: ScryfallCard, b: ScryfallCard) => number
  done: string
}

const paper = (c: ScryfallCard) => !c.digital && (c.lang ?? 'en') === 'en' && !c.oversized
const byDate = (a: ScryfallCard, b: ScryfallCard) => (a.released_at ?? '').localeCompare(b.released_at ?? '')
const TOOLS: Tool[] = [
  { id: 'favorites', label: 'Favoriten anwenden', desc: 'Jede Karte, für die du eine Lieblingsversion hast, auf diese umstellen.', icon: Star, keep: true, done: 'auf Favoriten umgestellt' },
  { id: 'franchise', label: 'Franchise umstellen', desc: 'Alles in der Version eines Universums – z. B. Final Fantasy, Avatar, Warhammer.', icon: Library, keep: true, done: 'umgestellt' },
  { id: 'special', label: 'Besondere Rahmen', desc: 'Randlos, Showcase, Extended oder Full Art, wo es sie gibt.', icon: Sparkles, keep: true, skipBasics: true, query: '(is:borderless or is:showcase or is:extendedart or is:fullart) game:paper', done: 'auf besondere Rahmen umgestellt' },
  { id: 'newest', label: 'Neueste Drucke', desc: 'Moderner Rahmen, aktuelle Artworks – der jeweils neueste Papier-Druck.', icon: Clock, keep: false, skipBasics: true, query: 'game:paper -is:promo', sort: (a, b) => byDate(b, a), done: 'auf neueste Drucke umgestellt' },
  { id: 'original', label: 'Original-Drucke', desc: 'Retro: die allererste Version jeder Karte.', icon: History, keep: false, skipBasics: true, query: 'game:paper', sort: byDate, done: 'auf Original-Drucke umgestellt' },
  { id: 'saveFavs', label: 'Deck-Artworks als Favoriten', desc: 'Alle Versionen, die gerade im Deck sind, als Lieblingsversion merken.', icon: Star, keep: true, done: 'als Favoriten gespeichert' },
  { id: 'cheapest', label: 'Günstigste Drucke', desc: 'Für echte Karten: die jeweils billigste Version laut Cardmarket-Preis.', icon: Coins, keep: false, skipBasics: true, query: 'game:paper', sort: (a, b) => (priceEur(a) ?? 1e9) - (priceEur(b) ?? 1e9), done: 'auf günstigste Drucke umgestellt' },
]

/** Favourite prints of a deck entry – for a token only those of the very same token (names repeat). */
function favsOf(c: DeckCard) {
  const all = usePrints.getState().favoritesFor(c.name)
  return isTokenLike(c) ? all.filter((f) => f.oracleId === c.oracleId) : all
}

function preferredIndex(list: ScryfallCard[], isFav: (id: string) => boolean): number {
  const fav = list.findIndex((c) => isFav(c.id))
  if (fav >= 0) return fav
  const paper = list.findIndex((c) => !c.digital && (c.lang ?? 'en') === 'en' && !c.oversized)
  return paper >= 0 ? paper : 0
}

export function DeckTools({ open, onClose, deck }: { open: boolean; onClose: () => void; deck: Deck }) {
  const [tool, setTool] = useState<Tool | null>(null)
  const [franchise, setFranchise] = useState<Franchise | null>(null)
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [skipLands, setSkipLands] = useState(true)

  useEffect(() => {
    if (!open) {
      setTool(null)
      setFranchise(null)
      setRows(null)
      setProgress(null)
      setError(null)
    }
  }, [open])

  const run = async (t: Tool, f?: Franchise) => {
    setTool(t)
    if (f) setFranchise(f)
    setRows(null)
    setError(null)
    setProgress([0, 1])
    try {
      const prints = usePrints.getState()
      const entries: { board: Board; card: DeckCard }[] = [
        ...deck.commanders.map((card) => ({ board: 'commander' as Board, card })),
        ...deck.cards.map((card) => ({ board: 'main' as Board, card })),
        // tokens get the same treatment (favourites, franchise, frames …)
        ...(deck.tokens ?? []).map((card) => ({ board: 'tokens' as Board, card })),
      ].filter((e) => !(t.skipBasics && isBasic(e.card)) && (t.id !== 'favorites' || favsOf(e.card).length > 0))
      // older entries may lack the oracle id → resolve via print id
      const missing = entries.filter((e) => !e.card.oracleId)
      const oracleOf = new Map<string, string>()
      if (missing.length) {
        const res = await getCardsByIdentifiers(missing.map((e) => ({ id: e.card.id })))
        res.cards.forEach((c, i) => c?.oracle_id && oracleOf.set(missing[i].card.id, c.oracle_id))
      }
      const oid = (c: DeckCard) => c.oracleId ?? oracleOf.get(c.id) ?? ''
      const onP = (d: number, n: number) => setProgress([d, n])
      let map: Map<string, ScryfallCard[]>
      if (t.id === 'favorites') {
        // favourites in their stored order (first = preferred)
        const favIds = [...new Set(entries.flatMap((e) => favsOf(e.card).map((f) => f.id)))]
        const res = await getCardsByIdentifiers(favIds.map((id) => ({ id })), onP)
        const byId = new Map(res.cards.filter((c): c is ScryfallCard => !!c).map((c) => [c.id, c]))
        map = new Map()
        for (const e of entries) map.set(oid(e.card) || e.card.name, favsOf(e.card).map((f) => byId.get(f.id)).filter((c): c is ScryfallCard => !!c))
      } else if (t.id === 'franchise' && f) {
        map = await printsInFranchise(entries.map((e) => oid(e.card)), f, onP)
      } else {
        map = await printsByQuery(entries.map((e) => oid(e.card)), t.query ?? '', onP)
      }
      const out: Row[] = []
      for (const e of entries) {
        let opts = (map.get(oid(e.card) || e.card.name) ?? []).filter((c) => !c.digital)
        if (t.sort) opts = [...opts.filter(paper), ...opts.filter((c) => !paper(c))].sort(t.sort).slice(0, 24)
        if (!opts.length) continue
        const cur = opts.findIndex((c) => c.id === e.card.id)
        const pick = t.keep && cur >= 0 ? cur : t.id === 'favorites' || t.sort ? 0 : preferredIndex(opts, prints.isFav)
        const already = opts[pick].id === e.card.id
        out.push({ key: `${e.board}:${e.card.id}`, board: e.board, from: e.card, options: opts, pick, checked: !already, already })
      }
      setRows(out)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress(null)
    }
  }

  const visible = useMemo(() => (rows ?? []).filter((r) => !(skipLands && isLand(r.from))), [rows, skipLands])
  const changes = visible.filter((r) => r.checked && !r.already && r.options[r.pick]?.id !== r.from.id)
  const totalEntries = deck.commanders.length + deck.cards.length

  const apply = () => {
    if (!changes.length) return
    const snapshot = structuredClone({ commanders: deck.commanders, cards: deck.cards, tokens: deck.tokens, coverArt: deck.coverArt })
    useDecks.getState().applyPrintSwaps(
      deck.id,
      changes.map((r) => ({ fromId: r.from.id, board: r.board, card: r.options[r.pick] })),
    )
    // every card the tool checked counts as looked at, changed or not
    useDecks.getState().markPrintSeen(deck.id, visible.map((r) => r.from.name))
    toast.success(tool?.id === 'franchise' ? `${changes.length} Karten auf ${franchise?.name} umgestellt` : `${changes.length} Karten ${tool?.done ?? 'umgestellt'}`, {
      label: 'Rückgängig',
      onClick: () => useDecks.getState().updateDeck(deck.id, snapshot),
    })
    onClose()
  }

  const cmdName = deck.commanders[0]?.name
  const ownFr = useAsync(() => (deck.franchise ? Promise.resolve(getFranchise(deck.franchise)) : commanderFranchise(cmdName!)), [deck.franchise, cmdName], open && tool?.id === 'franchise' && !!(deck.franchise || cmdName))
  const filtered = FRANCHISES.filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()) || f.sets.some((s) => s === q.toLowerCase()))
  const groups: [string, Franchise[]][] = [
    ['Universes Beyond', filtered.filter((f) => f.kind === 'universes-beyond' && !isSecretLairOnly(f))],
    ['Secret-Lair-Crossover', filtered.filter(isSecretLairOnly)],
    ['Magic-Ebenen', filtered.filter((f) => f.kind === 'plane')],
  ]

  const back = () => {
    if (franchise) setFranchise(null)
    else setTool(null)
    setRows(null)
    setError(null)
  }
  const ready = !!tool && tool.id !== 'saveFavs' && (tool.id !== 'franchise' || !!franchise)
  const where = franchise ? `in ${franchise.name}` : tool?.id === 'favorites' ? 'als Favorit' : 'passend'

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs?.map((r) => (r.key === key ? { ...r, ...patch } : r)) ?? null)

  return (
    <Sheet
      open={open}
      onClose={onClose}
      full
      title={
        tool ? (
          <span className="flex items-center gap-2">
            <button type="button" onClick={back} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Zurück">
              <ChevronLeft size={18} />
            </button>
            {franchise ? <SetIcon code={franchise.icon} rarity="mythic" size={20} /> : <tool.icon size={18} className="text-gold" />}
            {franchise?.name ?? tool.label}
          </span>
        ) : (
          'Deck-Werkzeuge'
        )
      }
      footer={
        rows && rows.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted">{changes.length} von {visible.length} werden umgestellt</span>
            <Button className="ml-auto" variant="primary" icon={<Check size={16} />} disabled={!changes.length} onClick={apply}>
              Übernehmen
            </Button>
          </div>
        ) : undefined
      }
    >
      {!tool && (
        <div className="space-y-3">
          <p className="text-sm text-ink-2">Ändere die Versionen aller Karten auf einmal. Du siehst vorher jede Änderung, kannst pro Karte eine andere Version wählen oder sie abwählen – und alles mit einem Klick rückgängig machen.</p>
          <WalkCard deck={deck} onStart={onClose} />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => (t.id === 'franchise' || t.id === 'saveFavs' ? setTool(t) : run(t))}
                className="group flex items-start gap-3 rounded-xl bg-surface-2 p-3 text-left ring-1 ring-line transition hover:bg-surface-3 hover:ring-gold/40"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gold/10 text-gold ring-1 ring-gold/25">
                  <t.icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{t.label}</span>
                  <span className="mt-0.5 block text-xs text-muted">{t.desc}</span>
                </span>
                <ArrowRight size={16} className="mt-2 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-gold" />
              </button>
            ))}
          </div>
        </div>
      )}

      {tool?.id === 'franchise' && !franchise && (
        <div className="space-y-4">
          <p className="text-sm text-ink-2">
            Wähle ein Franchise – Command Zone sucht für jede Karte deines Decks eine Version aus diesen Sets (Favoriten zuerst, sonst die neueste) und zeigt dir vorher/nachher, bevor etwas geändert wird.
          </p>
          {ownFr.data && !q && (
            <button
              type="button"
              onClick={() => run(tool, ownFr.data!)}
              className="group flex w-full items-center gap-3 rounded-xl bg-gold/10 px-3 py-3 text-left ring-1 ring-gold/40 transition hover:bg-gold/15"
            >
              <SetIcon code={ownFr.data.icon} rarity="mythic" size={28} />
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-medium uppercase tracking-wider text-gold-2">{deck.franchise ? 'Franchise dieses Decks' : 'Franchise deines Commanders'}</span>
                <span className="block truncate text-sm font-semibold">{ownFr.data.name}</span>
              </span>
              <ArrowRight size={16} className="text-gold transition group-hover:translate-x-0.5" />
            </button>
          )}
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Franchise oder Set-Code …" />
          {groups.map(([label, list]) =>
            list.length ? (
              <section key={label}>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{label}</h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {list.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => run(tool, f)}
                      className="group flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-left ring-1 ring-line transition hover:bg-surface-3 hover:ring-gold/40"
                    >
                      <SetIcon code={f.icon} rarity="mythic" size={26} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{f.name}</span>
                        <span className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
                          {f.sets.slice(0, 6).map((s) => (
                            <SetIcon key={s} code={s} size={12} title={s.toUpperCase()} />
                          ))}
                          {f.sets.length > 6 && <span>+{f.sets.length - 6}</span>}
                          {f.sld?.length ? <span>{f.sets.length ? '+ Secret Lair' : 'Secret Lair'}</span> : null}
                        </span>
                      </span>
                      <ArrowRight size={16} className="text-muted transition group-hover:translate-x-0.5 group-hover:text-gold" />
                    </button>
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      )}

      {tool?.id === 'saveFavs' && <SaveFavorites deck={deck} onDone={onClose} />}

      {ready && progress && (
        <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted">
          <Spinner />
          Suche Versionen{franchise ? ` in ${franchise.name}` : ''} … {progress[1] > 1 && `${Math.round((progress[0] / progress[1]) * 100)} %`}
        </div>
      )}
      {ready && error && <div className="rounded-xl bg-danger/10 p-4 text-sm text-danger ring-1 ring-danger/30">Fehler bei der Suche: {error}</div>}

      {ready && rows && !progress && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            <div className="text-sm">
              <Sparkles size={14} className="mr-1 inline text-gold" />
              {rows.length} von {totalEntries} Karten gibt es {where}
            </div>
            <Toggle checked={skipLands} onChange={setSkipLands} label="Länder ausnehmen" />
            <div className="ml-auto flex gap-2 text-xs">
              <button type="button" className="text-muted hover:text-ink" onClick={() => setRows((rs) => rs?.map((r) => ({ ...r, checked: !r.already })) ?? null)}>
                Alle
              </button>
              <button type="button" className="text-muted hover:text-ink" onClick={() => setRows((rs) => rs?.map((r) => ({ ...r, checked: false })) ?? null)}>
                Keine
              </button>
            </div>
          </div>
          {!visible.length && (
            <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted">
              <Search size={22} />
              Keine passenden Versionen gefunden{skipLands && rows.length ? ' (Länder sind ausgenommen)' : ''}.
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visible.map((r, i) => (
              <SwapTile
                key={r.key}
                r={r}
                i={i}
                franchise={!!franchise}
                onToggle={() => update(r.key, { checked: !r.checked })}
                onStep={(d) => update(r.key, { pick: (r.pick + d + r.options.length) % r.options.length, checked: true })}
              />
            ))}
          </div>
        </div>
      )}
    </Sheet>
  )
}

/** One card of a bulk tool: current version → new version, both big enough to judge the artwork. */
function SwapTile({ r, i, franchise, onToggle, onStep }: { r: Row; i: number; franchise: boolean; onToggle: () => void; onStep: (d: 1 | -1) => void }) {
  const to = r.options[r.pick]
  const on = r.checked && !r.already
  const hoverFrom = useCardHover({ name: r.from.name, image: r.from.image })
  const hoverTo = useCardHover({ name: to.name, image: cardImage(to, 'normal') })
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(i, 20) * 0.015 }}
      className={clsx('flex flex-col gap-2.5 rounded-2xl p-3 ring-1 transition', on ? 'bg-gold/5 ring-gold/35' : 'bg-surface-2 ring-line')}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={r.already}
          onClick={onToggle}
          className={clsx('grid h-5 w-5 shrink-0 place-items-center rounded-md ring-1', on ? 'bg-gold text-bg ring-gold' : 'ring-line-strong', r.already && 'opacity-40')}
          aria-label={r.checked ? 'Abwählen' : 'Auswählen'}
        >
          {on && <Check size={14} strokeWidth={3} />}
        </button>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.from.name}</span>
        <span className="shrink-0 text-[11px] text-muted">
          {r.already ? (franchise ? 'Bereits im Franchise' : 'Passt schon') : r.options.length > 1 ? `${r.pick + 1} / ${r.options.length}` : '1 Version'}
          {r.board === 'commander' && ' · Commander'}
        </span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <button type="button" onClick={onToggle} disabled={r.already} {...hoverFrom} className="block">
          <img src={r.from.image} alt={`${r.from.name} – jetzt`} className={clsx('card-frame w-full rounded-[4.75%/3.5%] transition', on && 'opacity-50 saturate-50')} loading="lazy" />
        </button>
        <ArrowRight size={18} className={on ? 'text-gold' : 'text-muted'} />
        <div className="relative" {...hoverTo}>
          <img src={cardImage(to, 'normal')} alt={`${to.name} – neu`} className={clsx('card-frame w-full rounded-[4.75%/3.5%] ring-2 transition', on ? 'ring-gold shadow-[var(--shadow-glow)]' : 'ring-transparent')} loading="lazy" />
          {r.options.length > 1 && (
            <div className="absolute inset-x-0 bottom-1.5 flex justify-between px-1">
              <button type="button" className="grid h-8 w-8 place-items-center rounded-full bg-black/75 text-white ring-1 ring-white/15 hover:bg-black/90" aria-label="Vorherige Version" onClick={() => onStep(-1)}>
                <ChevronLeft size={16} />
              </button>
              <button type="button" className="grid h-8 w-8 place-items-center rounded-full bg-black/75 text-white ring-1 ring-white/15 hover:bg-black/90" aria-label="Nächste Version" onClick={() => onStep(1)}>
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] gap-2 text-[11px] leading-tight">
        <div className="flex min-w-0 items-center gap-1.5 text-muted">
          <SetIcon code={r.from.set} rarity={r.from.rarity} size={13} />
          <span className="truncate">{r.from.setName ?? r.from.set.toUpperCase()}</span>
        </div>
        <span className="w-[18px]" />
        <div className="flex min-w-0 items-center gap-1.5 text-ink-2">
          <SetIcon code={to.set} rarity={to.rarity} size={13} />
          <span className="truncate" title={to.set_name}>{to.set_name}</span>
        </div>
      </div>
    </motion.div>
  )
}

/** Start or resume the card-by-card walkthrough through the print picker. */
function WalkCard({ deck, onStart }: { deck: Deck; onStart: () => void }) {
  const saved = useWalkProgress((s) => s.byDeck[deck.id])
  const [basics, setBasics] = useState(false)
  const [onlyUnseen, setOnlyUnseen] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    const opts = { basics, onlyUnseen }
    // learn which cards have more than one artwork first, so single-art cards are skipped
    await ensureArtCounts(walkItems(deck, opts).map((it) => it.oracleId))
    setBusy(false)
    const items = walkItems(deck, opts)
    if (!items.length) {
      toast.success(onlyUnseen ? 'Alle Karten sind schon angeschaut' : 'Keine Karte mit mehreren Artworks gefunden')
      return
    }
    useWalkProgress.getState().set(deck.id, null)
    onStart()
    usePrintPicker.getState().startWalk(deck.id, items, 0, opts)
  }
  return (
    <div className="rounded-2xl bg-gradient-to-br from-gold/12 via-surface-2 to-surface-2 p-4 ring-1 ring-gold/30">
      <div className="flex flex-wrap items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold ring-1 ring-gold/30">
          <Images size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Alle Karten durchklicken</div>
          <p className="mt-0.5 text-sm text-ink-2">
            Karte für Karte alle Artworks ansehen und eins wählen – danach kommt direkt die nächste Karte. Pausieren geht jederzeit (Esc), weiter geht es an derselben Stelle.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        <Toggle checked={basics} onChange={setBasics} label="Standardländer einbeziehen" />
        <Toggle checked={onlyUnseen} onChange={setOnlyUnseen} label="Nur noch nicht angeschaute" />
        <div className="ml-auto flex flex-wrap gap-2">
          {saved && (
            <Button
              variant="primary"
              icon={<Play size={16} />}
              onClick={() => {
                onStart()
                resumeWalk(deck)
              }}
            >
              Fortsetzen · {saved.index + 1}/{saved.total}
            </Button>
          )}
          <Button variant={saved ? undefined : 'primary'} icon={busy ? <Spinner /> : saved ? <RotateCcw size={16} /> : <Play size={16} />} disabled={busy} onClick={() => void start()}>
            {saved ? 'Von vorn' : 'Starten'}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Save every printing of the deck as favourite ("Lieblingsversion"). */
function SaveFavorites({ deck, onDone }: { deck: Deck; onDone: () => void }) {
  const favIds = useFavPrintIds()
  const [basics, setBasics] = useState(false)
  const [preferred, setPreferred] = useState(true)
  const cards = useMemo(() => {
    const seen = new Set<string>()
    return [...deck.commanders, ...deck.cards, ...(deck.tokens ?? [])].filter((c) => (basics || !isBasic(c)) && !seen.has(c.id) && !!seen.add(c.id))
  }, [deck, basics])
  const fresh = cards.filter((c) => !favIds.has(c.id))
  const save = () => {
    if (!requireAccount(NEEDS_ACCOUNT.prints)) return
    const prints = usePrints.getState()
    const snapshot = structuredClone(prints.favs)
    for (const c of cards) {
      if (!prints.isFav(c.id)) usePrints.getState().toggle(c)
      if (preferred) usePrints.getState().makePreferred(c.name, c.id)
    }
    toast.success(`${fresh.length} Artworks als Favoriten gespeichert`, {
      label: 'Rückgängig',
      onClick: () => usePrints.setState({ favs: snapshot }),
    })
    onDone()
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Merkt dir jede Version, die gerade im Deck ist, als Favorit. Favoriten stehen im Versions-Picker oben und werden beim Hinzufügen und Importieren automatisch gewählt.
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
        <div className="text-sm">
          <Star size={14} className="mr-1 inline fill-gold text-gold" />
          {fresh.length} neu · {cards.length - fresh.length} schon Favorit
        </div>
        <Toggle checked={basics} onChange={setBasics} label="Standardländer einbeziehen" />
        <Toggle checked={preferred} onChange={setPreferred} label="Als bevorzugte Version setzen" />
        <Button className="ml-auto" variant="primary" icon={<Star size={16} />} disabled={!cards.length || (!fresh.length && !preferred)} onClick={save}>
          {fresh.length ? `${fresh.length} als Favorit speichern` : 'Als bevorzugt setzen'}
        </Button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
        {cards.map((c) => (
          <FavTile key={c.id} card={c} fav={favIds.has(c.id)} />
        ))}
      </div>
    </div>
  )
}

function FavTile({ card, fav }: { card: DeckCard; fav: boolean }) {
  const hover = useCardHover({ name: card.name, image: card.image })
  return (
    <div className="flex flex-col gap-1">
      <div {...hover} className="card-frame relative overflow-hidden rounded-[4.75%/3.5%] bg-surface-2">
        <img src={card.image} alt={card.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        <span className={clsx('absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/65 backdrop-blur', !fav && 'opacity-80')}>
          {fav ? <Star size={14} className="fill-gold text-gold" /> : <StarOff size={14} className="text-white/70" />}
        </span>
      </div>
      <div className="flex items-center gap-1.5 px-0.5 text-[11px] text-muted">
        <SetIcon code={card.set} rarity={card.rarity} size={12} />
        <span className="truncate">{card.setName ?? card.set.toUpperCase()} #{card.collector}</span>
      </div>
    </div>
  )
}
