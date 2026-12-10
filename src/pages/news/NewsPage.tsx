/**
 * /news – Commander-focused news (curated src/data/news.json, updated via the update-news skill),
 * upcoming sets, the live Commander banlist (Scryfall `banned:commander`), Game Changers and
 * banlist history. Everything as images, everything linked to its source.
 */
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { Ban, CalendarClock, Crown, ExternalLink, Gem, Newspaper, ShieldAlert } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Chip, Segmented, SectionHeader } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { SetIcon } from '@/components/cards/SetIcon'
import { CardTile } from '@/components/cards/CardTile'
import { useAsync } from '@/hooks/useAsync'
import { searchCards, searchMore, type ScryfallCard } from '@/lib/scryfall'
import { formatDate, isFuture, relativeDays } from '@/lib/dates'
import { listVariants } from '@/components/ui/motion'
import news from '@/data/news.json'

type Category = 'set' | 'banlist' | 'commander' | 'event' | 'product' | 'rules' | 'other'
export const NEWS_CATEGORIES: { value: Category | 'all'; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'commander', label: 'Commander' },
  { value: 'set', label: 'Sets' },
  { value: 'banlist', label: 'Bannliste' },
  { value: 'product', label: 'Produkte' },
  { value: 'event', label: 'Events' },
  { value: 'rules', label: 'Regeln' },
  { value: 'other', label: 'Sonstiges' },
]
const CAT_LABEL = Object.fromEntries(NEWS_CATEGORIES.map((c) => [c.value, c.label])) as Record<string, string>
const CAT_COLOR: Record<string, string> = {
  set: 'bg-info/15 text-info ring-info/30',
  banlist: 'bg-danger/15 text-danger ring-danger/30',
  commander: 'bg-gold/15 text-gold-2 ring-gold/30',
  event: 'bg-success/15 text-success ring-success/30',
  product: 'bg-surface-3 text-ink-2 ring-line-strong',
  rules: 'bg-surface-3 text-ink-2 ring-line-strong',
  other: 'bg-surface-3 text-ink-2 ring-line-strong',
}

export interface NewsItem {
  id: string
  title: string
  summary: string
  date: string
  category: Category
  setCode?: string
  source: string
  url: string
}
export const NEWS = news.news as NewsItem[]

type Tab = 'news' | 'bans' | 'gc'

export default function NewsPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'news'
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }
  return (
    <Page>
      <PageTitle
        eyebrow="Commander-News"
        title="News"
        subtitle={
          <>
            Neue Sets, Bannlisten-Updates und alles, was für Commander zählt.{' '}
            <span className="whitespace-nowrap text-ink-2">Stand: {formatDate(news.updatedAt, 'long')}</span>
          </>
        }
      />
      <Segmented<Tab>
        className="mb-6"
        value={tab}
        onChange={(v) => set('tab', v === 'news' ? null : v)}
        layoutId="news-tab"
        options={[
          { value: 'news', label: 'Neuigkeiten', icon: <Newspaper size={15} className="shrink-0" /> },
          { value: 'bans', label: 'Bannliste', icon: <Ban size={15} className="shrink-0" /> },
          { value: 'gc', label: 'Game Changers', icon: <Gem size={15} className="shrink-0" /> },
        ]}
      />
      {tab === 'news' && <NewsTab cat={(params.get('cat') as Category) || 'all'} setCat={(c) => set('cat', c === 'all' ? null : c)} />}
      {tab === 'bans' && <BansTab />}
      {tab === 'gc' && <GameChangersTab />}
    </Page>
  )
}

function NewsTab({ cat, setCat }: { cat: Category | 'all'; setCat: (c: Category | 'all') => void }) {
  const items = useMemo(() => [...NEWS].sort((a, b) => b.date.localeCompare(a.date)).filter((n) => cat === 'all' || n.category === cat), [cat])
  const counts = useMemo(() => NEWS.reduce<Record<string, number>>((m, n) => ((m[n.category] = (m[n.category] ?? 0) + 1), m), {}), [])
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <div className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          {NEWS_CATEGORIES.filter((c) => c.value === 'all' || counts[c.value]).map((c) => (
            <Chip key={c.value} active={cat === c.value} onClick={() => setCat(c.value)}>
              {c.label}
              {c.value !== 'all' && <span className="text-xs opacity-60">{counts[c.value]}</span>}
            </Chip>
          ))}
        </div>
        <motion.div key={cat} variants={listVariants} initial="hidden" animate="show" className="space-y-3">
          {items.map((n) => (
            <NewsCard key={n.id} n={n} />
          ))}
        </motion.div>
        <p className="mt-6 text-xs text-muted">
          Die News werden recherchiert und mit Quelle verlinkt. Live-Daten (Bannliste, Game Changers, Sets) kommen direkt von Scryfall.
        </p>
      </div>
      <aside className="space-y-6">
        <UpcomingList />
        <BanTeaser />
      </aside>
    </div>
  )
}

export function NewsCard({ n, compact = false }: { n: NewsItem; compact?: boolean }) {
  return (
    <motion.a
      variants={{ hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0 } }}
      href={n.url}
      target="_blank"
      rel="noreferrer"
      className="group flex gap-4 rounded-2xl border border-line bg-surface p-4 transition hover:border-line-strong hover:bg-surface-2"
    >
      {n.setCode && !compact && (
        <div className="hidden h-14 w-14 shrink-0 place-items-center rounded-xl bg-surface-3 ring-1 ring-line sm:grid">
          <SetIcon code={n.setCode} rarity="rare" size={30} />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded-full px-2 py-0.5 font-medium ring-1 ${CAT_COLOR[n.category] ?? CAT_COLOR.other}`}>{CAT_LABEL[n.category] ?? n.category}</span>
          <span className="text-muted">{formatDate(n.date, 'long')}</span>
        </div>
        <h3 className="text-[15px] font-semibold leading-snug group-hover:text-gold-2 md:text-base">{n.title}</h3>
        <p className={`mt-1 text-sm leading-relaxed text-ink-2 ${compact ? 'line-clamp-2' : 'line-clamp-4'}`}>{n.summary}</p>
        <div className="mt-2 flex items-center gap-1 text-xs text-muted">
          {n.source} <ExternalLink size={11} />
        </div>
      </div>
    </motion.a>
  )
}

export function UpcomingList({ limit = 6 }: { limit?: number }) {
  const list = news.upcoming.filter((u) => isFuture(u.releaseDate)).slice(0, limit)
  if (!list.length) return null
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <SectionHeader title="Kommende Sets" icon={<CalendarClock size={17} className="text-gold" />} action={<Link to="/sets" className="text-sm text-gold hover:underline">Alle Sets</Link>} className="mb-3" />
      <div className="space-y-1">
        {list.map((u, i) => {
          const inner = (
            <>
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-surface-3 ring-1 ring-line">{u.code ? <SetIcon code={u.code} rarity="rare" size={22} /> : <CalendarClock size={18} className="text-muted" />}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{u.name}</div>
                <div className="text-xs text-muted">
                  {formatDate(u.releaseDate)} · <span className="text-gold-2">{relativeDays(u.releaseDate)}</span>
                  {u.hasCommanderDecks && (
                    <span className="ml-1.5 inline-flex items-center gap-0.5">
                      <Crown size={10} /> Decks
                    </span>
                  )}
                </div>
              </div>
            </>
          )
          const cls = 'flex items-center gap-3 rounded-xl p-2 transition hover:bg-white/5'
          return u.code ? (
            <Link key={i} to={`/sets/${u.code}`} className={cls}>
              {inner}
            </Link>
          ) : (
            <a key={i} href={u.url} target="_blank" rel="noreferrer" className={cls}>
              {inner}
            </a>
          )
        })}
      </div>
    </section>
  )
}

function BanTeaser() {
  const last = news.banlist.changes[0]
  if (!last) return null
  return (
    <section className="rounded-2xl border border-danger/25 bg-danger/5 p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <ShieldAlert size={16} className="text-danger" /> Letzte Bannlisten-Ankündigung
      </div>
      <div className="text-xs text-muted">{formatDate(last.date, 'long')}</div>
      <p className="mt-1 text-sm text-ink-2">{last.summary}</p>
      <Link to="/news?tab=bans" className="mt-2 inline-block text-sm text-gold hover:underline">
        Komplette Bannliste ansehen
      </Link>
    </section>
  )
}

async function allCards(q: string, order: 'name' | 'edhrec' = 'name') {
  let res = await searchCards(q, { order })
  const out: ScryfallCard[] = [...res.data]
  let guard = 0
  while (res.has_more && res.next_page && guard++ < 5) {
    res = await searchMore(res.next_page)
    out.push(...res.data)
  }
  return out
}

function BansTab() {
  const q = useAsync(() => allCards('banned:commander'), [])
  return (
    <div className="space-y-10">
      <section>
        <SectionHeader title="Verlauf" subtitle="Die letzten Commander-Bannlisten-Ankündigungen" className="mb-3" />
        <ol className="relative space-y-3 border-l border-line pl-5">
          {news.banlist.changes.map((c) => (
            <li key={c.date} className="relative">
              <span className="absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full bg-danger ring-4 ring-bg" />
              <div className="text-xs font-medium text-muted">{formatDate(c.date, 'long')}</div>
              <p className="mt-0.5 max-w-3xl text-sm text-ink-2">{c.summary}</p>
              <a href={c.url} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 text-xs text-gold hover:underline">
                Quelle <ExternalLink size={11} />
              </a>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <SectionHeader
          title="Gebannt in Commander"
          subtitle={q.data ? `${q.data.length} Karten – live von Scryfall` : 'Live von Scryfall'}
          icon={<Ban size={18} className="text-danger" />}
          action={
            <a href="https://magic.wizards.com/en/banned-restricted-list" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-gold hover:underline">
              Offizielle Liste <ExternalLink size={12} />
            </a>
          }
          className="mb-4"
        />
        <CardList q={q} />
      </section>
    </div>
  )
}

function GameChangersTab() {
  const q = useAsync(() => allCards('is:gamechanger', 'edhrec'), [])
  const jsonCount = news.banlist.gameChangers.length
  return (
    <section>
      <SectionHeader
        title="Game Changers"
        subtitle={`Karten, die das Spiel stark beschleunigen. In Bracket 1–2 nicht erlaubt, in Bracket 3 höchstens drei. ${q.data ? `${q.data.length} Karten live von Scryfall` : ''}${q.data && q.data.length !== jsonCount ? ` (Recherche-Stand: ${jsonCount})` : ''}`}
        icon={<Gem size={18} className="text-gold" />}
        action={
          <a href={news.banlist.gameChangersSource} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm text-gold hover:underline">
            Quelle <ExternalLink size={12} />
          </a>
        }
        className="mb-4"
      />
      <CardList q={q} />
    </section>
  )
}

function CardList({ q }: { q: { data?: ScryfallCard[]; error?: Error; loading: boolean; reload: () => void } }) {
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />
  if (!q.data)
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:gap-4">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
        ))}
      </div>
    )
  return (
    <motion.div variants={listVariants} initial="hidden" animate="show" className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:gap-4">
      {q.data.map((c, i) => (
        <CardTile key={c.id} card={c} index={i} />
      ))}
    </motion.div>
  )
}
