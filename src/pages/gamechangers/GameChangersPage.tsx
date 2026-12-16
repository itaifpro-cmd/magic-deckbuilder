/**
 * Game Changers & Commander banlist – live from Scryfall, with filters and a check of the user's decks.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { Ban, ExternalLink, Layers, Search, ShieldCheck, Zap } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Segmented, EmptyState } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { CardTile } from '@/components/cards/CardTile'
import { CardImage } from '@/components/cards/CardImage'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ColorPips } from '@/components/cards/ColorPips'
import { StatusMark } from '@/components/cards/StatusMark'
import { listVariants } from '@/components/ui/motion'
import { useAsync } from '@/hooks/useAsync'
import { allCards, cardStatusOf, useCardStatus } from '@/lib/cardStatus'
import { FAST_MANA_GAME_CHANGERS, isFastManaGameChanger } from '@/lib/bracket'
import { formatDate } from '@/lib/dates'
import { deckColorIdentity, useDecks, type Deck } from '@/store/decks'
import type { ScryfallCard } from '@/lib/scryfall'
import news from '@/data/news.json'

type Tab = 'gc' | 'banned' | 'decks'
type Sort = 'edhrec' | 'name' | 'cmc'
type ColorFilter = 'all' | 'W' | 'U' | 'B' | 'R' | 'G' | 'C' | 'M'

const COLOR_FILTERS: { value: ColorFilter; label: string }[] = [
  { value: 'all', label: 'Alle' },
  { value: 'W', label: 'Weiß' },
  { value: 'U', label: 'Blau' },
  { value: 'B', label: 'Schwarz' },
  { value: 'R', label: 'Rot' },
  { value: 'G', label: 'Grün' },
  { value: 'M', label: 'Mehrfarbig' },
  { value: 'C', label: 'Farblos' },
]

export default function GameChangersPage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'gc'
  const setTab = (t: Tab) => setParams((p) => (p.set('tab', t), p), { replace: true })
  const gcQ = useAsync(() => allCards('is:gamechanger', 'edhrec'), [])
  const banQ = useAsync(() => allCards('banned:commander', 'edhrec'), [])
  useEffect(() => void useCardStatus.getState().load(), [])

  return (
    <Page>
      <PageTitle
        eyebrow="Commander-Regeln"
        title="Game Changer & Bannliste"
        subtitle="Die aktuelle offizielle Liste – live von Scryfall. In Decks, in der Suche und überall sonst sind diese Karten markiert."
        action={<ArtModeMenu align="right" />}
      />

      <div className="mb-8 grid gap-3 lg:grid-cols-[1.4fr_1fr]">
        <Brackets />
        <Legend />
      </div>

      <Segmented
        value={tab}
        onChange={setTab}
        layoutId="gc-tabs"
        className="mb-6 max-w-full overflow-x-auto"
        options={[
          { value: 'gc', label: `Game Changer${gcQ.data ? ` · ${gcQ.data.length}` : ''}`, icon: <Zap size={14} /> },
          { value: 'banned', label: `Gebannt${banQ.data ? ` · ${banQ.data.length}` : ''}`, icon: <Ban size={14} /> },
          { value: 'decks', label: 'In deinen Decks', icon: <Layers size={14} /> },
        ]}
      />

      {tab === 'gc' && (
        <CardBrowser
          q={gcQ}
          source={{ label: 'Offizielle Ankündigung', url: news.banlist.gameChangersSource }}
          intro="Karten, die eine Partie besonders stark beschleunigen oder kippen. Sie bestimmen mit, in welchem Bracket ein Deck spielt."
        />
      )}
      {tab === 'banned' && (
        <CardBrowser
          q={banQ}
          source={{ label: 'Offizielle Bannliste', url: 'https://magic.wizards.com/en/banned-restricted-list' }}
          intro="Diese Karten sind in Commander nicht erlaubt – auch nicht als Commander."
        />
      )}
      {tab === 'decks' && <DeckCheck />}
    </Page>
  )
}

// ------------------------------------------------------------------ info boxes

function Brackets() {
  const rows = [
    { b: '1–2', name: 'Exhibition · Battlecruiser', gc: 'keine Game Changer', tone: 'text-success' },
    { b: '3', name: 'Clash', gc: 'höchstens 3, kein Fast Mana', tone: 'text-[var(--mark-gc)]' },
    { b: '4', name: 'High-Power', gc: 'höchstens 6, davon max. 3 Fast Mana', tone: 'text-[var(--mark-gc)]' },
    { b: '5', name: 'Unlimited', gc: 'beliebig viele', tone: 'text-ink' },
  ]
  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby="brackets-h">
      <h2 id="brackets-h" className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck size={16} className="text-gold" /> Was bedeutet das für mein Deck?
      </h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map((r) => (
          <div key={r.b} className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            <div className="text-xs text-muted">Bracket {r.b}</div>
            <div className="text-sm font-medium">{r.name}</div>
            <div className={clsx('mt-1 text-sm font-semibold', r.tone)}>{r.gc}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        Fast Mana heißt hier die Kategorie „Permanent Fast Mana“ der Game-Changer-Liste: {FAST_MANA_GAME_CHANGERS.join(', ')}. Stand: Brackets-Update vom 14. Dezember 2026. Brackets sind eine Orientierung für ausgeglichene Partien – sprecht vor dem Spiel kurz darüber, was ihr spielt.
      </p>
    </section>
  )
}

function Legend() {
  const updatedAt = useCardStatus((s) => s.updatedAt)
  const live = useCardStatus((s) => s.live)
  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby="legend-h">
      <h2 id="legend-h" className="mb-3 text-sm font-semibold">
        So sind die Karten markiert
      </h2>
      <div className="flex gap-4">
        {(['gc', 'banned'] as const).map((s) => (
          <div key={s} className="flex items-center gap-3">
            <div className="card-frame relative w-14 shrink-0 overflow-hidden rounded-[4.75%/3.5%] bg-surface-3">
              <StatusMark status={s} compact />
            </div>
            <div className="text-xs leading-relaxed text-ink-2">
              {s === 'gc' ? (
                <>
                  <b className="text-ink">Game Changer</b>
                  <br />
                  durchgehender Rahmen, Blitz-Symbol „GC“
                </>
              ) : (
                <>
                  <b className="text-ink">Gebannt</b>
                  <br />
                  gestrichelter Rahmen, Schraffur, Verbots-Symbol
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">
        Unterscheidbar auch ohne Farbe (Form, Symbol, Text) und bei Rot-Grün-Schwäche. Abschalten unter{' '}
        <Link to="/settings#deckbuilder" className="text-gold hover:underline">
          Einstellungen → Deckbuilder
        </Link>
        .{live && updatedAt ? ` Stand: ${formatDate(new Date(updatedAt).toISOString().slice(0, 10), 'long')}.` : ''}
      </p>
    </section>
  )
}

// ------------------------------------------------------------------ list with filters

function colorKey(c: ScryfallCard): ColorFilter {
  const ci = c.color_identity ?? []
  if (!ci.length) return 'C'
  if (ci.length > 1) return 'M'
  return ci[0] as ColorFilter
}

function CardBrowser({ q, source, intro }: { q: { data?: ScryfallCard[]; error?: Error; loading: boolean; reload: () => void }; source: { label: string; url: string }; intro: string }) {
  const [text, setText] = useState('')
  const [color, setColor] = useState<ColorFilter>('all')
  const [sort, setSort] = useState<Sort>('edhrec')
  const list = useMemo(() => {
    if (!q.data) return []
    const t = text.trim().toLowerCase()
    const out = q.data.filter((c) => (!t || c.name.toLowerCase().includes(t) || (c.type_line ?? '').toLowerCase().includes(t)) && (color === 'all' || colorKey(c) === color))
    if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'cmc') out.sort((a, b) => (a.cmc ?? 0) - (b.cmc ?? 0) || a.name.localeCompare(b.name))
    return out
  }, [q.data, text, color, sort])

  const counts = useMemo(() => {
    const m = new Map<ColorFilter, number>()
    q.data?.forEach((c) => m.set(colorKey(c), (m.get(colorKey(c)) ?? 0) + 1))
    return m
  }, [q.data])

  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-2">{intro}</p>
        <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-gold hover:underline">
          {source.label} <ExternalLink size={12} />
        </a>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-xl bg-surface px-3 ring-1 ring-line focus-within:ring-gold/50">
          <Search size={16} className="shrink-0 text-muted" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="In der Liste suchen …" aria-label="In der Liste suchen" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
        </label>
        <Segmented
          value={sort}
          onChange={setSort}
          size="sm"
          layoutId="gc-sort"
          options={[
            { value: 'edhrec', label: 'Beliebtheit' },
            { value: 'name', label: 'Name' },
            { value: 'cmc', label: 'Manawert' },
          ]}
        />
      </div>
      <div className="no-scrollbar -mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0" role="group" aria-label="Nach Farbe filtern">
        {COLOR_FILTERS.filter((f) => f.value === 'all' || counts.get(f.value)).map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={color === f.value}
            onClick={() => setColor(f.value)}
            className={clsx(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 transition',
              color === f.value ? 'bg-gold/15 text-ink ring-gold/50' : 'bg-surface text-ink-2 ring-line hover:text-ink',
            )}
          >
            {f.value !== 'all' && f.value !== 'M' && <ColorPips colors={[f.value]} size={14} />}
            {f.label}
            <span className="text-xs text-muted">{f.value === 'all' ? (q.data?.length ?? '') : counts.get(f.value)}</span>
          </button>
        ))}
      </div>
      {!q.data ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:gap-4">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
          ))}
        </div>
      ) : list.length ? (
        <motion.div variants={listVariants} initial="hidden" animate="show" className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:gap-4">
          {list.map((c, i) => (
            <CardTile key={c.id} card={c} index={i} status={false} />
          ))}
        </motion.div>
      ) : (
        <EmptyState icon={<Search size={24} />} title="Keine Treffer" text="Andere Farbe oder anderen Suchbegriff probieren." />
      )}
    </section>
  )
}

// ------------------------------------------------------------------ the user's decks

/** Game Changer limits per bracket (December 2026): 0 · ≤3 without Fast Mana · ≤6 with ≤3 Fast Mana · any. */
function bracketHint(gc: Deck['cards'], banned: number) {
  if (banned) return { text: 'nicht Commander-legal', tone: 'text-[var(--mark-ban)]' }
  const fm = gc.filter((c) => isFastManaGameChanger(c.name)).length
  if (gc.length === 0) return { text: 'passt in Bracket 1–2', tone: 'text-success' }
  if (gc.length <= 3 && fm === 0) return { text: 'mindestens Bracket 3', tone: 'text-[var(--mark-gc)]' }
  if (gc.length <= 6 && fm <= 3) return { text: 'mindestens Bracket 4', tone: 'text-[var(--mark-gc)]' }
  return { text: 'Bracket 5', tone: 'text-ink' }
}

function DeckCheck() {
  const decks = useDecks((s) => s.decks)
  const statusAt = useCardStatus((s) => s.updatedAt)
  const rows = useMemo(
    () =>
      [...decks]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((d) => {
          const cards = [...d.commanders, ...d.cards].filter((c, i, arr) => arr.findIndex((x) => x.name === c.name) === i)
          const gc = cards.filter((c) => cardStatusOf(c.name, undefined, c) === 'gc')
          const banned = cards.filter((c) => cardStatusOf(c.name, undefined, c) === 'banned')
          return { d, gc, banned }
        }),
    [decks, statusAt],
  )
  if (!decks.length) return <EmptyState icon={<Layers size={24} />} title="Noch keine Decks" text="Sobald du Decks hast, siehst du hier, welche Game Changer und gebannten Karten drin sind." />
  return (
    <div className="space-y-3">
      {rows.map(({ d, gc, banned }) => (
        <DeckRow key={d.id} deck={d} gc={gc} banned={banned} />
      ))}
    </div>
  )
}

function DeckRow({ deck, gc, banned }: { deck: Deck; gc: Deck['cards']; banned: Deck['cards'] }) {
  const hint = bracketHint(gc, banned.length)
  const marked = [...banned, ...gc]
  return (
    <article className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link to={`/decks/${deck.id}`} className="min-w-0 flex-1 basis-48">
          <div className="truncate font-semibold hover:text-gold-2">{deck.name}</div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
            <ColorPips colors={deckColorIdentity(deck)} size={13} />
            {deck.commanders.map((c) => c.name.split(' // ')[0]).join(' + ') || 'Kein Commander'}
          </div>
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line">
            <Zap size={13} className="text-[var(--mark-gc)]" /> {gc.length} Game Changer
          </span>
          {banned.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 ring-1 ring-line">
              <Ban size={13} className="text-[var(--mark-ban)]" /> {banned.length} gebannt
            </span>
          )}
          <span className={clsx('font-medium', hint.tone)}>{hint.text}</span>
        </div>
      </div>
      {marked.length > 0 && (
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1">
          {marked.map((c) => (
            <CardImage key={c.id} detail className="w-[84px] shrink-0 md:w-[96px]" card={{ name: c.name, id: c.id, image: c.image, backImage: c.backImage, typeLine: c.typeLine }} />
          ))}
        </div>
      )}
    </article>
  )
}
