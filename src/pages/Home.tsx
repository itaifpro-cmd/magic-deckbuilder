/**
 * Start page – deckbuilder first: import / continue a deck, then discovery (Für dich, top commanders),
 * then what's new (upcoming sets, news).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { ArrowRight, CalendarClock, Compass, Crown, Layers, Newspaper, Package, Plus, Printer, Search, Sparkles, Swords, Upload, Wand2, Library, Images, Play } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { ForgeHero } from '@/components/illustrations/ForgeHero'
import { Carousel } from '@/components/ui/Carousel'
import { SectionHeader } from '@/components/ui/controls'
import { ColorBar, ColorPips } from '@/components/cards/ColorPips'
import { listVariants } from '@/components/ui/motion'
import { useAsync } from '@/hooks/useAsync'
import { deckColorIdentity, deckCount, useDecks, type Deck } from '@/store/decks'
import { usePlayers } from '@/store/players'
import { useGames } from '@/store/games'
import { edhrecSlug, getTopCommanders, type Timeframe } from '@/lib/edhrec'
import { cardsUrl } from '@/lib/searchQuery'
import { ForYou } from '@/pages/discover/ForYou'
import { ListCardTile, formatDecks } from '@/pages/discover/shared'
import { FeaturedNews, NEWS, NewsCard, PreconTeaser, UpcomingList } from '@/pages/news/NewsPage'
import { SetBanner } from '@/components/illustrations/SetArt'
import { formatDate, isFuture } from '@/lib/dates'
import news from '@/data/news.json'

export default function Home() {
  const decks = useDecks((s) => s.decks)
  const recent = useMemo(() => [...decks].sort((a, b) => b.updatedAt - a.updatedAt), [decks])
  const hasCommanderDecks = decks.some((d) => d.commanders.length)

  return (
    <Page className="space-y-10 md:space-y-14">
      <Hero lastDeck={recent[0]} />
      <QuickActions lastDeck={recent[0]} />
      <ContinueGame />
      {recent.length > 0 ? <RecentDecks decks={recent} /> : <HowItWorks />}
      {hasCommanderDecks && (
        <section>
          <SectionHeader
            title="Für dich"
            subtitle="Vorschläge aus deinen gespeicherten Decks – ohne Konto"
            icon={<Sparkles size={18} className="text-gold" />}
            action={
              <Link to="/discover?tab=foryou" className="flex items-center gap-1 text-sm text-gold hover:underline">
                Mehr <ArrowRight size={14} />
              </Link>
            }
            className="mb-4"
          />
          <ForYou compact />
        </section>
      )}
      <TopCommanders />
      <WhatsNew />
    </Page>
  )
}

// ------------------------------------------------------------------ hero

function Hero({ lastDeck }: { lastDeck?: Deck }) {
  const lead = useMemo(() => [...NEWS].sort((a, b) => b.date.localeCompare(a.date))[0], [])
  const next = useMemo(() => news.upcoming.filter((u) => isFuture(u.releaseDate))[0], [])
  return (
    <section className="grid gap-3 md:gap-4 lg:grid-cols-[minmax(0,1fr)_340px]" aria-label="Aktuell">
      {lead && <FeaturedNews n={lead} />}
      <div className="grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-1">
        {next && <NextSetTile set={next} />}
        <DeckTileCta deck={lastDeck} />
      </div>
    </section>
  )
}

function NextSetTile({ set }: { set: (typeof news.upcoming)[number] }) {
  const days = Math.max(0, Math.ceil((new Date(`${set.releaseDate}T00:00:00`).getTime() - Date.now()) / 86_400_000))
  const body = (
    <>
      {set.code ? (
        <div className="absolute inset-0">
          <SetBanner code={set.code} className="h-full w-full" imgClassName="transition duration-500 group-hover:scale-[1.04]" icon={false} gradient="from-black/90 via-black/50 to-black/10" />
        </div>
      ) : (
        <div className="absolute inset-0 bg-surface-2" />
      )}
      <div className="relative flex h-full flex-col justify-end p-4">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-white/75">
          <CalendarClock size={13} /> Nächstes Set · {formatDate(set.releaseDate, 'long')}
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 text-lg font-semibold leading-tight text-white">{set.name}</div>
          <div className="shrink-0 rounded-xl bg-black/55 px-2.5 py-1 text-center ring-1 ring-white/15 backdrop-blur">
            <div className="text-xl font-bold leading-none text-gold-2">{days}</div>
            <div className="text-[10px] uppercase tracking-wide text-white/70">{days === 1 ? 'Tag' : 'Tage'}</div>
          </div>
        </div>
        {set.hasCommanderDecks && (
          <div className="mt-1.5 flex items-center gap-1 text-xs text-white/75">
            <Crown size={12} /> mit Commander-Decks
          </div>
        )}
      </div>
    </>
  )
  const cls = 'group relative block min-h-[150px] overflow-hidden rounded-2xl border border-line'
  return set.code ? (
    <Link to={`/sets/${set.code}`} className={cls}>
      {body}
    </Link>
  ) : (
    <a href={set.url} target="_blank" rel="noreferrer" className={cls}>
      {body}
    </a>
  )
}

function DeckTileCta({ deck }: { deck?: Deck }) {
  if (!deck)
    return (
      <div className="flex min-h-[150px] flex-col justify-between rounded-2xl border border-line bg-surface p-4">
        <div>
          <div className="text-sm font-semibold">Dein erstes Deck</div>
          <p className="mt-0.5 text-xs text-muted">Liste aus Moxfield & Co. einfügen oder selbst bauen.</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/decks?import=1" className="inline-flex h-10 grow items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold px-3 text-sm font-semibold text-on-gold">
            <Upload size={16} /> Importieren
          </Link>
          <Link to="/decks?new=1" className="inline-flex h-10 grow items-center justify-center gap-2 rounded-xl bg-surface-3 px-3 text-sm font-medium ring-1 ring-white/8 hover:bg-[#2a3142]">
            <Plus size={16} /> Neues Deck
          </Link>
        </div>
      </div>
    )
  const art = deck.coverArt ?? deck.commanders[0]?.art
  return (
    <Link to={`/decks/${deck.id}`} className="group relative block min-h-[150px] overflow-hidden rounded-2xl border border-line bg-surface">
      {art && <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />}
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-black/10" />
      <div className="relative flex h-full flex-col justify-end p-4">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-white/75">
          <Layers size={13} /> Weiterbauen
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold leading-tight text-white">{deck.name}</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-white/75">
              <ColorPips colors={deckColorIdentity(deck)} size={13} />
              {deckCount(deck)}/100
            </div>
          </div>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold text-on-gold transition group-hover:translate-x-0.5">
            <ArrowRight size={17} />
          </span>
        </div>
      </div>
    </Link>
  )
}

// ------------------------------------------------------------------ quick actions

function QuickActions({ lastDeck }: { lastDeck?: Deck }) {
  const items: { to: string; icon: ReactNode; title: string; short: string; text: string; tone: string }[] = [
    { to: '/cards', icon: <Search size={20} />, title: 'Karten suchen', short: 'Karten', text: 'Volltext, Filter, alle Drucke', tone: 'text-info' },
    { to: '/discover', icon: <Compass size={20} />, title: 'Commander entdecken', short: 'Entdecken', text: 'Top-Listen & Decklisten', tone: 'text-gold' },
    { to: '/advisor', icon: <Wand2 size={20} />, title: 'KI-Berater', short: 'KI-Berater', text: 'Commander nach Spielstil', tone: 'text-[#c4a7ff]' },
    {
      to: lastDeck ? `/decks/${lastDeck.id}/print` : '/decks',
      icon: <Printer size={20} />,
      title: 'Druckdatei',
      short: 'Drucken',
      text: lastDeck ? `„${lastDeck.name}“ drucken` : 'Proxies als PDF/PNG',
      tone: 'text-success',
    },
    { to: '/precons', icon: <Package size={20} />, title: 'Precons', short: 'Precons', text: 'Fertige Commander-Decks', tone: 'text-[#7fd4ff]' },
    { to: '/sets', icon: <Library size={20} />, title: 'Sets', short: 'Sets', text: 'Erschienen & demnächst', tone: 'text-[#ff9b7a]' },
    { to: '/news', icon: <Newspaper size={20} />, title: 'News', short: 'News', text: 'Bannliste & Neuheiten', tone: 'text-[#e6e1d3]' },
    { to: '/play', icon: <Swords size={20} />, title: 'Spielen', short: 'Spielen', text: 'Commander gegen die KI', tone: 'text-[#ff7ab6]' },
  ]
  return (
    <motion.nav variants={listVariants} initial="hidden" animate="show" className="grid grid-cols-4 gap-2 sm:gap-2.5" aria-label="Schnellzugriff">
      {items.map((it) => (
        <motion.div key={it.title} variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }}>
          <Link
            to={it.to}
            className="group flex h-full flex-col items-center gap-2 rounded-2xl border border-line bg-surface px-1.5 py-3 text-center transition hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface-2 sm:flex-row sm:gap-3 sm:p-3.5 sm:text-left"
          >
            <span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-3 ring-1 ring-line transition group-hover:scale-105', it.tone)}>{it.icon}</span>
            <span className="w-full min-w-0">
              <span className="block truncate text-[13px] font-semibold sm:hidden">{it.short}</span>
              <span className="hidden truncate text-sm font-semibold sm:block">{it.title}</span>
              <span className="hidden truncate text-xs text-muted sm:block">{it.text}</span>
            </span>
          </Link>
        </motion.div>
      ))}
    </motion.nav>
  )
}

// ------------------------------------------------------------------ continue a saved game

function ContinueGame() {
  const save = useGames((s) => s.saves.find((g) => g.status === 'active'))
  if (!save) return null
  return (
    <Link
      to={`/play/game/${save.id}`}
      className="flex items-center gap-3 rounded-2xl border border-[#ff7ab6]/25 bg-[#ff7ab6]/5 p-3 transition hover:border-[#ff7ab6]/50 md:-mt-8"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#ff7ab6]/15 text-[#ff7ab6]">
        <Play size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">Partie fortsetzen: {save.title}</span>
        <span className="block truncate text-xs text-muted">
          Zug {save.turn} · {save.players.map((p) => `${p.name} (${p.life})`).join(' · ')}
        </span>
      </span>
      <ArrowRight size={17} className="shrink-0 text-muted" />
    </Link>
  )
}

// ------------------------------------------------------------------ recent decks

function RecentDecks({ decks }: { decks: Deck[] }) {
  return (
    <section>
      <SectionHeader
        title="Weiterbauen"
        subtitle={`${decks.length} ${decks.length === 1 ? 'Deck' : 'Decks'} gespeichert`}
        icon={<Layers size={18} className="text-gold" />}
        action={
          <Link to="/decks" className="flex items-center gap-1 text-sm text-gold hover:underline">
            Alle Decks <ArrowRight size={14} />
          </Link>
        }
        className="mb-4"
      />
      <Carousel itemClassName="w-[78%] sm:w-[300px]">
        {[
          ...decks.slice(0, 10).map((d, i) => <RecentDeckTile key={d.id} deck={d} index={i} />),
          <Link
            key="new"
            to="/decks?new=1"
            className="grid aspect-[16/10] place-items-center rounded-2xl border border-dashed border-line-strong text-muted transition hover:border-gold/50 hover:text-gold"
          >
            <span className="flex flex-col items-center gap-2 text-sm font-medium">
              <Plus size={22} /> Neues Deck
            </span>
          </Link>,
        ]}
      </Carousel>
    </section>
  )
}

function RecentDeckTile({ deck, index }: { deck: Deck; index: number }) {
  const cmd = deck.commanders[0]
  const cover = deck.coverArt ?? cmd?.art
  const ci = deckColorIdentity(deck)
  const count = deckCount(deck)
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, delay: Math.min(index, 6) * 0.04 }} className="group relative">
      <Link to={`/decks/${deck.id}`} className="relative block aspect-[16/10] overflow-hidden rounded-2xl bg-surface-2 ring-1 ring-line transition hover:ring-gold/40">
        {cover ? (
          <img src={cover} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgb(var(--acc-rgb)/.18),transparent_60%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent" />
        {ci.length > 0 && <ColorPips colors={ci} size={15} className="absolute left-3 top-3" />}
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="truncate text-[15px] font-semibold text-white drop-shadow">{deck.name}</div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-white/70">
            <span className="truncate">{deck.commanders.map((c) => c.name.split(',')[0]).join(' & ') || 'Kein Commander'}</span>
            <span className={clsx('ml-auto shrink-0 rounded-full px-1.5 py-0.5 tabular-nums', count === 100 ? 'bg-success/20 text-success' : 'bg-black/50 text-white/85')}>{count}/100</span>
          </div>
        </div>
        <ColorBar colors={ci} className="absolute inset-x-0 bottom-0 h-[3px]" />
      </Link>
      <Link
        to={`/decks/${deck.id}/print`}
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white/80 opacity-0 backdrop-blur transition hover:text-white group-hover:opacity-100 max-md:opacity-100"
        aria-label={`${deck.name} drucken`}
        title="Druckdatei erstellen"
      >
        <Printer size={15} />
      </Link>
    </motion.div>
  )
}

/** First visit: the three steps from list to print file. */
function HowItWorks() {
  const steps = [
    { icon: <Upload size={20} />, title: 'Importieren', text: 'Moxfield-Liste einfügen – exakte Editionen bleiben erhalten. Oder ein Deck von EDHREC übernehmen.', to: '/decks?import=1' },
    { icon: <Images size={20} />, title: 'Artworks wählen', text: 'Pfeiltasten oder Klick: alle Drucke einer Karte, Favoriten, Länder auf mehrere Versionen aufteilen.', to: '/cards' },
    { icon: <Printer size={20} />, title: 'Drucken', text: 'Druckdatei in höchster Auflösung mit Schnittmarken und Beschnitt – als PDF oder PNG.', to: '/decks' },
  ]
  return (
    <section>
      <SectionHeader title="In drei Schritten zum Proxy-Deck" icon={<Crown size={18} className="text-gold" />} className="mb-4" />
      <div className="grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <Link key={s.title} to={s.to} className="group relative overflow-hidden rounded-2xl border border-line bg-surface p-4 transition hover:border-line-strong hover:bg-surface-2 md:p-5">
            <span className="absolute -right-2 -top-4 text-[88px] font-bold leading-none text-white/[.035]">{i + 1}</span>
            <span className="mb-3 grid h-10 w-10 place-items-center rounded-xl bg-gold/12 text-gold ring-1 ring-gold/25">{s.icon}</span>
            <div className="text-[15px] font-semibold">{s.title}</div>
            <p className="mt-1 text-sm leading-relaxed text-muted">{s.text}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ top commanders

const TIMEFRAMES: { value: Timeframe; label: string }[] = [
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
  { value: 'year', label: 'Jahr' },
]

function TopCommanders() {
  const navigate = useNavigate()
  const [tf, setTf] = useState<Timeframe>('week')
  const top = useAsync(() => getTopCommanders(tf), [tf])
  const toggle = (
    <div className="flex w-fit rounded-lg bg-surface-2 p-0.5 ring-1 ring-line" role="tablist" aria-label="Zeitraum">
      {TIMEFRAMES.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={tf === t.value}
          onClick={() => setTf(t.value)}
          className={clsx('whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition', tf === t.value ? 'bg-surface-3 text-ink shadow' : 'text-muted hover:text-ink')}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
  return (
    <section>
      <SectionHeader
        title="Top-Commander"
        subtitle="Die meistgebauten Commander auf EDHREC"
        icon={<Crown size={18} className="text-gold" />}
        action={
          <div className="flex shrink-0 items-center gap-3">
            <span className="max-sm:hidden">{toggle}</span>
            <Link to={`/discover?tab=top&tf=${tf}`} className="flex items-center gap-1 whitespace-nowrap text-sm text-gold hover:underline">
              <span className="max-sm:hidden">Top-Listen</span>
              <span className="sm:hidden">Alle</span> <ArrowRight size={14} />
            </Link>
          </div>
        }
        className="mb-4"
      />
      <div className="-mt-1 mb-3 sm:hidden">{toggle}</div>
      {top.data ? (
        <Carousel itemClassName="w-[38%] sm:w-[160px]">
          {top.data.slice(0, 20).map((c, i) => (
            <ListCardTile key={c.name} card={c} rank={c.rank} index={i} stat={formatDecks(c.numDecks)} onClick={() => navigate(`/commander/${edhrecSlug(c.name)}`)} />
          ))}
        </Carousel>
      ) : top.error ? (
        <p className="text-sm text-muted">EDHREC ist gerade nicht erreichbar.</p>
      ) : (
        <div className="flex gap-3 overflow-hidden md:gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton aspect-[63/88] w-[38%] shrink-0 rounded-[4.75%/3.5%] sm:w-[160px]" />
          ))}
        </div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ news & upcoming sets

function WhatsNew() {
  const latest = useMemo(() => [...NEWS].sort((a, b) => b.date.localeCompare(a.date)).slice(1, 4), [])
  return (
    <section className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <SectionHeader
          title="Neuigkeiten"
          icon={<Newspaper size={18} className="text-gold" />}
          action={
            <Link to="/news" className="flex items-center gap-1 text-sm text-gold hover:underline">
              Alle News <ArrowRight size={14} />
            </Link>
          }
          className="mb-4"
        />
        <motion.div variants={listVariants} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-3">
          {latest.map((n) => (
            <NewsCard key={n.url + n.title} n={n} compact />
          ))}
        </motion.div>
      </div>
      <aside className="min-w-0 space-y-4 lg:pt-[52px]">
        <UpcomingList limit={4} />
        <PreconTeaser />
      </aside>
    </section>
  )
}
