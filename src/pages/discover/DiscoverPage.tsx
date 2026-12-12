/**
 * /discover – find commanders and decks:
 *  - Commander: browse EDHREC lists by colours, theme, bracket, franchise or timeframe.
 *    View toggle "Commander-Bild" ↔ "ganze Deckliste" (average deck per commander) + cards-per-row.
 *  - Top-Listen: most played commanders/cards, saltiest ("meistgehasst"), by colour, Game Changers.
 *  - Für dich: suggestions from the saved decks.
 * `/discover?commander=<name>` jumps straight to that commander's page.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { ArrowDownWideNarrow, ArrowRight, ArrowUpNarrowWide, Crown, Dices, Download, Info, LayoutGrid, ListTree, Package, Printer, Search, Sparkles, Users, Wand2, X } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Chip, Segmented, Spinner } from '@/components/ui/controls'
import { ChipScroller } from '@/components/ui/ChipScroller'
import { ErrorState } from '@/components/ui/ErrorState'
import { Sheet } from '@/components/ui/Sheet'
import { CardImage } from '@/components/cards/CardImage'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { SetIcon } from '@/components/cards/SetIcon'
import { FranchisePicker } from '@/components/search/FilterPanel'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ArtScope } from '@/components/cards/artDisplay'
import { useAsync, useDebounced } from '@/hooks/useAsync'
import {
  EDHREC_BRACKETS, EDHREC_THEMES, edhrecSlug, getAverageDeckDetailed, getCommanderList, getSetCommanders, getTopCards, getTopCommanders,
  type EdhrecBracket, type EdhrecListCard, type Timeframe, type TopCardList,
} from '@/lib/edhrec'
import { getCardsByIds, imageById, priceEur, priceUsd, searchCards, type ScryfallCard } from '@/lib/scryfall'
import { getFranchise } from '@/lib/franchises'
import { getFranchiseCommanders } from '@/lib/franchiseCommanders'
import { listVariants } from '@/components/ui/motion'
import { ForYou } from './ForYou'
import { RandomDecks } from './RandomDecks'
import { CommunityDecks } from './CommunityDecks'
import { InView, ListCardTile, PerRowSlider, formatDecks, useEdhrecDeckCreate, usePerRow } from './shared'
import { CommanderDeckRow, CommanderSpotlight, SpotlightGrid, ViewToggle, parseView } from './views'

type Tab = 'commander' | 'top' | 'foryou' | 'community' | 'random'

function useIsMobile() {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return m
}

export default function DiscoverPage() {
  const [params, setParams] = useSearchParams()
  const commander = params.get('commander')
  if (commander) return <Navigate to={`/commander/${edhrecSlug(commander)}?name=${encodeURIComponent(commander)}`} replace />
  const tab = (params.get('tab') as Tab) || 'commander'
  const setTab = (t: Tab) => {
    const next = new URLSearchParams()
    if (t !== 'commander') next.set('tab', t)
    setParams(next, { replace: true })
  }
  return (
    <Page>
      <PageTitle
        eyebrow="Commander & Decks"
        title="Entdecken"
        subtitle="Finde deinen nächsten Commander, schau dir Durchschnittsdecks an und übernimm sie mit einem Klick – zum Bauen oder direkt zum Drucken."
        action={
          <div className="flex flex-wrap gap-2">
            <Link to="/precons" className="group flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm font-medium text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong">
              <Package size={17} className="text-gold" /> Precons <ArrowRight size={15} className="transition group-hover:translate-x-0.5" />
            </Link>
            <Link to="/advisor" className="group flex items-center gap-2 rounded-2xl bg-gradient-to-r from-gold/20 to-gold/5 px-4 py-2.5 text-sm font-medium text-gold-2 ring-1 ring-gold/30 transition hover:ring-gold/60">
              <Wand2 size={17} /> KI-Deckberater <ArrowRight size={15} className="transition group-hover:translate-x-0.5" />
            </Link>
          </div>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          layoutId="discover-tab"
          className="no-scrollbar max-w-full overflow-x-auto max-sm:[&_button]:px-2 max-sm:[&_svg]:hidden"
          options={[
            { value: 'commander', label: 'Commander', icon: <Crown size={15} className="shrink-0" /> },
            { value: 'top', label: 'Top-Listen', icon: <LayoutGrid size={15} className="shrink-0" /> },
            { value: 'foryou', label: 'Für dich', icon: <Sparkles size={15} className="shrink-0" /> },
            { value: 'community', label: 'Community', icon: <Users size={15} className="shrink-0" /> },
            { value: 'random', label: 'Zufall', icon: <Dices size={15} className="shrink-0" /> },
          ]}
        />
        <CommanderSearch />
      </div>
      {tab === 'commander' && <CommanderBrowser />}
      {tab === 'top' && <TopLists />}
      {tab === 'foryou' && <ForYou />}
      {tab === 'community' && <CommunityDecks />}
      {tab === 'random' && <RandomDecks />}
      <DeckSitesNote />
    </Page>
  )
}

// ------------------------------------------------------------------------------------------------ search

function CommanderSearch() {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const q = useDebounced(text.trim(), 250)
  const res = useAsync(() => searchCards(`is:commander game:paper ${q}`, { order: 'edhrec' }), [q], q.length >= 2)
  const items = q.length >= 2 ? (res.data?.data ?? []).slice(0, 8) : []
  useEffect(() => {
    const on = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', on)
    return () => document.removeEventListener('pointerdown', on)
  }, [])
  const go = (name: string) => {
    setOpen(false)
    navigate(`/commander/${edhrecSlug(name)}?name=${encodeURIComponent(name)}`)
  }
  return (
    <div ref={box} className="relative w-full sm:ml-auto sm:w-80">
      <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && items[0]) go(items[0].name)
          if (e.key === 'Escape') setOpen(false)
        }}
        placeholder="Commander suchen …"
        aria-label="Commander suchen"
        className="h-11 w-full rounded-xl bg-surface-2 pl-10 pr-9 text-[15px] outline-none ring-1 ring-line transition placeholder:text-muted focus:ring-gold/50"
      />
      {text && (
        <button type="button" aria-label="Leeren" onClick={() => setText('')} className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-muted hover:text-ink">
          <X size={15} />
        </button>
      )}
      {open && q.length >= 2 && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="glass absolute left-0 right-0 top-12 z-30 overflow-hidden rounded-2xl border border-line-strong shadow-2xl">
          {res.loading && !items.length && (
            <div className="flex items-center gap-2 p-3 text-sm text-muted">
              <Spinner className="h-4 w-4" /> Suche …
            </div>
          )}
          {!res.loading && !items.length && <div className="p-3 text-sm text-muted">Kein Commander gefunden.</div>}
          {items.map((c) => (
            <button key={c.id} type="button" onClick={() => go(c.name)} className="flex w-full items-center gap-3 px-3 py-2 text-left transition hover:bg-white/6">
              <img src={imageById(c.id, 'art_crop')} alt="" className="h-9 w-12 shrink-0 rounded-md object-cover" loading="lazy" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{c.name}</div>
                <div className="truncate text-xs text-muted">{c.type_line}</div>
              </div>
              <div className="flex shrink-0 gap-0.5">
                {(c.color_identity.length ? c.color_identity : ['C']).map((col) => (
                  <ManaSymbol key={col} symbol={`{${col}}`} size={14} />
                ))}
              </div>
            </button>
          ))}
        </motion.div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ commander browser

const COLOR_KEYS = ['W', 'U', 'B', 'R', 'G'] as const

type DiscoverSort = 'decks' | 'trend' | 'name' | 'new' | 'cmc' | 'price' | 'colors'
const DISCOVER_SORTS: { value: DiscoverSort; label: string; desc: boolean; needsCards?: boolean }[] = [
  { value: 'decks', label: 'Beliebtheit (Decks)', desc: true },
  { value: 'trend', label: 'Im Trend', desc: true },
  { value: 'new', label: 'Neueste', desc: true, needsCards: true },
  { value: 'name', label: 'Name', desc: false },
  { value: 'cmc', label: 'Manawert', desc: false, needsCards: true },
  { value: 'colors', label: 'Anzahl Farben', desc: false, needsCards: true },
  { value: 'price', label: 'Preis', desc: true, needsCards: true },
]

function sortCommanders(list: EdhrecListCard[], sort: DiscoverSort, desc: boolean, cards: Map<string, ScryfallCard> | undefined): EdhrecListCard[] {
  const card = (c: EdhrecListCard) => (c.id ? cards?.get(c.id) : undefined)
  const key = (c: EdhrecListCard): number | string | undefined => {
    switch (sort) {
      case 'decks': return c.numDecks
      case 'trend': return c.trend
      case 'name': return c.name.toLowerCase()
      case 'new': return card(c)?.released_at
      case 'cmc': return card(c)?.cmc
      case 'colors': { const x = card(c); return x ? x.color_identity.length : undefined }
      case 'price': { const x = card(c); return x ? (priceEur(x) ?? priceUsd(x) ?? undefined) : undefined }
    }
  }
  const keyed = list.map((c, i) => ({ c, i, k: key(c) }))
  keyed.sort((a, b) => {
    // missing values always last, ties keep EDHREC order
    if (a.k == null || b.k == null) return a.k == null && b.k == null ? a.i - b.i : a.k == null ? 1 : -1
    const d = typeof a.k === 'string' ? a.k.localeCompare(b.k as string, 'de') : a.k - (b.k as number)
    return (desc ? -d : d) || a.i - b.i
  })
  return keyed.map((x) => x.c)
}

function CommanderBrowser() {
  const [params, setParams] = useSearchParams()
  const isMobile = useIsMobile()
  const colors = params.get('c') ?? '' // '' = all, 'C' = colourless, 'WU' …
  const theme = params.get('theme') ?? ''
  const bracket = (params.get('b') ?? '') as EdhrecBracket | ''
  const franchise = params.get('fr') ?? ''
  const timeframe = (params.get('tf') as Timeframe) || 'week'
  const view = parseView(params.get('view'))
  const sort = (DISCOVER_SORTS.find((o) => o.value === params.get('sort'))?.value ?? 'decks') as DiscoverSort
  const sortDef = DISCOVER_SORTS.find((o) => o.value === sort)!
  const desc = params.get('dir') ? params.get('dir') === 'desc' : sortDef.desc
  const [perRow, setPerRow] = usePerRow(view === 'deck' ? 'discover-deck' : 'discover', view === 'deck' ? 10 : 6)
  const [frSheet, setFrSheet] = useState(false)
  const [limit, setLimit] = useState(30)
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
    setLimit(30)
  }
  const colorList = colors === 'C' ? [] : colors.split('').filter(Boolean)
  const toggleColor = (c: string) => {
    if (c === 'C') return set({ c: colors === 'C' ? null : 'C' })
    const cur = new Set(colors === 'C' ? [] : colorList)
    if (cur.has(c)) cur.delete(c)
    else cur.add(c)
    set({ c: COLOR_KEYS.filter((k) => cur.has(k)).join('') || null })
  }

  const list = useAsync(async (): Promise<EdhrecListCard[]> => {
    if (franchise) {
      const f = getFranchise(franchise)
      if (!f) return []
      let out = await getFranchiseCommanders(f)
      if (colors) {
        const cards = await getCardsByIds(out.map((c) => c.id!).filter(Boolean))
        const want = colorList.join('')
        const ok = new Set(cards.filter((c) => COLOR_KEYS.filter((k) => c.color_identity.includes(k)).join('') === want).map((c) => c.id))
        out = out.filter((c) => c.id && ok.has(c.id))
      }
      return out.map((c, i) => ({ ...c, rank: i + 1 }))
    }
    const hasColors = colors !== ''
    return getCommanderList({ colors: hasColors ? colorList : undefined, theme: theme || undefined, bracket: hasColors && !theme && bracket ? bracket : undefined, timeframe })
  }, [colors, theme, bracket, franchise, timeframe])

  const hasTrend = !!list.data?.some((c) => c.trend != null)
  const cardData = useAsync(
    async () => new Map((await getCardsByIds((list.data ?? []).map((c) => c.id!).filter(Boolean))).map((c) => [c.id, c])),
    [list.data],
    !!sortDef.needsCards && !!list.data?.length,
  )
  const sorted = useMemo(
    () => (list.data && sort !== 'decks' ? sortCommanders(list.data, sort, desc, cardData.data) : list.data && desc === false ? [...list.data].reverse() : list.data),
    [list.data, sort, desc, cardData.data],
  )
  const sortLoading = !!sortDef.needsCards && !cardData.data && !cardData.error

  const bracketDisabled = !colors || !!theme || !!franchise
  const fr = franchise ? getFranchise(franchise) : undefined
  const cols = isMobile ? Math.min(perRow, view === 'deck' ? 6 : 3) : perRow
  const descParts = [
    fr ? `${fr.name}` : null,
    theme ? EDHREC_THEMES.find((t) => t.slug === theme)?.label : null,
    !fr && !theme && !colors ? { week: 'diese Woche', month: 'diesen Monat', year: 'dieses Jahr' }[timeframe] : null,
    bracket && !bracketDisabled ? `Bracket ${EDHREC_BRACKETS.find((b) => b.value === bracket)?.n}` : null,
  ].filter(Boolean)

  return (
    <div>
      {/* filters */}
      <div className="mb-5 space-y-3 rounded-2xl border border-line bg-surface/60 p-3 md:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-16 shrink-0 text-xs font-medium uppercase tracking-wider text-muted">Farben</span>
          <div className="flex gap-1.5">
            {[...COLOR_KEYS, 'C'].map((c) => {
              const active = c === 'C' ? colors === 'C' : colorList.includes(c)
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={active}
                  title={c === 'C' ? 'Farblos' : c}
                  onClick={() => toggleColor(c)}
                  className={clsx('grid h-9 w-9 place-items-center rounded-full transition', active ? 'scale-105 ring-2 ring-gold' : 'opacity-45 grayscale hover:opacity-80 hover:grayscale-0')}
                >
                  <ManaSymbol symbol={`{${c}}`} size={26} />
                </button>
              )
            })}
          </div>
          {colors && colors !== 'C' && <span className="text-xs text-muted">genau diese Farbidentität</span>}
          {!fr && !theme && !colors && (
            <Segmented<Timeframe>
              size="sm"
              className="ml-auto"
              value={timeframe}
              onChange={(v) => set({ tf: v === 'week' ? null : v })}
              layoutId="discover-tf"
              options={[
                { value: 'week', label: 'Woche' },
                { value: 'month', label: 'Monat' },
                { value: 'year', label: 'Jahr' },
              ]}
            />
          )}
        </div>
        <ChipScroller className="gap-2" label={<span className="w-16 shrink-0 text-xs font-medium uppercase tracking-wider text-muted">Thema</span>}>
          {EDHREC_THEMES.map((t) => (
            <Chip key={t.slug} active={theme === t.slug} onClick={() => set({ theme: theme === t.slug ? null : t.slug, fr: null })}>
              {t.label}
            </Chip>
          ))}
        </ChipScroller>
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto md:flex-wrap">
          <span className="w-16 shrink-0 text-xs font-medium uppercase tracking-wider text-muted">Bracket</span>
          {EDHREC_BRACKETS.map((b) => (
            <Chip key={b.value} active={bracket === b.value && !bracketDisabled} onClick={() => !bracketDisabled && set({ b: bracket === b.value ? null : b.value })} title={bracketDisabled ? 'Bracket-Filter braucht eine Farbkombination (ohne Thema/Franchise)' : b.hint} className={clsx(bracketDisabled && 'cursor-not-allowed opacity-40')}>
              {b.n} · {b.label}
            </Chip>
          ))}
          <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
          <Chip active={!!fr} onClick={() => setFrSheet(true)}>
            {fr ? (
              <>
                <SetIcon code={fr.icon} rarity="mythic" size={14} /> {fr.name}
              </>
            ) : (
              'Franchise …'
            )}
          </Chip>
          {fr && (
            <button type="button" onClick={() => set({ fr: null })} className="text-xs text-muted hover:text-ink">
              entfernen
            </button>
          )}
        </div>
      </div>

      {/* toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-auto text-sm text-muted">
          {list.data ? (
            <>
              <b className="font-semibold text-ink">{list.data.length}</b> Commander{descParts.length ? ` · ${descParts.join(' · ')}` : ''}
            </>
          ) : (
            'Lade …'
          )}
        </div>
        <div className="flex h-9 items-center rounded-xl bg-surface-2 ring-1 ring-line">
          {sortLoading && <Spinner className="ml-2.5 h-3.5 w-3.5" />}
          <select
            aria-label="Sortierung"
            value={sort}
            onChange={(e) => {
              const v = e.target.value as DiscoverSort
              set({ sort: v === 'decks' ? null : v, dir: null })
            }}
            className="h-full max-w-[11rem] cursor-pointer appearance-none bg-transparent pl-3 pr-2 text-sm outline-none [&>option]:bg-surface-2"
          >
            {DISCOVER_SORTS.filter((o) => o.value !== 'trend' || hasTrend || sort === 'trend').map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            title={desc ? 'Absteigend' : 'Aufsteigend'}
            onClick={() => set({ dir: desc === sortDef.desc ? (desc ? 'asc' : 'desc') : null })}
            className="grid h-full w-9 place-items-center border-l border-line text-ink-2 hover:text-ink"
          >
            {desc ? <ArrowDownWideNarrow size={16} /> : <ArrowUpNarrowWide size={16} />}
          </button>
        </div>
        <ArtModeMenu small />
        <ViewToggle value={view} onChange={(v) => set({ view: v === 'img' ? null : v })} layoutId="discover-view" />
        {view !== 'spot' && <PerRowSlider value={perRow} onChange={setPerRow} min={view === 'deck' ? 6 : 2} max={view === 'deck' ? 16 : 10} />}
      </div>

      <ArtScope franchise={fr}>
      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {Array.from({ length: cols * 2 }, (_, i) => (
            <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
          ))}
        </div>
      ) : list.data.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">Keine Commander für diese Filter gefunden.</div>
      ) : view === 'img' ? (
        <motion.div variants={listVariants} initial="hidden" animate="show" className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {sorted!.slice(0, limit).map((c, i) => (
            <CommanderTile key={c.name} c={c} index={i} variant={bracket && !bracketDisabled ? bracket : theme || undefined} />
          ))}
        </motion.div>
      ) : view === 'spot' ? (
        <SpotlightGrid>
          {sorted!.slice(0, Math.min(limit, 24)).map((c, i) => (
            <CommanderSpotlight key={c.name} c={c} index={i} variant={bracket && !bracketDisabled ? bracket : theme || undefined} />
          ))}
        </SpotlightGrid>
      ) : (
        <div className="space-y-4">
          {sorted!.slice(0, Math.min(limit, 20)).map((c) => (
            <CommanderDeckRow key={c.name} c={c} perRow={cols} variant={bracket && !bracketDisabled ? bracket : theme || undefined} />
          ))}
        </div>
      )}
      </ArtScope>
      {list.data && list.data.length > (view === 'deck' ? Math.min(limit, 20) : view === 'spot' ? Math.min(limit, 24) : limit) && (
        <div className="mt-6 flex justify-center">
          <Button variant="secondary" onClick={() => setLimit((l) => l + (view === 'img' ? 30 : view === 'spot' ? 12 : 10))}>
            Mehr anzeigen
          </Button>
        </div>
      )}

      <Sheet open={frSheet} onClose={() => setFrSheet(false)} title="Franchise wählen">
        <p className="mb-3 text-sm text-muted">Zeigt Commander aus den Sets des Franchise – mit Deckzahlen von EDHREC.</p>
        <FranchisePicker
          fill
          stickyTabs
          value={franchise}
          onChange={(v) => {
            set({ fr: v || null, theme: null })
            setFrSheet(false)
          }}
        />
      </Sheet>
    </div>
  )
}

function CommanderTile({ c, index, variant }: { c: EdhrecListCard; index: number; variant?: string }) {
  const navigate = useNavigate()
  const href = `/commander/${c.slug}${variant ? `?v=${variant}` : ''}`
  return (
    <ListCardTile
      card={c}
      rank={c.rank}
      index={index}
      onClick={() => navigate(href)}
      stat={
        <>
          {formatDecks(c.numDecks)}
          {c.trend != null && c.trend > 1.5 && <span className="ml-1.5 text-success">▲ im Trend</span>}
        </>
      }
    />
  )
}

// ------------------------------------------------------------------------------------------------ top lists

type TopKind = 'commanders' | 'cards' | 'salt' | 'color' | 'creatures' | 'lands' | 'gc'
const TOP_KINDS: { value: TopKind; label: string; hint: string }[] = [
  { value: 'commanders', label: 'Beliebteste Commander', hint: 'Meistgebaute Commander auf EDHREC' },
  { value: 'cards', label: 'Meistgespielte Karten', hint: 'Karten in den meisten Decks' },
  { value: 'salt', label: 'Meistgehasst (Salt)', hint: 'Die Karten, über die sich Spieler am meisten ärgern – EDHREC-Salt-Umfrage' },
  { value: 'gc', label: 'Game Changers', hint: 'Offizielle Liste – begrenzt in Bracket 1–3' },
  { value: 'color', label: 'Nach Farbe', hint: 'Meistgespielte Karten je Farbe' },
  { value: 'creatures', label: 'Kreaturen', hint: 'Meistgespielte Kreaturen' },
  { value: 'lands', label: 'Länder', hint: 'Meistgespielte Länder' },
]
const COLOR_LISTS: { value: TopCardList; sym: string }[] = [
  { value: 'white', sym: 'W' },
  { value: 'blue', sym: 'U' },
  { value: 'black', sym: 'B' },
  { value: 'red', sym: 'R' },
  { value: 'green', sym: 'G' },
  { value: 'colorless', sym: 'C' },
]

function TopLists() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const kind = (params.get('l') as TopKind) || 'commanders'
  const tf = (params.get('tf') as Timeframe) || 'week'
  const color = (params.get('col') as TopCardList) || 'white'
  const [perRow, setPerRow] = usePerRow('top', 6)
  const view = kind === 'commanders' ? parseView(params.get('view')) : 'img'
  const [deckPerRow, setDeckPerRow] = usePerRow('discover-deck', 10)
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }
  const data = useAsync(async (): Promise<EdhrecListCard[]> => {
    if (kind === 'commanders') return (await getTopCommanders(tf)).map((c) => ({ id: c.id, name: c.name, slug: c.sanitized, numDecks: c.numDecks, rank: c.rank }))
    if (kind === 'cards') return getTopCards(tf)
    if (kind === 'salt') return getTopCards('salt')
    if (kind === 'color') return getTopCards(color)
    if (kind === 'creatures' || kind === 'lands') return getTopCards(kind)
    const res = await searchCards('is:gamechanger', { order: 'edhrec' })
    return res.data.map((c, i) => ({ id: c.id, name: c.name, slug: edhrecSlug(c.name), numDecks: 0, rank: i + 1 }))
  }, [kind, tf, color])
  const info = TOP_KINDS.find((k) => k.value === kind)!
  const cols = isMobile ? Math.min(perRow, 3) : perRow
  return (
    <div>
      <div className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {TOP_KINDS.map((k) => (
          <Chip key={k.value} active={kind === k.value} onClick={() => set({ l: k.value === 'commanders' ? null : k.value, view: null })}>
            {k.label}
          </Chip>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto flex items-center gap-1.5 text-sm text-muted">
          <Info size={14} /> {info.hint}
        </p>
        {(kind === 'commanders' || kind === 'cards') && (
          <Segmented<Timeframe>
            size="sm"
            value={tf}
            onChange={(v) => set({ tf: v === 'week' ? null : v })}
            layoutId="top-tf"
            options={[
              { value: 'week', label: 'Woche' },
              { value: 'month', label: 'Monat' },
              { value: 'year', label: 'Jahr' },
            ]}
          />
        )}
        {kind === 'color' && (
          <div className="flex gap-1">
            {COLOR_LISTS.map((c) => (
              <button key={c.value} type="button" onClick={() => set({ col: c.value })} aria-pressed={color === c.value} className={clsx('grid h-9 w-9 place-items-center rounded-full transition', color === c.value ? 'ring-2 ring-gold' : 'opacity-45 hover:opacity-90')}>
                <ManaSymbol symbol={`{${c.sym}}`} size={24} />
              </button>
            ))}
          </div>
        )}
        {kind === 'commanders' && <ViewToggle value={view} onChange={(v) => set({ view: v === 'img' ? null : v })} layoutId="top-view" />}
        {view === 'img' && <PerRowSlider value={perRow} onChange={setPerRow} min={2} max={10} />}
        {view === 'deck' && <PerRowSlider value={deckPerRow} onChange={setDeckPerRow} min={6} max={16} />}
      </div>
      {data.error ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {Array.from({ length: cols * 2 }, (_, i) => (
            <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
          ))}
        </div>
      ) : view === 'spot' ? (
        <SpotlightGrid>
          {data.data.slice(0, 24).map((c, i) => (
            <CommanderSpotlight key={c.name} c={c} index={i} />
          ))}
        </SpotlightGrid>
      ) : view === 'deck' ? (
        <div className="space-y-4">
          {data.data.slice(0, 20).map((c) => (
            <CommanderDeckRow key={c.name} c={c} perRow={isMobile ? Math.min(deckPerRow, 6) : deckPerRow} />
          ))}
        </div>
      ) : (
        <motion.div key={`${kind}-${tf}-${color}`} variants={listVariants} initial="hidden" animate="show" className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
          {data.data.slice(0, 100).map((c, i) => (
            <ListCardTile
              key={c.name}
              card={c}
              rank={c.rank}
              index={i}
              onClick={kind === 'commanders' ? () => navigate(`/commander/${c.slug}`) : undefined}
              stat={
                kind === 'salt' && c.salt != null ? (
                  <span>
                    Salt <b className="text-danger">{c.salt.toFixed(2)}</b> · {formatDecks(c.numDecks)}
                  </span>
                ) : kind === 'gc' ? (
                  'Game Changer'
                ) : c.inclusion != null ? (
                  `${c.inclusion} % · ${formatDecks(c.numDecks)}`
                ) : (
                  formatDecks(c.numDecks)
                )
              }
            />
          ))}
        </motion.div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ note

function DeckSitesNote() {
  return (
    <aside className="mt-14 rounded-2xl border border-line bg-surface/60 p-4 text-sm text-ink-2 md:p-5">
      <div className="mb-1 flex items-center gap-2 font-semibold text-ink">
        <Info size={16} className="text-gold" /> Warum keine Suche in Moxfield- oder Archidekt-Decks?
      </div>
      <p className="text-muted">
        Moxfield hat keine öffentliche Schnittstelle und Archidekt erlaubt keine Abfragen von anderen Webseiten. Die Decklisten hier kommen deshalb von EDHREC (Durchschnitt aus vielen tausend Decks). Einzelne Decks
        findest du direkt auf den Seiten – und mit <b className="text-ink">Kopieren → Importieren</b> landen sie samt Drucken hier.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="rounded-full bg-surface-2 px-3 py-1.5 text-xs ring-1 ring-line hover:ring-line-strong" href="https://moxfield.com/decks/public" target="_blank" rel="noreferrer">
          Moxfield: öffentliche Decks ↗
        </a>
        <a className="rounded-full bg-surface-2 px-3 py-1.5 text-xs ring-1 ring-line hover:ring-line-strong" href="https://archidekt.com/search/decks" target="_blank" rel="noreferrer">
          Archidekt: Deck-Suche ↗
        </a>
        <a className="rounded-full bg-surface-2 px-3 py-1.5 text-xs ring-1 ring-line hover:ring-line-strong" href="https://edhrec.com/commanders" target="_blank" rel="noreferrer">
          EDHREC ↗
        </a>
        <Link className="rounded-full bg-gold/15 px-3 py-1.5 text-xs text-gold-2 ring-1 ring-gold/30 hover:ring-gold/60" to="/decks?import=1">
          Deck importieren
        </Link>
      </div>
    </aside>
  )
}

