/**
 * Card library (/cards): looks like the deck editor – sticky toolbar with grouping / sorting / card size,
 * cards in sections (by type, mana value, colour, rarity or EDHREC category) – but holds every card.
 *
 * Categories: all cards (Scryfall), EDHREC top cards (week/month/2 years, per colour identity), Game Changers,
 * mana & ramp (Scryfall Tagger), land bases (EDHREC, grouped by land cycle), combos, saltiest cards, banned
 * cards, companions, tags (Scryfall function tags, EDHREC themes + typal) and new cards.
 * The sidebar filters apply everywhere; EDHREC lists are filtered in the browser.
 */
import { SearchScope, scopePlaceholder } from '@/components/search/SearchScope'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ArtScope } from '@/components/cards/artDisplay'
import { useCommanderDeckCounts } from '@/hooks/useCommanderDeckCounts'
import { getFranchise } from '@/lib/franchises'
import { useSettings } from '@/store/settings'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import {
  ArrowDownWideNarrow, ArrowLeft, ArrowUpNarrowWide, Ban, ExternalLink, Flame, Gem, HeartHandshake, Infinity as InfinityIcon, Layers, LayoutGrid,
  Mountain, Sparkles, SlidersHorizontal, Tags, Trophy, Zap,
} from 'lucide-react'
import { CardTile } from '@/components/cards/CardTile'
import { ColorPips } from '@/components/cards/ColorPips'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Chip, SearchInput, Spinner, Toggle } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { FilterPanel } from '@/components/search/FilterPanel'
import { ActiveChips, SortControl } from '@/components/search/CardSearch'
import { useAsync, useDebounced } from '@/hooks/useAsync'
import { useInfiniteScroll, useScryfallSearch } from '@/hooks/useScryfallSearch'
import { InView, ListCardTile } from '@/pages/discover/shared'
import {
  colorSlug, combosForIdentity, edhrecGroupLabel, edhrecSlug, getColorCombos, getComboIdentities, getEdhrecLists, getEdhrecTags, topColorSlug,
  type EdhrecColorCombo, type EdhrecListCard,
} from '@/lib/edhrec'
import { COLORS, getCardsByIds, getCardsByNames, getCreatureTypes, imageById, type Color, type ScryfallCard } from '@/lib/scryfall'
import { buildQuery, countActiveFilters, defaultFilters, filtersFromParam, filtersToParam, scryfallOrder, type SearchFilters } from '@/lib/searchQuery'
import { useUi } from '@/store/ui'
import {
  CATEGORIES, FUNCTION_TAGS, GROUP_LABELS, LIB_SORT_DIR, LIB_SORT_LABELS, MANA_KINDS, PERIODS, SCRYFALL_SECTIONS, categoryDef, daysAgo, germanMonths,
  groupItems, matchesFilters, serverOnlyFilters, sortItems, typalSingular,
  type LibCategory, type LibGroup, type LibItem, type LibSort, type Period,
} from './libraryModel'

const VIEW_KEY = 'mf-library-view-v1'
const ICONS: Record<LibCategory, ReactNode> = {
  all: <LayoutGrid size={15} />,
  top: <Trophy size={15} />,
  gamechangers: <Zap size={15} />,
  mana: <Gem size={15} />,
  lands: <Mountain size={15} />,
  combos: <InfinityIcon size={15} />,
  salt: <Flame size={15} />,
  banned: <Ban size={15} />,
  companions: <HeartHandshake size={15} />,
  tags: <Tags size={15} />,
  new: <Sparkles size={15} />,
}

interface ViewPrefs {
  groups: Partial<Record<string, LibGroup>>
  size: number
}

function readView(): ViewPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}')
    return { groups: v.groups ?? {}, size: v.size >= 90 && v.size <= 300 ? v.size : 170 }
  } catch {
    return { groups: {}, size: 170 }
  }
}

export function fmtDecks(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio. Decks`
  if (n >= 1e4) return `${Math.round(n / 1000).toLocaleString('de-DE')} Tsd. Decks`
  return `${n.toLocaleString('de-DE')} ${n === 1 ? 'Deck' : 'Decks'}`
}

function fmtShort(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.`
  if (n >= 1e3) return `${Math.round(n / 1000).toLocaleString('de-DE')} Tsd.`
  return n.toLocaleString('de-DE')
}

/** What the content area shows, derived from category + URL state. */
type Mode =
  | { kind: 'scryfall'; extra: string; label?: string }
  | { kind: 'edhrec'; paths: string[]; labels?: string[]; link: string; tagSlug?: string }
  | { kind: 'combos' }
  | { kind: 'tagBrowser' }

const TOP_TYPE_PAGES: [string, string][] = [
  ['creatures', 'Kreaturen'],
  ['instants', 'Spontanzauber'],
  ['sorceries', 'Hexereien'],
  ['utility-artifacts', 'Utility-Artefakte'],
  ['mana-artifacts', 'Mana-Artefakte'],
  ['enchantments', 'Verzauberungen'],
  ['planeswalkers', 'Planeswalker'],
  ['battles', 'Schlachten'],
  ['utility-lands', 'Utility-Länder'],
  ['lands', 'Länder'],
]

function modeFor(cat: LibCategory, o: { period: Period; mana: string; tag: string; identity: Color[] | null }): Mode {
  const id = o.identity
  const per = o.period === 'year' ? '' : `/${o.period}`
  switch (cat) {
    case 'all':
      return { kind: 'scryfall', extra: '' }
    case 'gamechangers':
      return { kind: 'scryfall', extra: 'is:gamechanger' }
    case 'mana': {
      const k = MANA_KINDS.find((m) => m.key === o.mana) ?? MANA_KINDS[0]
      return { kind: 'scryfall', extra: `${k.q} legal:commander`, label: k.label }
    }
    case 'new':
      return { kind: 'scryfall', extra: `date>=${daysAgo(150)} not:reprint legal:commander` }
    case 'top':
      return id
        ? { kind: 'edhrec', paths: [`top/${topColorSlug(id)}${per}`], link: `https://edhrec.com/top/${topColorSlug(id)}${per}` }
        : {
            kind: 'edhrec',
            paths: [`top/${o.period}`, ...TOP_TYPE_PAGES.map(([p]) => `top/${p}${per}`)],
            labels: ['Top 100', ...TOP_TYPE_PAGES.map(([, l]) => l)],
            link: `https://edhrec.com/top/${o.period}`,
          }
    case 'lands':
      return id
        ? { kind: 'edhrec', paths: [`lands/${colorSlug(id)}`], link: `https://edhrec.com/lands/${colorSlug(id)}` }
        : { kind: 'edhrec', paths: ['top/lands', 'top/utility-lands'], labels: ['Top-Länder', 'Utility-Länder'], link: 'https://edhrec.com/lands' }
    case 'salt':
      return { kind: 'edhrec', paths: ['top/salt'], labels: ['Salzigste Karten'], link: 'https://edhrec.com/top/salt' }
    case 'banned':
      return { kind: 'edhrec', paths: ['banned'], link: 'https://edhrec.com/banned' }
    case 'companions':
      return { kind: 'edhrec', paths: ['companions'], labels: ['Companions'], link: 'https://edhrec.com/companions' }
    case 'combos':
      return { kind: 'combos' }
    case 'tags': {
      if (o.tag.startsWith('o:')) return { kind: 'scryfall', extra: `otag:${o.tag.slice(2)}`, label: FUNCTION_TAGS.find((t) => t.tag === o.tag.slice(2))?.label ?? o.tag.slice(2) }
      if (o.tag.startsWith('e:')) {
        const slug = o.tag.slice(2)
        const path = `tags/${slug}${id ? `/${colorSlug(id)}` : ''}`
        return { kind: 'edhrec', paths: [path], link: `https://edhrec.com/${path}`, tagSlug: slug }
      }
      return { kind: 'tagBrowser' }
    }
  }
}

export function CardLibrary() {
  const [params, setParams] = useSearchParams()
  const cat = categoryDef(params.get('cat'))
  const period = (PERIODS.some((p) => p.value === params.get('p')) ? params.get('p') : 'week') as Period
  const mana = params.get('m') ?? 'rocks'
  const tag = params.get('tag') ?? ''
  const [filters, setFilters] = useState<SearchFilters>(() => {
    const fromUrl = filtersFromParam(params.get('s'))
    return { ...defaultFilters(), ...fromUrl, text: fromUrl.text ?? params.get('q') ?? '' }
  })
  const patch = (p: Partial<SearchFilters>) => setFilters((f) => ({ ...f, ...p }))
  const [view, setView] = useState<ViewPrefs>(readView)
  const [sheet, setSheet] = useState(false)
  const [libSort, setLibSort] = useState<Partial<Record<string, { sort: LibSort; dir: 'asc' | 'desc' }>>>({})

  const setParam = (p: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(p)) {
          if (v == null || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: false },
    )

  const debouncedText = useDebounced(filters.text, 320)
  const effective = useMemo(() => ({ ...filters, text: debouncedText }), [filters, debouncedText])
  const searchFields = useSettings((s) => s.searchFields)

  // filters → URL (?s=…); a changed ?s= from outside (link, back button) → filters
  const sParam = filtersToParam(effective)
  const urlS = params.get('s') ?? ''
  const lastWritten = useRef(urlS)
  useEffect(() => {
    if (urlS === lastWritten.current) return
    lastWritten.current = urlS
    const fromUrl = filtersFromParam(urlS)
    setFilters({ ...defaultFilters(), ...fromUrl, text: fromUrl.text ?? '' })
  }, [urlS])
  useEffect(() => {
    lastWritten.current = sParam
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (sParam) next.set('s', sParam)
        else next.delete('s')
        next.delete('q')
        return next.toString() === prev.toString() ? prev : next
      },
      { replace: true },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sParam])

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(view))
    } catch {
      /* ignore */
    }
  }, [view])

  const mode = modeFor(cat.key, { period, mana, tag, identity: effective.identity })
  const scry = mode.kind === 'scryfall'
  const groupOptions: LibGroup[] = mode.kind === 'edhrec' ? ['type', 'list', 'cmc', 'color', 'rarity', 'none'] : ['type', 'cmc', 'color', 'rarity', 'none']
  const viewKey = mode.kind === 'edhrec' && cat.key === 'tags' ? 'tags-e' : cat.key
  let group = view.groups[viewKey] ?? (cat.key === 'tags' && scry ? 'type' : cat.defaultGroup)
  if (!groupOptions.includes(group)) group = 'type'
  const sortState = libSort[viewKey] ?? { sort: cat.defaultSort ?? 'rank', dir: LIB_SORT_DIR[cat.defaultSort ?? 'rank'] }
  const sortOptions: LibSort[] = ['rank', 'inclusion', 'decks', ...(cat.key === 'salt' ? (['salt'] as LibSort[]) : []), 'name', 'cmc', 'price', 'color']
  const showFilters = mode.kind === 'scryfall' || mode.kind === 'edhrec'
  const activeCount = countActiveFilters(filters)

  const pickCategory = (k: LibCategory) => setParam({ cat: k === 'all' ? null : k, tag: null })

  return (
    <div>
      {/* ---------------- categories */}
      <nav className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" aria-label="Kategorien">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => pickCategory(c.key)}
            aria-current={cat.key === c.key ? 'page' : undefined}
            className={clsx(
              'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium ring-1 transition',
              cat.key === c.key ? 'bg-gold/15 text-gold-2 ring-gold/40' : 'bg-surface-2 text-ink-2 ring-line hover:text-ink hover:ring-line-strong',
            )}
          >
            {ICONS[c.key]}
            {c.label}
          </button>
        ))}
      </nav>

      {/* ---------------- toolbar (like the deck editor) */}
      <div className="z-30 -mx-4 mb-4 border-b border-line bg-bg/85 px-4 py-2.5 backdrop-blur md:sticky md:top-16 md:-mx-6 md:px-6">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2">
          <SearchInput
            wrapperClassName="min-w-[200px] flex-1"
            className="!h-9"
            value={filters.text}
            onChange={(e) => patch({ text: e.target.value })}
            onClear={() => patch({ text: '' })}
            placeholder={scopePlaceholder(searchFields, cat.key === 'tags' && mode.kind === 'tagBrowser' ? 'Karten suchen …' : 'Name, Effekt, Typ …')}
            aria-label="Karten suchen"
          />
          <SearchScope small />
          <ArtModeMenu small />
          <IdentityPicker value={filters.identity} onChange={(identity) => patch({ identity })} />
          {showFilters && (
            <button
              type="button"
              onClick={() => setSheet(true)}
              className="relative flex h-9 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-sm text-ink-2 ring-1 ring-line transition hover:text-ink lg:hidden"
            >
              <SlidersHorizontal size={15} /> Filter
              {activeCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-bold text-on-gold">{activeCount}</span>}
            </button>
          )}
          {showFilters && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <span className="hidden xl:inline">Gruppieren</span>
                <select
                  aria-label="Gruppieren"
                  value={group}
                  onChange={(e) => setView((v) => ({ ...v, groups: { ...v.groups, [viewKey]: e.target.value as LibGroup } }))}
                  className="h-9 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none"
                >
                  {groupOptions.map((g) => (
                    <option key={g} value={g}>
                      {GROUP_LABELS[g]}
                    </option>
                  ))}
                </select>
              </label>
              {scry ? (
                <SortControl filters={filters} onChange={patch} allowDecks />
              ) : (
                <div className="flex h-9 items-center rounded-lg bg-surface-2 ring-1 ring-line">
                  <select
                    aria-label="Sortierung"
                    value={sortState.sort}
                    onChange={(e) => {
                      const s = e.target.value as LibSort
                      setLibSort((m) => ({ ...m, [viewKey]: { sort: s, dir: LIB_SORT_DIR[s] } }))
                    }}
                    className="h-full cursor-pointer appearance-none bg-transparent pl-3 pr-2 text-sm outline-none [&>option]:bg-surface-2"
                  >
                    {sortOptions.map((s) => (
                      <option key={s} value={s}>
                        {LIB_SORT_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    title={sortState.dir === 'desc' ? 'Absteigend' : 'Aufsteigend'}
                    onClick={() => setLibSort((m) => ({ ...m, [viewKey]: { ...sortState, dir: sortState.dir === 'desc' ? 'asc' : 'desc' } }))}
                    className="grid h-full w-9 place-items-center border-l border-line text-ink-2 hover:text-ink"
                  >
                    {sortState.dir === 'desc' ? <ArrowDownWideNarrow size={15} /> : <ArrowUpNarrowWide size={15} />}
                  </button>
                </div>
              )}
              <label className="hidden items-center gap-2 text-xs text-muted md:flex" title="Kartengröße">
                <Layers size={14} />
                <input
                  type="range"
                  min={100}
                  max={280}
                  step={10}
                  value={view.size}
                  onChange={(e) => setView((v) => ({ ...v, size: Number(e.target.value) }))}
                  className="w-24 accent-[var(--color-gold)]"
                  aria-label="Kartengröße"
                />
              </label>
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-6">
        {showFilters && (
          <aside className="sticky top-36 hidden max-h-[calc(100dvh-10rem)] w-64 shrink-0 overflow-y-auto pr-2 lg:block">
            <FilterPanel filters={filters} onChange={patch} />
          </aside>
        )}

        <div className="min-w-0 flex-1" style={{ ['--card-w' as string]: `${view.size}px` }}>
          <CategoryHeader
            cat={cat.key}
            hint={cat.hint}
            period={period}
            onPeriod={(p) => setParam({ p: p === 'week' ? null : p })}
            mana={mana}
            onMana={(m) => setParam({ m: m === 'rocks' ? null : m })}
            tag={tag}
            onClearTag={() => setParam({ tag: null })}
            mode={mode}
            identity={effective.identity}
          />
          {showFilters && <ActiveChips filters={filters} onChange={patch} />}

          <ArtScope franchise={effective.franchise ? getFranchise(effective.franchise) : null}>
          {mode.kind === 'scryfall' && <ScryfallContent key={`${cat.key}|${mode.extra}`} filters={effective} extra={mode.extra} isAll={cat.key === 'all'} group={group} />}
          {mode.kind === 'edhrec' && (
            <EdhrecContent paths={mode.paths} labels={mode.labels} filters={effective} group={group} sort={sortState.sort} dir={sortState.dir} salt={cat.key === 'salt'} tagSlug={mode.tagSlug} />
          )}
          {mode.kind === 'combos' && <ComboBrowser identity={effective.identity} onIdentity={(identity) => patch({ identity })} text={debouncedText} />}
          {mode.kind === 'tagBrowser' && <TagBrowser onPick={(t) => setParam({ tag: t })} />}
          </ArtScope>
        </div>
      </div>

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Filter"
        footer={
          <Button variant="primary" className="w-full" onClick={() => setSheet(false)}>
            Fertig
          </Button>
        }
      >
        <FilterPanel filters={filters} onChange={patch} />
      </Sheet>
    </div>
  )
}

// ------------------------------------------------------------------ toolbar pieces

/** Colour identity: "cards for a deck in these colours" (EDHREC pages per identity, Scryfall id<=). */
function IdentityPicker({ value, onChange }: { value: Color[] | null; onChange: (v: Color[] | null) => void }) {
  const toggle = (c: Color) => {
    const cur = value ?? []
    const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]
    onChange(next.length ? COLORS.filter((x) => next.includes(x)) : null)
  }
  const colorless = value !== null && value.length === 0
  return (
    <div className="flex h-9 items-center gap-0.5 rounded-lg bg-surface-2 px-1 ring-1 ring-line" title="Farbidentität: Karten für Decks in diesen Farben" role="group" aria-label="Farbidentität">
      {COLORS.map((c) => {
        const on = !!value?.includes(c)
        return (
          <button key={c} type="button" aria-pressed={on} onClick={() => toggle(c)} className={clsx('grid h-7 w-7 place-items-center rounded-full transition', on ? 'bg-white/10 ring-2 ring-gold' : 'opacity-50 hover:opacity-100')}>
            <ManaSymbol symbol={`{${c}}`} size={18} />
          </button>
        )
      })}
      <button type="button" aria-pressed={colorless} title="Farblos" onClick={() => onChange(colorless ? null : [])} className={clsx('grid h-7 w-7 place-items-center rounded-full transition', colorless ? 'bg-white/10 ring-2 ring-gold' : 'opacity-50 hover:opacity-100')}>
        <ManaSymbol symbol="{C}" size={18} />
      </button>
    </div>
  )
}

function CategoryHeader({
  cat, hint, period, onPeriod, mana, onMana, tag, onClearTag, mode, identity,
}: {
  cat: LibCategory
  hint: string
  period: Period
  onPeriod: (p: Period) => void
  mana: string
  onMana: (m: string) => void
  tag: string
  onClearTag: () => void
  mode: Mode
  identity: Color[] | null
}) {
  const edhTags = useAsync(() => getEdhrecTags(), [], tag.startsWith('e:'))
  const tagLabel = tag.startsWith('o:')
    ? FUNCTION_TAGS.find((t) => t.tag === tag.slice(2))?.label ?? tag.slice(2)
    : edhTags.data?.find((t) => t.slug === tag.slice(2))?.name ?? tag.slice(2).replace(/-/g, ' ')
  return (
    <div className="mb-3 space-y-2.5">
      {cat === 'tags' && tag && (
        <div className="flex flex-wrap items-center gap-2">
          <Chip onClick={onClearTag}>
            <ArrowLeft size={14} /> Alle Tags
          </Chip>
          <h2 className="text-lg font-semibold capitalize">{tagLabel}</h2>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-muted ring-1 ring-line">{tag.startsWith('o:') ? 'Funktion (Scryfall Tagger)' : 'Thema (EDHREC)'}</span>
        </div>
      )}
      {cat === 'top' && (
        <div className="flex flex-wrap gap-1.5">
          {PERIODS.map((p) => (
            <Chip key={p.value} active={period === p.value} onClick={() => onPeriod(p.value)}>
              {p.label}
            </Chip>
          ))}
        </div>
      )}
      {cat === 'mana' && (
        <div className="flex flex-wrap gap-1.5">
          {MANA_KINDS.map((m) => (
            <Chip key={m.key} active={mana === m.key} onClick={() => onMana(m.key)}>
              {m.label}
            </Chip>
          ))}
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        {!(cat === 'tags' && tag) && <span>{hint}</span>}
        {(cat === 'top' || cat === 'lands' || (cat === 'tags' && mode.kind === 'edhrec')) && (
          <span className="inline-flex items-center gap-1 text-xs">
            {identity ? <>Farben: {identity.length ? <ColorPips colors={identity} size={13} /> : 'farblos'}</> : 'Tipp: Farben oben wählen für Listen deiner Farbkombination.'}
          </span>
        )}
        {mode.kind === 'edhrec' && (
          <a href={mode.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gold hover:underline">
            Auf EDHREC <ExternalLink size={11} />
          </a>
        )}
        {tag.startsWith('o:') && (
          <a href={`https://scryfall.com/search?q=otag%3A${tag.slice(2)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-gold hover:underline">
            Auf Scryfall <ExternalLink size={11} />
          </a>
        )}
      </p>
    </div>
  )
}

// ------------------------------------------------------------------ shared section + tile

const GRID_STYLE = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(var(--card-w), 42vw), 1fr))' }
const PACK = 'flex flex-wrap items-start gap-x-6 gap-y-7'

function SectionHead({ label, count, loading }: { label: ReactNode; count?: number; loading?: boolean }) {
  return (
    <h3 className="mb-3 flex min-w-0 items-center gap-2 text-sm font-semibold text-ink-2">
      <span className="truncate">{label}</span>
      {count != null && <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{count.toLocaleString('de-DE')}</span>}
      {loading && <Spinner className="h-3.5 w-3.5" />}
    </h3>
  )
}

function SkeletonGrid({ n = 8 }: { n?: number }) {
  return (
    <div className="grid gap-2.5 md:gap-3" style={GRID_STYLE}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
      ))}
    </div>
  )
}

function MoreButton({ shown, total, onClick, loading }: { shown: number; total: number; onClick: () => void; loading?: boolean }) {
  if (shown >= total) return null
  return (
    <div className="mt-3 flex justify-center">
      <Button size="sm" variant="outline" onClick={onClick} disabled={loading}>
        {loading ? 'Lädt …' : `Mehr anzeigen (${(total - shown).toLocaleString('de-DE')} weitere)`}
      </Button>
    </div>
  )
}

function statLine(it: LibItem, salt: boolean): ReactNode {
  if (salt && it.salt != null)
    return (
      <span className="flex items-center gap-1.5">
        <span className="h-1 w-12 overflow-hidden rounded-full bg-white/10">
          <span className="block h-full rounded-full bg-gradient-to-r from-amber-400 to-red-500" style={{ width: `${Math.min(100, (it.salt / 4) * 100)}%` }} />
        </span>
        Salz {it.salt.toLocaleString('de-DE', { maximumFractionDigits: 2 })}
      </span>
    )
  if (it.inclusion != null && it.numDecks) return `${it.inclusion} % · ${fmtDecks(it.numDecks)}`
  if (it.numDecks) return fmtDecks(it.numDecks)
  return undefined
}

const LibTile = memo(function LibTile({ card, index, sub }: { card: ScryfallCard; index: number; sub?: ReactNode }) {
  return <CardTile card={card} index={index} sub={sub} />
})

// ------------------------------------------------------------------ Scryfall-backed categories

/** "Meiste Decks": how many results (EDHREC order) are loaded and re-sorted by deck count */
const DECK_SORT_LIMIT = 700
const SECTION_START = 18
const SECTION_STEP = 36

function ScryfallContent({ filters, extra, isAll, group }: { filters: SearchFilters; extra: string; isAll: boolean; group: LibGroup }) {
  const searchFields = useSettings((s) => s.searchFields)
  const built = buildQuery(filters, searchFields)
  const isDefault = !built && isAll
  const id = filters.identity ? ` id<=${filters.identity.join('').toLowerCase() || 'c'}` : ''
  const base = built || `legal:commander game:paper${id}`
  const query = [base, extra].filter(Boolean).join(' ')
  const order = isDefault ? 'edhrec' : scryfallOrder(filters.order)
  // "Meiste Decks": the most popular commanders (EDHREC order), re-sorted by their EDHREC deck count
  const deckSort = !isDefault && filters.order === 'decks'
  const showCounts = deckSort || (!isDefault && filters.isCommander)
  const opts = { order, dir: deckSort ? 'auto' : filters.dir, unique: filters.unique } as const
  const probe = useScryfallSearch(query, opts)
  const sentinel = useInfiniteScroll(probe.loadMore, group === 'none' && probe.hasMore && !probe.loading && !deckSort)
  const counts = useCommanderDeckCounts(probe.cards, showCounts)
  const { hasMore, loading, loadMore } = probe
  const loadedCount = probe.cards.length
  useEffect(() => {
    if (deckSort && hasMore && !loading && loadedCount < DECK_SORT_LIMIT) loadMore()
  }, [deckSort, hasMore, loading, loadedCount, loadMore])
  const deckSortReady = deckSort && counts.ready && !probe.stale && (!hasMore || loadedCount >= DECK_SORT_LIMIT)
  const sortedByDecks = useMemo(() => {
    if (!deckSortReady) return probe.cards
    const sign = filters.dir === 'asc' ? -1 : 1
    return [...probe.cards].sort((a, b) => sign * ((counts.count(b) ?? 0) - (counts.count(a) ?? 0)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probe.cards, deckSortReady, filters.dir])
  const sub = (c: ScryfallCard) => {
    if (!showCounts) return undefined
    const n = counts.count(c)
    return n === undefined ? undefined : fmtDecks(n)
  }

  if (probe.error && !probe.cards.length) return <ErrorState error={probe.error} onRetry={probe.retry} />
  const settled = !probe.stale
  const status = (
    <div className="mb-3 flex items-center gap-2 text-sm text-muted">
      {settled ? (
        <span>
          <b className="font-semibold text-ink">{probe.total.toLocaleString('de-DE')}</b> {probe.total === 1 ? 'Karte' : 'Karten'}
          {isDefault && ' · nach Beliebtheit'}
          {deckSort && (deckSortReady ? ` · nach Anzahl Decks auf EDHREC${probe.total > loadedCount ? ` (die ${loadedCount.toLocaleString('de-DE')} beliebtesten)` : ''}` : ' · lade Deckzahlen von EDHREC …')}
        </span>
      ) : (
        <span>Suche läuft …</span>
      )}
      {probe.loading && <Spinner className="h-4 w-4" />}
    </div>
  )
  if (settled && probe.total === 0)
    return (
      <>
        {status}
        <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
          <div className="text-base font-semibold">Keine Karten gefunden</div>
          <p className="mt-1 text-sm text-muted">Probier weniger Filter oder andere Begriffe.</p>
        </div>
      </>
    )
  if (!settled && !probe.cards.length)
    return (
      <>
        {status}
        <SkeletonGrid n={12} />
      </>
    )

  // everything in one page → group in the browser; otherwise one Scryfall query per section
  const complete = settled && probe.cards.length >= probe.total
  if (group === 'none' || group === 'list' || deckSort) {
    return (
      <div className={clsx('transition-opacity', (!settled || (deckSort && !deckSortReady)) && 'opacity-50')}>
        {status}
        <div className="grid gap-2.5 md:gap-3" style={GRID_STYLE}>
          {sortedByDecks.map((c, i) => (
            <LibTile key={c.id} card={c} index={i} sub={sub(c)} />
          ))}
        </div>
        <div ref={sentinel} className="h-8" />
      </div>
    )
  }
  if (complete) {
    const groups = groupItems(
      probe.cards.map((c, i) => ({ card: c, lists: [], rank: i, numDecks: showCounts ? counts.count(c) : undefined })),
      group,
    )
    return (
      <div>
        {status}
        <div className={PACK}>
          {groups.map((g) => (
            <ClientSection key={g.key} label={g.label} items={g.items} />
          ))}
        </div>
      </div>
    )
  }
  return (
    <div className={clsx('space-y-7 transition-opacity', !settled && 'opacity-50')}>
      {status}
      {SCRYFALL_SECTIONS[group].map((s) => (
        <InView
          key={`${query}|${s.key}`}
          rootMargin="300px"
          placeholder={
            <section>
              <SectionHead label={s.key} loading />
              <SkeletonGrid n={6} />
            </section>
          }
        >
          <ScrySection label={s.key} q={`${query} ${s.q}`} opts={opts} counts={showCounts} />
        </InView>
      ))}
    </div>
  )
}

function ScrySection({ label, q, opts, counts: withCounts = false }: { label: string; q: string; opts: { order: ReturnType<typeof scryfallOrder>; dir: SearchFilters['dir']; unique: SearchFilters['unique'] }; counts?: boolean }) {
  const s = useScryfallSearch(q, opts)
  const counts = useCommanderDeckCounts(s.cards, withCounts)
  const [limit, setLimit] = useState(SECTION_START)
  if (s.error && !s.cards.length) return null
  if (!s.stale && !s.loading && s.total === 0) return null
  const shown = s.cards.slice(0, limit)
  return (
    <section>
      <SectionHead label={label} count={s.stale ? undefined : s.total} loading={s.loading} />
      {!shown.length ? (
        <SkeletonGrid n={6} />
      ) : (
        <div className="grid gap-2.5 md:gap-3" style={GRID_STYLE}>
          {shown.map((c, i) => {
            const n = withCounts ? counts.count(c) : undefined
            return <LibTile key={c.id} card={c} index={i} sub={n === undefined ? undefined : fmtDecks(n)} />
          })}
        </div>
      )}
      <MoreButton
        shown={shown.length}
        total={s.total}
        loading={s.loading && limit > s.cards.length}
        onClick={() => {
          const next = limit + SECTION_STEP
          setLimit(next)
          if (next > s.cards.length && s.hasMore) s.loadMore()
        }}
      />
    </section>
  )
}

/** Sections with up to 4 cards sit next to each other (like small piles in the deck editor). */
function ClientSection({ label, items, salt = false }: { label: string; items: LibItem[]; salt?: boolean }) {
  const [limit, setLimit] = useState(label ? 30 : 90)
  const shown = items.slice(0, limit)
  const small = !!label && items.length <= 4
  return (
    <section
      className={small ? 'max-w-full' : 'w-full'}
      style={small ? { width: `calc(${items.length} * min(var(--card-w), 42vw) + ${(items.length - 1) * 12}px)` } : undefined}
    >
      {label && <SectionHead label={label} count={items.length} />}
      <div className="grid gap-2.5 md:gap-3" style={small ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : GRID_STYLE}>
        {shown.map((it, i) => (
          <LibTile key={it.card.id} card={it.card} index={i} sub={statLine(it, salt)} />
        ))}
      </div>
      <MoreButton shown={shown.length} total={items.length} onClick={() => setLimit((l) => l + 60)} />
    </section>
  )
}

// ------------------------------------------------------------------ EDHREC-backed categories

interface EdhrecData {
  items: LibItem[]
  commanders: EdhrecListCard[]
  header: string
}

async function loadEdhrec(paths: string[], labels?: string[]): Promise<EdhrecData> {
  const pages = await Promise.allSettled(paths.map((p) => getEdhrecLists(p)))
  if (!pages.some((p) => p.status === 'fulfilled')) throw (pages[0] as PromiseRejectedResult).reason
  const entries = new Map<string, { e: EdhrecListCard; lists: string[]; rank: number }>()
  const commanders: EdhrecListCard[] = []
  let rank = 0
  let header = ''
  pages.forEach((res, pi) => {
    if (res.status !== 'fulfilled') return
    header ||= res.value.header
    // "New Cards" last, so "popularity" means popularity
    const lists = [...res.value.lists].sort((a, b) => Number(/^new/i.test(a.tag)) - Number(/^new/i.test(b.tag)))
    for (const list of lists) {
      if (/commanders/i.test(list.tag)) {
        if (/top/i.test(list.tag)) commanders.push(...list.cards)
        continue
      }
      const label = germanMonths(labels?.[pi] && res.value.lists.length === 1 ? labels[pi] : edhrecGroupLabel(list.header) || labels?.[pi] || res.value.header)
      for (const c of list.cards) {
        const hit = entries.get(c.name)
        if (hit) {
          if (!hit.lists.includes(label)) hit.lists.push(label)
          // keep the best stats (type pages carry the same numbers as the top list)
          if ((c.numDecks ?? 0) > (hit.e.numDecks ?? 0)) hit.e = { ...hit.e, numDecks: c.numDecks, inclusion: c.inclusion }
        } else entries.set(c.name, { e: c, lists: [label], rank: rank++ })
      }
    }
  })
  const vals = [...entries.values()]
  const byId = new Map((await getCardsByIds(vals.map((v) => v.e.id).filter((x): x is string => !!x))).map((c) => [c.id, c]))
  const missing = vals.filter((v) => !v.e.id || !byId.has(v.e.id)).map((v) => v.e.name)
  const byName = new Map<string, ScryfallCard>()
  if (missing.length) for (const c of (await getCardsByNames(missing)).found) byName.set(c.name.split(' // ')[0].toLowerCase(), c)
  const items: LibItem[] = []
  for (const v of vals) {
    const card = (v.e.id && byId.get(v.e.id)) || byName.get(v.e.name.split(' // ')[0].toLowerCase())
    if (card) items.push({ card, lists: v.lists, rank: v.rank, pos: v.rank, numDecks: v.e.numDecks || undefined, inclusion: v.e.inclusion, salt: v.e.salt })
  }
  // popularity = number of decks (EDHREC pages list new / high-synergy cards first)
  items.sort((a, b) => (b.numDecks ?? -1) - (a.numDecks ?? -1) || a.rank - b.rank).forEach((it, i) => (it.rank = i))
  return { items, commanders, header }
}

function EdhrecContent({
  paths, labels, filters, group, sort, dir, salt, tagSlug,
}: {
  paths: string[]
  labels?: string[]
  filters: SearchFilters
  group: LibGroup
  sort: LibSort
  dir: 'asc' | 'desc'
  salt: boolean
  tagSlug?: string
}) {
  const key = paths.join('|')
  const q = useAsync(() => loadEdhrec(paths, labels), [key])
  const fresh = q.data && !q.loading
  const searchFields = useSettings((s) => s.searchFields)
  const filtered = useMemo(() => (q.data ? q.data.items.filter((it) => matchesFilters(it.card, filters, searchFields)) : []), [q.data, filters, searchFields])
  const groups = useMemo(() => groupItems(sortItems(filtered, sort, dir), group), [filtered, sort, dir, group])
  const ignored = serverOnlyFilters(filters)

  if (q.error && !q.data)
    return <ErrorState error={q.error.message.includes('403') ? 'Diese Liste gibt es auf EDHREC (noch) nicht – probier eine andere Farbkombination.' : q.error} onRetry={q.reload} />
  if (!q.data)
    return (
      <div className="space-y-7">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="h-4 w-4" /> Lade Liste von EDHREC …
        </div>
        <SkeletonGrid n={12} />
      </div>
    )
  return (
    <div className={clsx('space-y-7 transition-opacity', !fresh && 'opacity-50')}>
      {tagSlug && q.data.commanders.length > 0 && <TagCommanders list={q.data.commanders} tagSlug={tagSlug} />}
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>
          <b className="font-semibold text-ink">{filtered.length.toLocaleString('de-DE')}</b> {filtered.length === 1 ? 'Karte' : 'Karten'}
          {filtered.length !== q.data.items.length && <> von {q.data.items.length.toLocaleString('de-DE')}</>}
        </span>
        {q.loading && <Spinner className="h-4 w-4" />}
        {ignored.length > 0 && <span className="text-xs text-amber-300/90">({ignored.join(', ')}-Filter gilt hier nicht)</span>}
      </div>
      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">Keine Karte dieser Liste passt zu deinen Filtern.</div>
      ) : (
        <div className={PACK}>
          {groups.map((g) => (
            <ClientSection key={`${key}|${g.key}`} label={g.label} items={g.items} salt={salt} />
          ))}
        </div>
      )}
    </div>
  )
}

function TagCommanders({ list, tagSlug }: { list: EdhrecListCard[]; tagSlug: string }) {
  const navigate = useNavigate()
  const sorted = [...list].sort((a, b) => b.numDecks - a.numDecks).slice(0, 24)
  return (
    <section>
      <SectionHead label="Beliebteste Commander für dieses Thema" count={sorted.length} />
      <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {sorted.map((c, i) => (
          <div key={c.name} className="w-[132px] shrink-0 md:w-[150px]">
            <ListCardTile card={c} index={i} stat={fmtDecks(c.numDecks)} onClick={() => navigate(`/commander/${c.slug || edhrecSlug(c.name)}?v=${encodeURIComponent(tagSlug)}`)} />
          </div>
        ))}
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ combos

function ComboBrowser({ identity, onIdentity, text }: { identity: Color[] | null; onIdentity: (c: Color[]) => void; text: string }) {
  const [subsets, setSubsets] = useState(false)
  const [limit, setLimit] = useState(30)
  const ids = useAsync(() => getComboIdentities(), [], !identity)
  const slug = identity ? colorSlug(identity) : ''
  const q = useAsync(
    async () => {
      if (!identity) return []
      const list = subsets && identity.length ? await combosForIdentity(identity) : await getColorCombos(slug)
      const seen = new Set<string>()
      return list.filter((c) => !seen.has(c.url) && seen.add(c.url)).sort((a, b) => b.count - a.count)
    },
    [slug, subsets],
    !!identity,
  )
  const needle = text.trim().toLowerCase()
  const list = useMemo(() => (q.data ?? []).filter((c) => !needle || `${c.cards.join(' ')} ${c.results.join(' ')}`.toLowerCase().includes(needle)), [q.data, needle])

  if (!identity) {
    return (
      <div>
        <p className="mb-3 text-sm text-ink-2">Wähle oben eine Farbidentität – oder tippe auf eine Kombination:</p>
        {ids.error && <ErrorState error={ids.error} onRetry={ids.reload} compact />}
        {!ids.data && !ids.error && <Spinner />}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {(ids.data ?? []).map((it) => (
            <button
              key={it.slug}
              type="button"
              onClick={() => onIdentity(COLORS.filter((c) => it.colors.includes(c)))}
              className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-left ring-1 ring-line transition hover:ring-gold/50"
            >
              <ColorPips colors={it.colors.length ? it.colors : ['C']} size={14} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{it.label}</span>
              <span className="text-xs tabular-nums text-muted">{fmtShort(it.count)}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-sm text-muted">
          {q.data ? (
            <>
              <b className="font-semibold text-ink">{list.length}</b> Combos
            </>
          ) : (
            'Lade Combos …'
          )}
        </span>
        {q.loading && <Spinner className="h-4 w-4" />}
        {identity.length > 0 && (
          <div className="w-full max-w-sm">
            <Toggle checked={subsets} onChange={setSubsets} label="Auch Combos weniger Farben" description="z. B. reine Grün-Combos in Golgari" />
          </div>
        )}
      </div>
      {q.error && <ErrorState error={q.error} onRetry={q.reload} />}
      <div className="grid gap-2.5 xl:grid-cols-2">
        {list.slice(0, limit).map((c) => (
          <ComboRow key={c.url} combo={c} />
        ))}
      </div>
      <MoreButton shown={Math.min(limit, list.length)} total={list.length} onClick={() => setLimit((l) => l + 30)} />
    </div>
  )
}

function ComboRow({ combo }: { combo: EdhrecColorCombo }) {
  const openCard = useUi((s) => s.openCard)
  return (
    <div className="flex gap-3 rounded-2xl bg-surface-2/70 p-2.5 ring-1 ring-line">
      <div className="flex shrink-0 gap-1.5">
        {combo.cards.slice(0, 4).map((n, i) => (
          <button key={n} type="button" onClick={() => openCard({ name: n, id: combo.ids[i] })} title={n} className="w-[64px] shrink-0 transition hover:-translate-y-0.5 md:w-[76px]">
            {combo.ids[i] ? (
              <img src={imageById(combo.ids[i]!, 'normal')} alt={n} loading="lazy" className="card-frame w-full rounded-[4.75%/3.5%] ring-1 ring-black/50" />
            ) : (
              <span className="card-frame grid w-full place-items-center rounded bg-surface-3 p-1 text-center text-[10px]">{n}</span>
            )}
          </button>
        ))}
        {combo.cards.length > 4 && <span className="self-center text-xs text-muted">+{combo.cards.length - 4}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium leading-snug">{combo.cards.join(' + ')}</div>
        <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
          {combo.results.slice(0, 4).map((r) => (
            <li key={r} className="flex gap-1.5">
              <InfinityIcon size={12} className="mt-0.5 shrink-0 text-gold" />
              <span className="min-w-0">{r}</span>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
          <span>{fmtDecks(combo.count)}</span>
          {combo.bracket && <span>Bracket-Abstimmung: {combo.bracket === 'any' ? 'alle' : combo.bracket}</span>}
          <a href={combo.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold hover:underline">
            EDHREC <ExternalLink size={10} />
          </a>
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ tag browser

function TagBrowser({ onPick }: { onPick: (tag: string) => void }) {
  const [q, setQ] = useState('')
  const [allThemes, setAllThemes] = useState(false)
  const [allTypal, setAllTypal] = useState(false)
  const tags = useAsync(() => getEdhrecTags(), [])
  const types = useAsync(() => getCreatureTypes().then((l) => new Set(l)), [])
  const needle = q.trim().toLowerCase()
  const split = useMemo(() => {
    const themes: { name: string; slug: string; numDecks: number; sub?: string }[] = []
    const typal: typeof themes = []
    for (const t of tags.data ?? []) {
      const single = types.data ? typalSingular(t.name, types.data) : undefined
      ;(single ? typal : themes).push({ ...t, sub: single })
    }
    return { themes, typal }
  }, [tags.data, types.data])
  const fnGroups = useMemo(() => {
    const m = new Map<string, typeof FUNCTION_TAGS>()
    for (const t of FUNCTION_TAGS) {
      if (needle && !`${t.label} ${t.tag}`.toLowerCase().includes(needle)) continue
      m.set(t.group, [...(m.get(t.group) ?? []), t])
    }
    return [...m.entries()]
  }, [needle])
  const themes = split.themes.filter((t) => !needle || t.name.toLowerCase().includes(needle))
  const typal = split.typal.filter((t) => !needle || t.name.toLowerCase().includes(needle) || t.sub?.toLowerCase().includes(needle))

  return (
    <div className="space-y-6">
      <SearchInput wrapperClassName="max-w-md" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Tags durchsuchen, z. B. Ramp, Tokens, Elfen …" aria-label="Tags durchsuchen" />

      <section>
        <SectionHead label="Funktionen" count={fnGroups.reduce((s, [, l]) => s + l.length, 0)} />
        <p className="-mt-2 mb-3 text-xs text-muted">Was eine Karte tut – von der Scryfall-Community getaggt.</p>
        <div className="space-y-2.5">
          {fnGroups.map(([g, list]) => (
            <div key={g} className="flex gap-2">
              <span className="w-24 shrink-0 pt-2 text-xs font-medium text-muted">{g}</span>
              <div className="flex flex-1 flex-wrap gap-1.5">
                {list.map((t) => (
                  <Chip key={t.tag} onClick={() => onPick(`o:${t.tag}`)}>
                    {t.label}
                  </Chip>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <TagChips title="Deck-Themen" hint="Strategien und Mechaniken, nach Anzahl Decks auf EDHREC." loading={!tags.data && !tags.error} list={themes} all={allThemes || !!needle} onAll={() => setAllThemes(true)} onPick={(s) => onPick(`e:${s}`)} />
      <TagChips title="Kreaturentypen (Typal)" hint="Stammes-Decks wie Elfen, Drachen oder Zombies." loading={!types.data && !types.error && !tags.error} list={typal} all={allTypal || !!needle} onAll={() => setAllTypal(true)} onPick={(s) => onPick(`e:${s}`)} />
      {tags.error && <ErrorState error={tags.error} onRetry={tags.reload} compact />}
    </div>
  )
}

function TagChips({
  title, hint, list, all, onAll, onPick, loading,
}: {
  title: string
  hint: string
  list: { name: string; slug: string; numDecks: number }[]
  all: boolean
  onAll: () => void
  onPick: (slug: string) => void
  loading?: boolean
}) {
  const shown = all ? list : list.slice(0, 40)
  return (
    <section>
      <SectionHead label={title} count={loading ? undefined : list.length} loading={loading} />
      <p className="-mt-2 mb-3 text-xs text-muted">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((t) => (
          <Chip key={t.slug} onClick={() => onPick(t.slug)}>
            {t.name}
            <span className="text-xs text-muted">{fmtShort(t.numDecks)}</span>
          </Chip>
        ))}
        {!all && list.length > shown.length && (
          <Chip onClick={onAll} className="!text-gold">
            Alle {list.length} anzeigen
          </Chip>
        )}
      </div>
    </section>
  )
}
