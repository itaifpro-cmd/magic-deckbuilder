/**
 * /sets – all released and upcoming sets. Scryfall's set list (which already contains announced
 * sets with future dates) plus the announcements from news.json that Scryfall doesn't know yet.
 * Grouping by year / franchise / set type, type filter, search.
 */
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { CalendarClock, Crown, ExternalLink, Layers3 } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Chip, SearchInput, Segmented, Toggle } from '@/components/ui/controls'
import { Carousel } from '@/components/ui/Carousel'
import { ErrorState } from '@/components/ui/ErrorState'
import { SetIcon } from '@/components/cards/SetIcon'
import { useAsync } from '@/hooks/useAsync'
import { getSets, type ScryfallSet } from '@/lib/scryfall'
import { FRANCHISES, franchiseForSet, type Franchise } from '@/lib/franchises'
import { formatDate, isFuture, relativeDays } from '@/lib/dates'
import news from '@/data/news.json'

export const SET_TYPE_LABEL: Record<string, string> = {
  expansion: 'Erweiterung',
  core: 'Grundset',
  commander: 'Commander',
  masters: 'Masters & Remaster',
  draft_innovation: 'Draft-Innovation',
  eternal: 'Eternal',
  funny: 'Un-Sets & Funny',
  box: 'Box-Sets & Secret Lair',
  spellbook: 'Signature Spellbook',
  masterpiece: 'Masterpiece',
  starter: 'Einsteiger',
  duel_deck: 'Duel Decks',
  from_the_vault: 'From the Vault',
  premium_deck: 'Premium Deck',
  arsenal: 'Arsenal',
  planechase: 'Planechase',
  archenemy: 'Archenemy',
  alchemy: 'Alchemy (digital)',
  promo: 'Promos',
  token: 'Token',
  memorabilia: 'Memorabilia & Art Series',
  minigame: 'Minigame',
  treasure_chest: 'Treasure Chest',
  vanguard: 'Vanguard',
}
const TYPE_ORDER = Object.keys(SET_TYPE_LABEL)

type GroupBy = 'year' | 'franchise' | 'type'
type TypeFilter = 'all' | 'main' | 'commander' | 'masters' | 'special'
const TYPE_FILTERS: { value: TypeFilter; label: string; types?: string[] }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'main', label: 'Haupt-Sets', types: ['expansion', 'core'] },
  { value: 'commander', label: 'Commander', types: ['commander'] },
  { value: 'masters', label: 'Masters', types: ['masters', 'eternal'] },
  { value: 'special', label: 'Spezial', types: ['draft_innovation', 'funny', 'box', 'spellbook', 'masterpiece', 'starter', 'duel_deck', 'from_the_vault', 'premium_deck', 'arsenal', 'planechase', 'archenemy'] },
]
const HIDDEN_BY_DEFAULT = new Set(['token', 'promo', 'memorabilia', 'minigame', 'alchemy', 'vanguard', 'treasure_chest'])

interface Announced {
  name: string
  code: string
  releaseDate: string
  description: string
  hasCommanderDecks: boolean
  url: string
}

export default function SetsPage() {
  const [params, setParams] = useSearchParams()
  const group = (params.get('g') as GroupBy) || 'year'
  const type = (params.get('t') as TypeFilter) || 'all'
  const q = params.get('q') ?? ''
  const showAll = params.get('all') === '1'
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  const { data: sets, error, loading, reload } = useAsync(() => getSets(), [])

  const filtered = useMemo(() => {
    if (!sets) return []
    const tf = TYPE_FILTERS.find((t) => t.value === type)
    const needle = q.trim().toLowerCase()
    return sets.filter((s) => {
      if (!showAll && (s.digital || HIDDEN_BY_DEFAULT.has(s.set_type))) return false
      if (tf?.types && !tf.types.includes(s.set_type)) return false
      if (needle && !s.name.toLowerCase().includes(needle) && s.code !== needle) return false
      return true
    })
  }, [sets, type, q, showAll])

  const groups = useMemo(() => groupSets(filtered, group), [filtered, group])

  const upcoming = useMemo(() => {
    const out: { set?: ScryfallSet; info?: Announced; date: string; name: string; code: string }[] = []
    const scry = (sets ?? []).filter((s) => isFuture(s.released_at) && !s.digital && (s.set_type === 'expansion' || s.set_type === 'core' || s.set_type === 'masters' || s.set_type === 'draft_innovation'))
    const infos = news.upcoming as Announced[]
    for (const s of scry) out.push({ set: s, info: infos.find((i) => i.code && i.code === s.code), date: s.released_at!, name: s.name, code: s.code })
    for (const i of infos) if (!i.code || !scry.some((s) => s.code === i.code)) if (isFuture(i.releaseDate)) out.push({ info: i, date: i.releaseDate, name: i.name, code: i.code })
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }, [sets])

  return (
    <Page>
      <PageTitle
        eyebrow="Set-Übersicht"
        title="Sets"
        subtitle="Alle erschienenen und angekündigten Magic-Sets – nach Jahr, Franchise oder Set-Typ. Tippe ein Set an, um seine Karten und Commander zu sehen."
      />

      {upcoming.length > 0 && !q && (
        <section className="mb-10">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
            <CalendarClock size={15} className="text-gold" /> Demnächst
          </div>
          <Carousel itemClassName="w-[82%] sm:w-[340px]">
            {upcoming.map((u, i) => (
              <UpcomingTile key={`${u.code}-${u.date}-${i}`} {...u} />
            ))}
          </Carousel>
        </section>
      )}

      <div className="sticky top-[64px] z-10 -mx-4 mb-6 flex flex-wrap items-center gap-2 bg-bg/85 px-4 py-3 backdrop-blur md:static md:mx-0 md:bg-transparent md:px-0 md:py-0 md:backdrop-blur-none">
        <SearchInput
          wrapperClassName="w-full sm:w-64"
          value={q}
          onChange={(e) => set('q', e.target.value || null)}
          onClear={() => set('q', null)}
          placeholder="Set suchen (Name oder Code)"
          aria-label="Set suchen"
        />
        <Segmented<GroupBy>
          value={group}
          onChange={(v) => set('g', v === 'year' ? null : v)}
          layoutId="sets-group"
          options={[
            { value: 'year', label: 'Jahr' },
            { value: 'franchise', label: 'Franchise' },
            { value: 'type', label: 'Typ' },
          ]}
        />
        <div className="no-scrollbar -mx-4 flex w-[calc(100%+2rem)] gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:w-auto sm:px-0">
          {TYPE_FILTERS.map((t) => (
            <Chip key={t.value} active={type === t.value} onClick={() => set('t', t.value === 'all' ? null : t.value)}>
              {t.label}
            </Chip>
          ))}
        </div>
        <div className="ml-auto hidden lg:block">
          <Toggle checked={showAll} onChange={(v) => set('all', v ? '1' : null)} label="Token, Promos & Digital" />
        </div>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading || !sets ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 16 }, (_, i) => (
            <div key={i} className="skeleton h-[84px] rounded-2xl" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-muted">Kein Set gefunden.</div>
      ) : (
        <div className="space-y-10">
          {groups.map((g) => (
            <section key={g.key} className="[contain-intrinsic-size:auto_480px] [content-visibility:auto]">
              <div className="mb-3 flex items-center gap-2.5">
                {g.icon && <SetIcon code={g.icon} rarity="mythic" size={22} />}
                <h2 className="text-lg font-semibold tracking-tight">{g.label}</h2>
                <span className="text-sm text-muted">{g.sets.length}</span>
                {g.franchise && (
                  <span className="ml-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-muted ring-1 ring-line">
                    {g.franchise.kind === 'universes-beyond' ? 'Universes Beyond' : 'Magic-Welt'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {g.sets.map((s, i) => (
                  <SetTile key={s.code} set={s} index={i} showFranchise={group !== 'franchise'} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      <p className="mt-10 text-xs text-muted">
        Quelle: Scryfall (Set-Liste inkl. angekündigter Sets) und eigene Recherche (Stand {formatDate(news.updatedAt, 'long')}).{' '}
        <button className="underline underline-offset-2 hover:text-ink lg:hidden" onClick={() => set('all', showAll ? null : '1')}>
          {showAll ? 'Token & Promos ausblenden' : 'Token, Promos & Digital einblenden'}
        </button>
      </p>
    </Page>
  )
}

interface SetGroup {
  key: string
  label: string
  sets: ScryfallSet[]
  icon?: string
  franchise?: Franchise
}

function groupSets(sets: ScryfallSet[], by: GroupBy): SetGroup[] {
  const sorted = [...sets].sort((a, b) => (b.released_at ?? '').localeCompare(a.released_at ?? ''))
  const map = new Map<string, SetGroup>()
  const add = (key: string, make: () => Omit<SetGroup, 'sets' | 'key'>, s: ScryfallSet) => {
    let g = map.get(key)
    if (!g) map.set(key, (g = { key, sets: [], ...make() }))
    g.sets.push(s)
  }
  for (const s of sorted) {
    if (by === 'year') {
      const y = s.released_at?.slice(0, 4) ?? 'Ohne Datum'
      add(y, () => ({ label: y }), s)
    } else if (by === 'type') {
      add(s.set_type, () => ({ label: SET_TYPE_LABEL[s.set_type] ?? s.set_type }), s)
    } else {
      const f = franchiseForSet(s.code, s.parent_set_code)
      if (f) add(f.id, () => ({ label: f.name, icon: f.icon, franchise: f }), s)
      else add('_other', () => ({ label: 'Weitere Sets' }), s)
    }
  }
  const groups = [...map.values()]
  if (by === 'type') groups.sort((a, b) => TYPE_ORDER.indexOf(a.key) - TYPE_ORDER.indexOf(b.key))
  if (by === 'franchise') {
    // Universes Beyond first, then planes (each by most recent release), "other" last
    const rank = (g: SetGroup) => (g.key === '_other' ? 2 : g.franchise?.kind === 'universes-beyond' ? 0 : 1)
    groups.sort((a, b) => rank(a) - rank(b) || (b.sets[0]?.released_at ?? '').localeCompare(a.sets[0]?.released_at ?? '') || FRANCHISES.indexOf(a.franchise!) - FRANCHISES.indexOf(b.franchise!))
  }
  return groups
}

function SetTile({ set, index, showFranchise }: { set: ScryfallSet; index: number; showFranchise: boolean }) {
  const f = showFranchise ? franchiseForSet(set.code, set.parent_set_code) : undefined
  const future = isFuture(set.released_at)
  return (
    <motion.div initial={index < 24 ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: Math.min(index, 12) * 0.015 }}>
      <Link
        to={`/sets/${set.code}`}
        className="group flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 transition hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface-2"
      >
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-surface-3 to-surface-2 ring-1 ring-line transition group-hover:ring-gold/40">
          <SetIcon code={set.code} src={set.icon_svg_uri} rarity={future ? 'rare' : 'common'} size={32} title={set.name} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium leading-snug" title={set.name}>
            {set.name}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
            <span className="font-mono uppercase text-ink-2">{set.code}</span>
            <span>·</span>
            <span>{formatDate(set.released_at)}</span>
            {set.card_count > 0 && (
              <>
                <span>·</span>
                <span>{set.card_count} Karten</span>
              </>
            )}
          </div>
          {(f || future || set.set_type === 'commander') && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {future && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold text-gold-2 ring-1 ring-gold/30">Demnächst</span>}
              {set.set_type === 'commander' && (
                <span className="flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-ink-2 ring-1 ring-line">
                  <Crown size={10} /> Commander
                </span>
              )}
              {f && <span className="truncate rounded-full bg-surface-2 px-2 py-0.5 text-[10px] text-ink-2 ring-1 ring-line">{f.name}</span>}
            </div>
          )}
        </div>
      </Link>
    </motion.div>
  )
}

function UpcomingTile({ set, info, date, name, code }: { set?: ScryfallSet; info?: Announced; date: string; name: string; code: string }) {
  const body = (
    <div className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-surface-2 via-surface to-surface p-4 transition hover:border-gold/40">
      <div className="pointer-events-none absolute -right-6 -top-6 opacity-[0.07]">{code ? <SetIcon code={code} src={set?.icon_svg_uri} rarity="common" size={150} /> : <Layers3 size={150} />}</div>
      <div className="flex items-center gap-3">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-surface-3 ring-1 ring-gold/30">
          {code ? <SetIcon code={code} src={set?.icon_svg_uri} rarity="rare" size={32} /> : <Layers3 size={26} className="text-gold" />}
        </div>
        <div className="min-w-0">
          <div className="line-clamp-2 font-semibold leading-snug">{name}</div>
          <div className="mt-0.5 text-xs text-muted">
            {formatDate(date, 'long')} · <span className="text-gold-2">{relativeDays(date)}</span>
          </div>
        </div>
      </div>
      {info?.description && <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-ink-2">{info.description}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-[11px]">
        {code && <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono uppercase text-ink-2 ring-1 ring-line">{code}</span>}
        {(info?.hasCommanderDecks || set?.set_type === 'commander') && (
          <span className="flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-ink-2 ring-1 ring-line">
            <Crown size={10} /> Commander-Decks
          </span>
        )}
        {set ? (
          <span className="rounded-full bg-gold/15 px-2 py-0.5 text-gold-2 ring-1 ring-gold/30">{set.card_count} Karten gespoilert</span>
        ) : (
          <span className="flex items-center gap-1 text-muted">
            <ExternalLink size={11} /> Ankündigung
          </span>
        )}
      </div>
    </div>
  )
  return set ? (
    <Link to={`/sets/${set.code}`} className={clsx('block h-full')}>
      {body}
    </Link>
  ) : (
    <a href={info?.url} target="_blank" rel="noreferrer" className="block h-full">
      {body}
    </a>
  )
}
