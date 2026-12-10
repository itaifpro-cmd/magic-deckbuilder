/**
 * All card filters (Dreamborn-style sidebar content). Rendered inline on desktop and inside a
 * Sheet on mobile / in embedded mode.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { Check, ChevronDown, RotateCcw, Search as SearchIcon, X } from 'lucide-react'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { SetIcon } from '@/components/cards/SetIcon'
import { Chip, Segmented, TextInput, Toggle } from '@/components/ui/controls'
import { useAsync } from '@/hooks/useAsync'
import { COLORS, getSets, MAIN_SET_TYPES, RARITY_COLOR, type Color } from '@/lib/scryfall'
import { FRANCHISES, franchiseScope, isSecretLairOnly, type Franchise } from '@/lib/franchises'
import { KEYWORD_OPTIONS, RARITY_OPTIONS, TYPE_OPTIONS, countActiveFilters, defaultFilters, type SearchFilters } from '@/lib/searchQuery'

type Patch = (p: Partial<SearchFilters>) => void

function Section({ title, children, right, defaultOpen = true }: { title: ReactNode; children: ReactNode; right?: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="border-b border-line py-3.5 last:border-b-0">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
          <ChevronDown size={14} className={clsx('transition', !open && '-rotate-90')} />
          {title}
        </button>
        {right}
      </div>
      {open && children}
    </section>
  )
}

function toggleIn<T>(list: T[], v: T): T[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

export function FilterPanel({ filters, onChange, embedded = false, deckIdentity }: { filters: SearchFilters; onChange: Patch; embedded?: boolean; deckIdentity?: Color[] }) {
  const active = countActiveFilters(filters)
  const [showAllKw, setShowAllKw] = useState(false)
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between pb-1">
        <span className="text-xs text-muted">{active ? `${active} Filter aktiv` : 'Keine Filter aktiv'}</span>
        {active > 0 && (
          <button
            type="button"
            onClick={() => {
              const d = defaultFilters()
              onChange({ ...d, text: filters.text, order: filters.order, dir: filters.dir, unique: filters.unique, identity: embedded ? filters.identity : null })
            }}
            className="flex items-center gap-1 text-xs text-gold-2 hover:underline"
          >
            <RotateCcw size={12} /> Zurücksetzen
          </button>
        )}
      </div>

      {deckIdentity && (
        <Section title="Deck">
          <Toggle
            checked={!!filters.identity}
            onChange={(v) => onChange({ identity: v ? deckIdentity : null })}
            label="Nur Farbidentität des Commanders"
            description={deckIdentity.length ? `Erlaubt: ${deckIdentity.join('')}` : 'Farblos'}
          />
        </Section>
      )}

      <Section title="Farben">
        <div className="flex flex-wrap items-center gap-1.5">
          {COLORS.map((c) => {
            const on = filters.colors.includes(c)
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                title={c}
                onClick={() => onChange({ colors: toggleIn(filters.colors, c), colorless: false })}
                className={clsx('grid h-9 w-9 place-items-center rounded-full transition', on ? 'bg-white/10 ring-2 ring-gold' : 'opacity-55 ring-1 ring-line hover:opacity-100')}
              >
                <ManaSymbol symbol={`{${c}}`} size={24} />
              </button>
            )
          })}
          <button
            type="button"
            aria-pressed={filters.colorless}
            title="Farblos"
            onClick={() => onChange({ colorless: !filters.colorless, colors: [] })}
            className={clsx('grid h-9 w-9 place-items-center rounded-full transition', filters.colorless ? 'bg-white/10 ring-2 ring-gold' : 'opacity-55 ring-1 ring-line hover:opacity-100')}
          >
            <ManaSymbol symbol="{C}" size={24} />
          </button>
        </div>
        {filters.colors.length > 0 && (
          <Segmented
            size="sm"
            className="mt-2.5 w-full"
            layoutId={`colormode-${embedded ? 'e' : 'p'}`}
            value={filters.colorMode}
            onChange={(v) => onChange({ colorMode: v })}
            options={[
              { value: 'include', label: 'Enthält' },
              { value: 'exact', label: 'Genau' },
              { value: 'atMost', label: 'Höchstens' },
            ]}
          />
        )}
      </Section>

      <Section title="Manawert">
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((v) => (
            <Chip key={v} active={filters.mv.includes(v)} onClick={() => onChange({ mv: toggleIn(filters.mv, v) })} className="!h-8 min-w-9 justify-center !px-2.5">
              {v === 7 ? '7+' : v}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Kartentyp">
        <div className="flex flex-wrap gap-1.5">
          {TYPE_OPTIONS.map((t) => (
            <Chip key={t.value} active={filters.types.includes(t.value)} onClick={() => onChange({ types: toggleIn(filters.types, t.value) })}>
              {t.label}
            </Chip>
          ))}
        </div>
        <TextInput className="mt-2.5 !h-10" placeholder="Untertyp, z. B. Elf, Equipment, Dragon" value={filters.subtype} onChange={(e) => onChange({ subtype: e.target.value })} />
      </Section>

      <Section title="Seltenheit">
        <div className="flex flex-wrap gap-1.5">
          {RARITY_OPTIONS.map((r) => (
            <Chip key={r.value} active={filters.rarities.includes(r.value)} onClick={() => onChange({ rarities: toggleIn(filters.rarities, r.value) })}>
              <span className="h-3 w-3 rounded-full" style={{ background: RARITY_COLOR[r.value] }} />
              {r.label}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Franchise" defaultOpen={!embedded || !!filters.franchise}>
        <FranchisePicker value={filters.franchise} onChange={(v) => onChange({ franchise: v })} />
      </Section>

      <Section title="Sets" defaultOpen={!embedded || filters.sets.length > 0}>
        <SetMultiSelect value={filters.sets} onChange={(v) => onChange({ sets: v })} />
      </Section>

      <Section title="Schlüsselwörter" defaultOpen={!embedded || filters.keywords.length > 0}>
        <div className="flex flex-wrap gap-1.5">
          {(showAllKw ? KEYWORD_OPTIONS : KEYWORD_OPTIONS.slice(0, 12)).map((k) => (
            <Chip key={k} active={filters.keywords.includes(k)} onClick={() => onChange({ keywords: toggleIn(filters.keywords, k) })}>
              {k}
            </Chip>
          ))}
          <button type="button" onClick={() => setShowAllKw((s) => !s)} className="h-8 px-2 text-xs text-gold-2 hover:underline">
            {showAllKw ? 'weniger' : `+${KEYWORD_OPTIONS.length - 12} mehr`}
          </button>
        </div>
      </Section>

      <Section title="Commander">
        <div className="-my-1">
          <Toggle checked={filters.commanderLegal} onChange={(v) => onChange({ commanderLegal: v })} label="Legal in Commander" />
          <Toggle checked={filters.isCommander} onChange={(v) => onChange({ isCommander: v })} label="Kann Commander sein" />
          <Toggle checked={filters.gameChanger} onChange={(v) => onChange({ gameChanger: v })} label="Game Changer" description="Karten von der offiziellen Game-Changer-Liste" />
        </div>
      </Section>

      <Section title="Preis (€)" defaultOpen={!embedded || !!(filters.priceMin || filters.priceMax)}>
        <div className="flex items-center gap-2">
          <TextInput inputMode="decimal" className="!h-10" placeholder="von" value={filters.priceMin} onChange={(e) => onChange({ priceMin: e.target.value })} />
          <span className="text-muted">–</span>
          <TextInput inputMode="decimal" className="!h-10" placeholder="bis" value={filters.priceMax} onChange={(e) => onChange({ priceMax: e.target.value })} />
        </div>
      </Section>

      <Section title="Illustrator" defaultOpen={!embedded || !!filters.artist}>
        <TextInput className="!h-10" placeholder="z. B. Rebecca Guay" value={filters.artist} onChange={(e) => onChange({ artist: e.target.value })} />
      </Section>

      <Section title="Anzeige">
        <Segmented
          size="sm"
          className="w-full"
          layoutId={`unique-${embedded ? 'e' : 'p'}`}
          value={filters.unique}
          onChange={(v) => onChange({ unique: v })}
          options={[
            { value: 'cards', label: 'Karten' },
            { value: 'art', label: 'Artworks' },
            { value: 'prints', label: 'Alle Drucke' },
          ]}
        />
      </Section>
    </div>
  )
}

/**
 * `fill`: Liste ohne eigene Höhenbegrenzung – sie wächst mit dem umgebenden Panel (Sheet, Seite).
 * `stickyTabs`: die Tabs bleiben beim Scrollen oben (für Sheets). Ohne `fill` bekommt die Liste
 * eine bildschirmabhängige Maximalhöhe.
 */
export function FranchisePicker({
  value,
  onChange,
  fill = false,
  stickyTabs = false,
  columns = 1,
}: {
  value: string
  onChange: (v: string) => void
  fill?: boolean
  stickyTabs?: boolean
  columns?: 1 | 3
}) {
  type Kind = 'universes-beyond' | 'secret-lair' | 'plane'
  const kindOf = (f: Franchise): Kind => (isSecretLairOnly(f) ? 'secret-lair' : f.kind)
  const [kind, setKind] = useState<Kind>(() => {
    const f = FRANCHISES.find((x) => x.id === value)
    return f ? kindOf(f) : 'universes-beyond'
  })
  const list = FRANCHISES.filter((f) => kindOf(f) === kind)
  return (
    <div>
      <div className={clsx(stickyTabs && 'sticky top-0 z-10 -mx-1 bg-surface/95 px-1 pt-1 backdrop-blur')}>
        <Segmented
          size="sm"
          className="mb-2 w-full"
          value={kind}
          onChange={setKind}
          layoutId={`franchise-kind-${value || 'x'}`}
          options={[
            { value: 'universes-beyond', label: 'Universes Beyond' },
            { value: 'secret-lair', label: 'Secret Lair' },
            { value: 'plane', label: 'Magic-Welten' },
          ]}
        />
      </div>
      <div className={clsx('grid gap-1', columns === 3 ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1', !fill && 'max-h-[min(70dvh,40rem)] overflow-y-auto pr-1')}>
        {list.map((f) => {
          const on = f.id === value
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onChange(on ? '' : f.id)}
              className={clsx('flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition', on ? 'bg-gold/12 text-gold-2 ring-1 ring-gold/40' : 'hover:bg-white/5')}
            >
              <SetIcon code={f.icon} rarity={on ? 'mythic' : 'common'} size={18} />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-[11px] text-muted">{franchiseScope(f)}</span>
              {on && <Check size={14} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SetMultiSelect({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('')
  const { data: sets, loading } = useAsync(() => getSets(), [])
  const list = useMemo(() => {
    const all = (sets ?? []).filter((s) => !s.digital && MAIN_SET_TYPES.has(s.set_type) && s.card_count > 0)
    const ql = q.trim().toLowerCase()
    return ql ? all.filter((s) => s.name.toLowerCase().includes(ql) || s.code.includes(ql)) : all
  }, [sets, q])
  const byCode = useMemo(() => new Map((sets ?? []).map((s) => [s.code, s])), [sets])
  return (
    <div>
      {value.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((c) => (
            <button key={c} type="button" onClick={() => onChange(value.filter((x) => x !== c))} className="flex h-7 items-center gap-1.5 rounded-full bg-gold/12 pl-2 pr-1.5 text-xs text-gold-2 ring-1 ring-gold/40">
              <SetIcon code={c} rarity="rare" size={13} />
              {byCode.get(c)?.name ?? c.toUpperCase()}
              <X size={12} />
            </button>
          ))}
        </div>
      )}
      <label className="relative flex items-center">
        <SearchIcon size={14} className="pointer-events-none absolute left-3 text-muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Set suchen…"
          className="h-10 w-full rounded-xl bg-surface-2 pl-8 pr-3 text-[16px] ring-1 ring-line outline-none focus:ring-gold/50 md:text-sm"
        />
      </label>
      <div className="mt-1.5 max-h-[min(70dvh,40rem)] overflow-y-auto pr-1">
        {loading && <div className="py-3 text-center text-xs text-muted">Sets werden geladen…</div>}
        {list.slice(0, 200).map((s) => {
          const on = value.includes(s.code)
          return (
            <button
              key={s.code}
              type="button"
              onClick={() => onChange(on ? value.filter((x) => x !== s.code) : [...value, s.code])}
              className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition', on ? 'bg-gold/10 text-gold-2' : 'hover:bg-white/5')}
            >
              <SetIcon code={s.code} src={s.icon_svg_uri} rarity={on ? 'mythic' : 'common'} size={18} />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="text-[11px] tabular-nums text-muted">{s.released_at?.slice(0, 4)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
