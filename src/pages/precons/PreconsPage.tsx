/**
 * /precons – every Commander precon (EDHREC list) on one page, image-first.
 */
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Boxes, LayoutGrid, List, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Chip, SearchInput, Segmented, Spinner } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { ErrorState } from '@/components/ui/ErrorState'
import { ColorPips } from '@/components/cards/ColorPips'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { SetIcon } from '@/components/cards/SetIcon'
import { PreconTile, type PreconView } from '@/components/precons/PreconTile'
import { useAsync } from '@/hooks/useAsync'
import { getPreconIndex, getPreconMeta, PRECON_KIND_LABEL, type PreconKind, type PreconMeta, type PreconSummary } from '@/lib/precons'
import { FRANCHISES, isSecretLairOnly } from '@/lib/franchises'
import { colorComboName, COLORS, type Color } from '@/lib/scryfall'
import { ARCHETYPES, meterLevel, type ArchetypeId, type PlaystyleSummary } from '@/lib/playstyle'
import { usePreconPlaystyles, usePreconPlaystylesFor } from '@/lib/preconPlaystyles'
import { ARCHETYPE_ICON } from '@/components/deck/PlaystylePanel'

type GroupBy = 'product' | 'year' | 'color' | 'style'

const STYLE_ORDER: ArchetypeId[] = ['aggro', 'midrange', 'control', 'ramp', 'combo']

interface Filters {
  q: string
  yearFrom: number | null
  yearTo: number | null
  colors: (Color | 'C')[]
  franchise: string
  kinds: PreconKind[]
  /** Spielweisen (Haupt- oder Nebentendenz) */
  styles: ArchetypeId[]
  /** Thema-ID aus dem Spielstil */
  theme: string
  /** nur einsteigerfreundliche Decks */
  easy: boolean
}

const EMPTY: Filters = { q: '', yearFrom: null, yearTo: null, colors: [], franchise: '', kinds: [], styles: [], theme: '', easy: false }
const VIEW_KEY = 'mf-precon-view'

export default function PreconsPage() {
  const index = useAsync(() => getPreconIndex(), [])
  const meta = useAsync(() => (index.data ? getPreconMeta(index.data) : Promise.resolve(new Map<string, PreconMeta>())), [index.data], !!index.data)
  const metas = meta.data
  const [params, setParams] = useSearchParams()
  const [view, setViewState] = useState<PreconView>(() => (localStorage.getItem(VIEW_KEY) as PreconView) || 'box')
  const setView = (v: PreconView) => {
    setViewState(v)
    localStorage.setItem(VIEW_KEY, v)
  }
  const groupBy = (params.get('group') as GroupBy) || 'product'
  const setGroupBy = (g: GroupBy) =>
    setParams(
      (p) => {
        if (g === 'product') p.delete('group')
        else p.set('group', g)
        return p
      },
      { replace: true },
    )
  const [f, setF] = useState<Filters>(() => ({ ...EMPTY, q: params.get('q') ?? '' }))
  const patch = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }))
  const [sheet, setSheet] = useState(false)

  // ?set=<code> (linked from /sets/:code and /news): narrow to the precons of that set
  const setParam = params.get('set')?.toLowerCase() || ''
  const clearSet = () =>
    setParams(
      (p) => {
        p.delete('set')
        return p
      },
      { replace: true },
    )
  const allDecks = useMemo(() => index.data?.flatMap((p) => p.decks.map((d) => ({ d, productSet: p.set }))) ?? [], [index.data])
  const setMatches = useMemo(
    () => (setParam ? allDecks.filter(({ d, productSet }) => d.set === setParam || productSet === setParam).map(({ d }) => d) : []),
    [allDecks, setParam],
  )
  const setActive = !!setParam && setMatches.length > 0
  const all = useMemo(() => (setActive ? setMatches : allDecks.map(({ d }) => d)), [setActive, setMatches, allDecks])
  const setLabel = setActive ? setMatches[0].product : ''
  const slugs = useMemo(() => all.map((d) => d.slug), [all])
  const ps = usePreconPlaystylesFor(slugs)
  const pendingStyles = usePreconPlaystyles((s) => s.pending)
  const styleOptions = useMemo(() => {
    const styles = new Map<ArchetypeId, number>()
    const themes = new Map<string, { label: string; n: number }>()
    for (const d of all) {
      const p = ps.map.get(d.slug)
      if (!p) continue
      for (const a of [p.a, p.b]) if (a) styles.set(a, (styles.get(a) ?? 0) + 1)
      for (const [id, label] of p.t) themes.set(id, { label, n: (themes.get(id)?.n ?? 0) + 1 })
    }
    return {
      styles: STYLE_ORDER.filter((a) => styles.has(a)).map((a) => ({ id: a, n: styles.get(a)! })),
      themes: [...themes].map(([id, t]) => ({ id, ...t })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'de')),
    }
  }, [all, ps.map])
  const years = useMemo(() => {
    const ys = [...new Set([...(metas?.values() ?? [])].map((m) => m.year).filter((y): y is number => !!y))].sort((a, b) => b - a)
    return ys
  }, [metas])
  const franchisesPresent = useMemo(() => {
    const ids = new Set([...(metas?.values() ?? [])].map((m) => m.franchise?.id).filter(Boolean))
    return FRANCHISES.filter((x) => ids.has(x.id))
  }, [metas])

  const filtered = useMemo(() => {
    const q = f.q.trim().toLowerCase()
    return all.filter((d) => {
      const m = metas?.get(d.slug)
      if (q && !(d.deckName.toLowerCase().includes(q) || d.product.toLowerCase().includes(q) || d.commanders.some((c) => c.name.toLowerCase().includes(q)))) return false
      if (f.kinds.length && !f.kinds.includes(d.kind)) return false
      if (f.styles.length || f.theme || f.easy) {
        const p = ps.map.get(d.slug)
        if (!p) return false
        if (f.styles.length && !f.styles.some((a) => a === p.a || a === p.b)) return false
        if (f.theme && !p.t.some(([id]) => id === f.theme)) return false
        if (f.easy && meterLevel(p.c / 100) !== 0) return false
      }
      if (f.franchise && m?.franchise?.id !== f.franchise) return false
      if (f.yearFrom && (!m?.year || m.year < f.yearFrom)) return false
      if (f.yearTo && (!m?.year || m.year > f.yearTo)) return false
      if (f.colors.length) {
        if (!m) return false
        if (f.colors.includes('C')) return m.colors.length === 0
        if (!f.colors.every((c) => m.colors.includes(c as Color))) return false
      }
      return true
    })
  }, [all, metas, f, ps.map])

  const groups = useMemo(() => groupPrecons(filtered, groupBy, metas, index.data ?? [], ps.map), [filtered, groupBy, metas, index.data, ps.map])
  const activeCount =
    (f.yearFrom ? 1 : 0) + (f.yearTo ? 1 : 0) + (f.colors.length ? 1 : 0) + (f.franchise ? 1 : 0) + (f.kinds.length ? 1 : 0) + (f.styles.length ? 1 : 0) + (f.theme ? 1 : 0) + (f.easy ? 1 : 0)

  const filterControls = (
    <FilterControls
      f={f}
      patch={patch}
      years={years}
      franchises={franchisesPresent}
      metaLoading={meta.loading}
      styleOptions={styleOptions}
      styleLoading={!ps.loaded || ps.pending > 0}
    />
  )

  return (
    <Page>
      <PageTitle
        eyebrow="Precons"
        title="Alle Commander-Precons"
        subtitle={
          index.data
            ? `${allDecks.length} vorgefertigte Decks aus ${index.data.length} Produkten – von Commander 2011 bis heute. Mit exakten Kartenversionen, Upgrade-Tipps und Druckdatei.`
            : 'Alle vorgefertigten Commander-Decks mit exakten Kartenversionen, Upgrade-Tipps und Druckdatei.'
        }
      />

      {/* toolbar */}
      <div className="sticky top-14 z-30 -mx-4 mb-5 border-b border-line bg-bg/85 px-4 py-3 backdrop-blur md:top-16 md:-mx-6 md:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={f.q} onChange={(e) => patch({ q: e.target.value })} onClear={() => patch({ q: '' })} placeholder="Deck, Commander, Produkt …" wrapperClassName="w-full sm:w-72" />
          {setActive && (
            <button
              type="button"
              onClick={clearSet}
              className="inline-flex items-center gap-1.5 rounded-full bg-gold/15 px-3 py-1.5 text-xs text-gold-2 ring-1 ring-gold/30 hover:ring-gold/60"
              title="Set-Filter entfernen"
            >
              <SetIcon code={setParam} size={14} />
              {setLabel}
              <X size={13} />
            </button>
          )}
          <Segmented<PreconView>
            value={view}
            onChange={setView}
            size="sm"
            layoutId="precon-view"
            options={[
              { value: 'box', label: <span className="hidden sm:inline">Box-Art</span>, icon: <Boxes size={15} /> },
              { value: 'cards', label: <span className="hidden sm:inline">Commander</span>, icon: <LayoutGrid size={15} /> },
              { value: 'list', label: <span className="hidden sm:inline">Liste</span>, icon: <List size={15} /> },
            ]}
          />
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <span className="hidden md:inline">Gruppieren</span>
            <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className="h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none" aria-label="Gruppieren">
              <option value="product">Produkt</option>
              <option value="year">Jahr</option>
              <option value="color">Farbe</option>
              <option value="style">Spielweise</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setSheet(true)}
            className="ml-auto flex h-8 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-sm text-ink-2 ring-1 ring-line lg:hidden"
          >
            <SlidersHorizontal size={15} /> Filter
            {activeCount > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-bold text-bg">{activeCount}</span>}
          </button>
          <span className="ml-auto hidden text-xs text-muted lg:inline">
            {filtered.length} von {all.length} Decks
          </span>
        </div>
        <div className="mt-2.5 hidden lg:block">{filterControls}</div>
      </div>

      {index.error && <ErrorState error={index.error} onRetry={index.reload} />}
      {index.loading && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton aspect-[4/3] rounded-2xl" />
          ))}
        </div>
      )}

      {index.data && !filtered.length && (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted">
          Kein Precon passt zu den Filtern.
          <Button size="sm" onClick={() => setF(EMPTY)}>
            Filter zurücksetzen
          </Button>
        </div>
      )}

      <div className="space-y-9">
        {groups.map((g) => (
          <section key={g.key} className="scroll-mt-32">
            <GroupHeader group={g} />
            <div
              className={clsx(
                'grid',
                view === 'box' && 'grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4',
                view === 'cards' && 'grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6',
                view === 'list' && 'grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3',
              )}
            >
              {g.decks.map((d, i) => (
                <PreconTile
                  key={d.slug}
                  precon={d}
                  meta={metas?.get(d.slug)}
                  playstyle={ps.map.get(d.slug)}
                  playstyleLoading={!ps.loaded || pendingStyles.has(d.slug)}
                  view={view}
                  index={i}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {index.data && (
        <p className="mt-12 text-center text-xs text-muted">
          Daten:{' '}
          <a href="https://edhrec.com/precon" target="_blank" rel="noreferrer" className="underline hover:text-ink">
            EDHREC Precons
          </a>{' '}
          · Kartenbilder:{' '}
          <a href="https://scryfall.com" target="_blank" rel="noreferrer" className="underline hover:text-ink">
            Scryfall
          </a>
        </p>
      )}

      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Filter"
        footer={
          <div className="flex items-center gap-2">
            <Button variant="ghost" icon={<X size={15} />} disabled={!activeCount} onClick={() => setF((x) => ({ ...EMPTY, q: x.q }))}>
              Zurücksetzen
            </Button>
            <Button className="ml-auto" variant="primary" onClick={() => setSheet(false)}>
              {filtered.length} Decks zeigen
            </Button>
          </div>
        }
      >
        {filterControls}
      </Sheet>
    </Page>
  )
}

// ------------------------------------------------------------------ filters

interface StyleOptions {
  styles: { id: ArchetypeId; n: number }[]
  themes: { id: string; label: string; n: number }[]
}

function FilterControls({
  f,
  patch,
  years,
  franchises,
  metaLoading,
  styleOptions,
  styleLoading,
}: {
  f: Filters
  patch: (p: Partial<Filters>) => void
  years: number[]
  franchises: typeof FRANCHISES
  metaLoading: boolean
  styleOptions: StyleOptions
  styleLoading: boolean
}) {
  const toggleStyle = (a: ArchetypeId) => patch({ styles: f.styles.includes(a) ? f.styles.filter((x) => x !== a) : [...f.styles, a] })
  const toggleColor = (c: Color | 'C') =>
    patch({ colors: c === 'C' ? (f.colors.includes('C') ? [] : ['C']) : f.colors.includes(c) ? f.colors.filter((x) => x !== c) : [...f.colors.filter((x) => x !== 'C'), c] })
  const toggleKind = (k: PreconKind) => patch({ kinds: f.kinds.includes(k) ? f.kinds.filter((x) => x !== k) : [...f.kinds, k] })
  const sel = 'h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none'
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5 lg:gap-y-2">
      <div className="flex items-center gap-2">
        <span className="w-16 text-xs text-muted lg:w-auto">Farben</span>
        <div className="flex gap-1">
          {[...COLORS, 'C' as const].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => toggleColor(c)}
              className={clsx('grid h-8 w-8 place-items-center rounded-full ring-1 transition', f.colors.includes(c) ? 'bg-gold/15 ring-gold' : 'ring-line opacity-60 hover:opacity-100')}
              aria-pressed={f.colors.includes(c)}
              title={c === 'C' ? 'Farblos' : colorComboName([c])}
            >
              <ManaSymbol symbol={`{${c}}`} size={20} />
            </button>
          ))}
        </div>
        {metaLoading && <Spinner className="h-4 w-4" />}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-16 text-xs text-muted lg:w-auto">Jahr</span>
        <select value={f.yearFrom ?? ''} onChange={(e) => patch({ yearFrom: e.target.value ? Number(e.target.value) : null })} className={sel} aria-label="Jahr von">
          <option value="">von</option>
          {[...years].reverse().map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <span className="text-muted">–</span>
        <select value={f.yearTo ?? ''} onChange={(e) => patch({ yearTo: e.target.value ? Number(e.target.value) : null })} className={sel} aria-label="Jahr bis">
          <option value="">bis</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-16 text-xs text-muted lg:w-auto">Franchise</span>
        <select value={f.franchise} onChange={(e) => patch({ franchise: e.target.value })} className={clsx(sel, 'max-w-[220px]')} aria-label="Franchise">
          <option value="">Alle</option>
          <optgroup label="Universes Beyond">
            {franchises.filter((x) => x.kind === 'universes-beyond' && !isSecretLairOnly(x)).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </optgroup>
          {franchises.some(isSecretLairOnly) && (
            <optgroup label="Secret Lair">
              {franchises.filter(isSecretLairOnly).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Magic-Ebenen">
            {franchises.filter((x) => x.kind === 'plane').map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-16 text-xs text-muted lg:w-auto">Art</span>
        {(Object.keys(PRECON_KIND_LABEL) as PreconKind[]).map((k) => (
          <Chip key={k} active={f.kinds.includes(k)} onClick={() => toggleKind(k)}>
            {PRECON_KIND_LABEL[k]}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-16 text-xs text-muted lg:w-auto" title="Wie spielt sich das Deck? Aus den Kartentexten geschätzt.">
          Spielweise
        </span>
        {styleOptions.styles.map(({ id, n }) => {
          const Icon = ARCHETYPE_ICON[id]
          return (
            <Chip key={id} active={f.styles.includes(id)} onClick={() => toggleStyle(id)} title={`${ARCHETYPES[id].text} (${n} Decks)`}>
              <Icon size={13} /> {ARCHETYPES[id].label}
            </Chip>
          )
        })}
        <Chip active={f.easy} onClick={() => patch({ easy: !f.easy })} title="Wenige Auslöser und Fähigkeiten – gut zum Lernen">
          Einsteigerfreundlich
        </Chip>
        {styleLoading && <Spinner className="h-4 w-4" />}
      </div>
      <div className="flex items-center gap-2">
        <span className="w-16 text-xs text-muted lg:w-auto">Thema</span>
        <select value={f.theme} onChange={(e) => patch({ theme: e.target.value })} className={clsx(sel, 'max-w-[220px]')} aria-label="Thema">
          <option value="">Alle</option>
          {styleOptions.themes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label} ({t.n})
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ grouping

interface Group {
  key: string
  title: string
  set?: string
  year?: number
  colors?: Color[]
  franchise?: { name: string; icon: string; kind: string }
  kind?: PreconKind
  style?: ArchetypeId
  decks: PreconSummary[]
}

function groupPrecons(
  decks: PreconSummary[],
  by: GroupBy,
  metas: Map<string, PreconMeta> | undefined,
  products: { header: string; set?: string; kind: PreconKind }[],
  styles: Map<string, PlaystyleSummary>,
): Group[] {
  const map = new Map<string, Group>()
  const order: string[] = []
  const put = (key: string, init: () => Omit<Group, 'decks'>, d: PreconSummary) => {
    let g = map.get(key)
    if (!g) {
      g = { ...init(), decks: [] }
      map.set(key, g)
      order.push(key)
    }
    g.decks.push(d)
  }
  for (const d of decks) {
    const m = metas?.get(d.slug)
    if (by === 'product') {
      const prod = products.find((p) => p.header === d.product)
      put(d.product, () => ({ key: d.product, title: d.product, set: prod?.set ?? d.set, kind: d.kind }), d)
    } else if (by === 'year') {
      const y = m?.year
      put(String(y ?? 'unbekannt'), () => ({ key: String(y ?? 'x'), title: y ? String(y) : 'Jahr unbekannt' }), d)
    } else if (by === 'style') {
      const a = styles.get(d.slug)?.a
      put(a ?? '?', () => ({ key: a ?? '?', title: a ? ARCHETYPES[a].label : 'Spielweise wird ermittelt …', style: a }), d)
    } else {
      const ci = m?.colors ?? []
      const k = m ? ci.join('') || 'C' : '?'
      put(k, () => ({ key: k, title: m ? colorComboName(ci) : 'Farben werden geladen …', colors: m ? ci : undefined }), d)
    }
  }
  const groups = order.map((k) => map.get(k)!)
  // add year + franchise per group (from the first deck with data)
  for (const g of groups) {
    const ms = g.decks.map((d) => metas?.get(d.slug)).filter((x): x is PreconMeta => !!x)
    if (by === 'product') {
      g.year = ms.map((x) => x.year).filter((y): y is number => !!y).sort()[0]
      const fr = ms.find((x) => x.franchise)?.franchise
      if (fr) g.franchise = { name: fr.name, icon: fr.icon, kind: fr.kind }
    }
  }
  if (by === 'style') groups.sort((a, b) => (a.style ? STYLE_ORDER.indexOf(a.style) : 9) - (b.style ? STYLE_ORDER.indexOf(b.style) : 9))
  if (by === 'year') groups.sort((a, b) => Number(b.key === 'x' ? 0 : b.key) - Number(a.key === 'x' ? 0 : a.key))
  if (by === 'color') groups.sort((a, b) => (a.colors?.length ?? 9) - (b.colors?.length ?? 9) || COLORS.indexOf(a.colors?.[0] as Color) - COLORS.indexOf(b.colors?.[0] as Color))
  return groups
}

function GroupHeader({ group: g }: { group: Group }) {
  return (
    <motion.h2 initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      {g.set && <SetIcon code={g.set} rarity="mythic" size={24} />}
      {g.colors && <ColorPips colors={g.colors} size={18} />}
      {g.style && <StyleIcon style={g.style} />}
      <span className="text-lg font-semibold tracking-tight md:text-xl">{g.title}</span>
      {g.year && <span className="text-sm text-muted">{g.year}</span>}
      {g.franchise && (
        <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ring-1', g.franchise.kind === 'universes-beyond' ? 'bg-info/10 text-info ring-info/30' : 'bg-white/5 text-ink-2 ring-line')}>
          <SetIcon code={g.franchise.icon} size={12} rarity="rare" /> {g.franchise.kind === 'universes-beyond' ? 'Universes Beyond · ' : ''}
          {g.franchise.name}
        </span>
      )}
      {g.kind === 'secret-lair' && (
        <span className="inline-flex items-center gap-1 rounded-full bg-gold/10 px-2 py-0.5 text-xs text-gold-2 ring-1 ring-gold/30">
          <Sparkles size={11} /> Secret Lair
        </span>
      )}
      <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-muted ring-1 ring-line">{g.decks.length} {g.decks.length === 1 ? 'Deck' : 'Decks'}</span>
      {g.style && <span className="basis-full text-sm font-normal text-muted">{ARCHETYPES[g.style].text}</span>}
    </motion.h2>
  )
}

function StyleIcon({ style }: { style: ArchetypeId }) {
  const Icon = ARCHETYPE_ICON[style]
  return <Icon size={20} className="text-gold" />
}
