/**
 * /precons/:slug – one precon: exact decklist as images, upgrade suggestions, alternative
 * commanders from the 99, guides/links, "Als Deck übernehmen" and "Drucken".
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { AlertTriangle, ArrowDownCircle, ArrowLeft, ArrowUpCircle, BookOpen, Check, Crown, Layers, Plus, Printer } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { toast } from '@/components/ui/toast'
import { CardImage } from '@/components/cards/CardImage'
import { useStyledArt } from '@/components/cards/artDisplay'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ColorPips } from '@/components/cards/ColorPips'
import { SetIcon } from '@/components/cards/SetIcon'
import { ExternalLinks } from '@/components/ExternalLinks'
import { PreconBoxArt } from '@/components/precons/PreconTile'
import { groupCards } from '@/components/deck/grouping'
import { PlaystylePanel } from '@/components/deck/PlaystylePanel'
import { useAsync } from '@/hooks/useAsync'
import { getPrecon, resolvePrecon, type PreconDetail as Detail, type PreconSuggestionList } from '@/lib/precons'
import { franchiseForSet } from '@/lib/franchises'
import { getCardsByIdentifiers, imageById, COLORS, type Color, type ScryfallCard } from '@/lib/scryfall'
import { deckLinks, type ExternalLink } from '@/lib/links'
import { useDecks, type DeckCard } from '@/store/decks'
import { useSettings } from '@/store/settings'
import { useUi } from '@/store/ui'
import { formatMoney } from '@/pages/decks/DeckEditor'

const SIZE_KEY = 'mf-precon-card-size'

export default function PreconDetail() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const currency = useSettings((s) => s.currency)
  const detail = useAsync(() => getPrecon(slug), [slug])
  const styled = useStyledArt()
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const resolved = useAsync(() => resolvePrecon(detail.data!, (d, t) => setProgress([d, t])), [detail.data], !!detail.data)
  const existing = useDecks((s) => (detail.data ? s.decks.find((d) => d.sourceUrl === detail.data!.url) : undefined))
  const [size, setSize] = useState(() => Number(localStorage.getItem(SIZE_KEY)) || 150)

  const d = detail.data
  const r = resolved.data
  const commanders = r?.commanders ?? []
  const ci = useMemo(() => {
    const s = new Set<Color>()
    commanders.forEach((c) => c.colorIdentity.forEach((x) => s.add(x)))
    return COLORS.filter((c) => s.has(c))
  }, [commanders])
  const set = d?.commanders[0]?.set ?? commanders[0]?.set
  const year = commanders[0]?.releasedAt?.slice(0, 4)
  const franchise = set ? franchiseForSet(set) : undefined
  const total = (r ? [...r.commanders, ...r.cards] : []).reduce((s, c) => s + c.qty, 0)
  const price = (r ? [...r.commanders, ...r.cards] : []).reduce((s, c) => s + ((currency === 'usd' ? c.priceUsd ?? c.priceEur : c.priceEur ?? c.priceUsd) ?? 0) * c.qty, 0)
  const groups = useMemo(() => groupCards(r?.cards ?? [], 'type'), [r])

  const createDeck = () => {
    if (!d || !r) return undefined
    const deck = useDecks.getState().createDeck({
      name: d.name,
      commanders: r.commanders,
      cards: r.cards,
      source: 'edhrec',
      sourceUrl: d.url,
      tags: ['Precon'],
      description: d.product ? `Precon aus „${d.product}“.` : 'Precon',
      coverArt: r.commanders[0]?.art,
    })
    return deck
  }
  const adopt = () => {
    const deck = createDeck()
    if (!deck) return
    toast.success(`„${deck.name}“ gespeichert – exakte Versionen übernommen`, { label: 'Öffnen', onClick: () => navigate(`/decks/${deck.id}`) })
  }
  const print = () => {
    const deck = existing ?? createDeck()
    if (deck) navigate(`/decks/${deck.id}/print`)
  }

  if (detail.error)
    return (
      <Page>
        <BackLink />
        <ErrorState error={detail.error} onRetry={detail.reload} />
      </Page>
    )
  if (!d)
    return (
      <Page>
        <BackLink />
        <div className="flex flex-col gap-6 md:flex-row">
          <div className="skeleton aspect-[4/3] w-full rounded-2xl md:w-80" />
          <div className="flex-1 space-y-3">
            <div className="skeleton h-5 w-40 rounded" />
            <div className="skeleton h-10 w-72 rounded" />
            <div className="skeleton h-4 w-full max-w-xl rounded" />
          </div>
        </div>
      </Page>
    )

  const boxPrecon = { image: d.image, deckName: d.name, commanders: d.commanders.map((c, i) => ({ name: c.name, id: commanders[i]?.id ?? '' })).filter((c) => c.id) }
  const links: ExternalLink[] = [
    { id: 'edhrec', label: 'EDHREC Precon-Seite', url: d.url, hint: 'Statistiken & Upgrades', group: 'info' },
    ...(set ? [{ id: 'scryfall', label: `Scryfall: ${set.toUpperCase()}`, url: `https://scryfall.com/sets/${set}`, group: 'info' as const }] : []),
    ...d.articles.map((a, i) => ({ id: `article-${i}`, label: a.title, url: a.href, hint: 'Precon-Guide', group: 'info' as const })),
    ...deckLinks({ commanders: d.commanders }).filter((l) => l.group === 'decks'),
  ]

  return (
    <Page>
      <BackLink />
      {/* ---------------- header */}
      <header className="relative -mx-4 mb-8 overflow-hidden px-4 pb-6 pt-4 md:-mx-6 md:px-6">
        {commanders[0]?.art && (
          <>
            <img src={commanders[0].art} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover object-[center_30%] opacity-40 blur-xl" />
            <div className="absolute inset-0 bg-gradient-to-b from-bg/20 via-bg/60 to-bg" />
          </>
        )}
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end">
          <div className="flex shrink-0 items-end gap-3">
            {boxPrecon.commanders.length > 0 && <PreconBoxArt precon={boxPrecon} className="hidden aspect-[4/3] w-[260px] rounded-2xl ring-1 ring-white/10 sm:block" />}
            {commanders.length ? (
              commanders.map((c) => (
                <div key={c.id} className="w-[120px] md:w-[150px]">
                  <CardImage favArt={styled} card={{ name: c.name, image: c.image, backImage: c.backImage, id: c.id, typeLine: c.typeLine }} eager detail />
                </div>
              ))
            ) : (
              <div className="card-frame skeleton w-[120px] rounded-[4.75%/3.5%] md:w-[150px]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
              {set && <SetIcon code={set} rarity="mythic" size={18} />}
              <span>{d.product || 'Precon'}</span>
              {year && <span className="text-muted">· {year}</span>}
              {franchise && (
                <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs ring-1', franchise.kind === 'universes-beyond' ? 'bg-info/10 text-info ring-info/30' : 'bg-white/5 text-ink-2 ring-line')}>
                  <SetIcon code={franchise.icon} size={12} rarity="rare" /> {franchise.name}
                </span>
              )}
            </div>
            <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-tight md:text-4xl">{d.name}</h1>
            <div className="mt-1 text-sm text-ink-2">{d.commanders.map((c) => c.name).join(' & ')}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              {ci.length > 0 && <ColorPips colors={ci} size={18} />}
              {r && <span className="rounded-full bg-surface-2 px-2.5 py-1 tabular-nums ring-1 ring-line">{total} Karten</span>}
              {r && price > 0 && <span className="rounded-full bg-surface-2 px-2.5 py-1 tabular-nums ring-1 ring-line">≈ {formatMoney(price, currency)}</span>}
            </div>
            {d.description && <Description text={d.description} />}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant={existing ? undefined : 'primary'} icon={<Plus size={16} />} disabled={!r} loading={resolved.loading} onClick={adopt}>
                {existing ? 'Weitere Kopie anlegen' : 'Als Deck übernehmen'}
              </Button>
              <Button icon={<Printer size={16} />} disabled={!r} onClick={print}>
                Drucken
              </Button>
              {existing && (
                <Link to={`/decks/${existing.id}`} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-success hover:bg-white/5">
                  <Check size={16} /> Bereits gespeichert – öffnen
                </Link>
              )}
            </div>
          </div>
        </div>
        {r && <PlaystylePanel commanders={r.commanders} cards={r.cards} className="relative mt-6" />}
      </header>

      {/* ---------------- section nav */}
      <div className="sticky top-14 z-30 -mx-4 mb-6 flex items-center gap-2 border-b border-line bg-bg/85 px-4 py-2 backdrop-blur md:top-16 md:-mx-6 md:px-6">
      <nav className="scroll-x min-w-0 flex-1 gap-1">
        {[
          ['liste', 'Deckliste'],
          ['upgrades', 'Upgrade-Vorschläge'],
          ['commander', 'Alternative Commander'],
          ['links', 'Guides & Links'],
        ].map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} className="shrink-0 rounded-lg px-3 py-1.5 text-sm text-ink-2 hover:bg-white/6 hover:text-ink">
            {label}
          </a>
        ))}
        <label className="ml-auto hidden shrink-0 items-center gap-2 text-xs text-muted md:flex" title="Kartengröße">
          <Layers size={14} />
          <input
            type="range"
            min={100}
            max={240}
            step={10}
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value))
              localStorage.setItem(SIZE_KEY, e.target.value)
            }}
            className="w-24 accent-[var(--color-gold)]"
            aria-label="Kartengröße"
          />
        </label>
      </nav>
      <ArtModeMenu small align="right" className="shrink-0" />
      </div>

      {/* ---------------- decklist */}
      <section id="liste" className="scroll-mt-32">
        {resolved.error && <ErrorState error={resolved.error} onRetry={resolved.reload} />}
        {!r && !resolved.error && (
          <div className="flex items-center gap-3 py-10 text-sm text-muted">
            <Spinner /> Lade exakte Kartenversionen von Scryfall … {progress && progress[1] ? `${Math.round((progress[0] / progress[1]) * 100)} %` : ''}
          </div>
        )}
        {r && r.notFound.length > 0 && (
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-gold/8 p-3 text-sm ring-1 ring-gold/30">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-gold" />
            <span>
              {r.notFound.length} Karten nicht gefunden: <span className="text-ink-2">{r.notFound.join(', ')}</span>
            </span>
          </div>
        )}
        {r && (
          <div className="space-y-7" style={{ ['--card-w' as string]: `${size}px` }}>
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-2">
                  {g.label}
                  <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{g.count}</span>
                </h3>
                <div className="grid gap-2.5 md:gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(var(--card-w), 42vw), 1fr))' }}>
                  {g.cards.map((c) => (
                    <DeckImage key={c.id} c={c} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ---------------- upgrades */}
      <section id="upgrades" className="mt-14 scroll-mt-32">
        <Upgrades lists={d.lists} />
      </section>

      {/* ---------------- alternative commanders */}
      <section id="commander" className="mt-14 scroll-mt-32">
        <AltCommanders detail={d} />
      </section>

      {/* ---------------- guides + links */}
      <section id="links" className="mt-14 scroll-mt-32 space-y-4">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <BookOpen size={20} className="text-gold" /> Guides & Links
        </h2>
        {d.articles.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {d.articles.map((a) => (
              <a key={a.href} href={a.href} target="_blank" rel="noreferrer" className="group rounded-2xl bg-surface p-4 ring-1 ring-line transition hover:ring-gold/40">
                <div className="text-xs text-muted">
                  EDHREC-Artikel{a.date ? ` · ${a.date}` : ''}
                  {a.author ? ` · ${a.author}` : ''}
                </div>
                <div className="mt-1 font-semibold group-hover:text-gold-2">{a.title}</div>
                {a.excerpt && <p className="mt-1 line-clamp-2 text-sm text-ink-2">{a.excerpt}</p>}
              </a>
            ))}
          </div>
        )}
        <ExternalLinks links={links} />
      </section>
    </Page>
  )
}

function BackLink() {
  return (
    <Link to="/precons" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
      <ArrowLeft size={15} /> Alle Precons
    </Link>
  )
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3 max-w-2xl text-sm text-ink-2">
      <p className={clsx(!open && 'line-clamp-3')}>{text}</p>
      {text.length > 220 && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-xs text-gold-2 hover:underline">
          {open ? 'weniger' : 'mehr lesen'}
        </button>
      )}
    </div>
  )
}

function DeckImage({ c }: { c: DeckCard }) {
  const styled = useStyledArt()
  return (
    <CardImage
      favArt={styled}
      card={{ name: c.name, image: c.image, backImage: c.backImage, id: c.id, typeLine: c.typeLine }}
      badge={c.qty > 1 ? <span className="rounded-full bg-black/75 px-2 py-0.5 text-xs font-bold text-white ring-1 ring-white/20">{c.qty}×</span> : undefined}
      onClick={() => useUi.getState().openCard({ name: c.name, id: c.id })}
    />
  )
}

// ------------------------------------------------------------------ upgrades

const LIST_LABEL: Record<string, string> = {
  cardstoadd: 'Karten rein',
  landstoadd: 'Länder rein',
  cardstocut: 'Karten raus',
  landstocut: 'Länder raus',
}

function Upgrades({ lists }: { lists: PreconSuggestionList[] }) {
  const usable = lists.filter((l) => LIST_LABEL[l.tag] && l.cards.length)
  const [tab, setTab] = useState(usable[0]?.tag ?? '')
  const current = usable.find((l) => l.tag === tab) ?? usable[0]
  const styled = useStyledArt()
  if (!usable.length) return null
  const isCut = current.tag.includes('cut')
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Upgrade-Vorschläge</h2>
          <p className="text-sm text-muted">Was die EDHREC-Community nach dem Kauf am häufigsten hinzufügt bzw. herausnimmt.</p>
        </div>
        <Segmented
          value={current.tag}
          onChange={setTab}
          size="sm"
          layoutId="precon-upgrades"
          className="max-w-full overflow-x-auto"
          options={usable.map((l) => ({
            value: l.tag,
            label: `${LIST_LABEL[l.tag]} · ${l.cards.length}`,
            icon: l.tag.includes('cut') ? <ArrowDownCircle size={14} className="text-danger" /> : <ArrowUpCircle size={14} className="text-success" />,
          }))}
        />
      </div>
      <motion.div key={current.tag} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid grid-cols-[repeat(auto-fill,minmax(min(140px,42vw),1fr))] gap-3">
        {current.cards.map((c) => (
          <div key={`${c.name}-${c.id}`}>
            <CardImage
              favArt={styled}
              card={{ name: c.name, image: c.id ? imageById(c.id, 'normal') : undefined, id: c.id }}
              onClick={() => useUi.getState().openCard({ name: c.name, id: c.id })}
            />
            <div className="mt-1.5 px-0.5 text-[11px] leading-tight">
              {isCut ? (
                c.unpopularity != null && <div className="text-danger/90">in {Math.round(c.unpopularity * 100)} % der Decks entfernt</div>
              ) : (
                <>
                  {c.inclusion != null && <div className="text-ink-2">in {Math.round(c.inclusion * 100)} % der Decks</div>}
                  {c.synergy != null && (
                    <div className={clsx(c.synergy >= 0 ? 'text-success' : 'text-muted')}>
                      Synergie {c.synergy >= 0 ? '+' : ''}
                      {Math.round(c.synergy * 100)} %
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </motion.div>
    </div>
  )
}

// ------------------------------------------------------------------ alternative commanders

function AltCommanders({ detail }: { detail: Detail }) {
  const alts = useMemo(() => detail.altCommanders.filter((a) => !a.main).slice(0, 18), [detail])
  const styled = useStyledArt()
  const cards = useAsync(async () => {
    const names = [...new Set(alts.flatMap((a) => a.name.split(' // ')))]
    if (!names.length) return new Map<string, ScryfallCard>()
    const { cards } = await getCardsByIdentifiers(names.map((name) => ({ name })))
    const m = new Map<string, ScryfallCard>()
    cards.forEach((c, i) => c && m.set(names[i], c))
    return m
  }, [alts])
  if (!alts.length) return null
  const max = Math.max(1, ...detail.altCommanders.map((a) => a.count))
  return (
    <div>
      <h2 className="flex items-center gap-2 text-xl font-semibold">
        <Crown size={20} className="text-gold" /> Alternative Commander aus den 99
      </h2>
      <p className="mb-4 text-sm text-muted">So viele EDHREC-Decks bauen dieses Precon um einen anderen Commander herum.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(150px,42vw),1fr))] gap-4">
        {alts.map((a) => {
          const parts = a.name.split(' // ')
          return (
            <Link key={a.name} to={`/commander/${a.slug}`} className="group block">
              <div className={clsx('relative', parts.length > 1 && 'pr-[18%]')}>
                {parts.slice(0, 2).map((p, i) => {
                  const c = cards.data?.get(p)
                  return (
                    <div key={p} className={clsx(i === 1 && 'absolute right-0 top-[6%] w-[82%] rotate-[5deg]', i === 0 && parts.length > 1 && 'relative z-10')}>
                      {c ? (
                        <CardImage favArt={styled} card={{ name: c.name, image: imageById(c.id, 'normal'), id: c.id, typeLine: c.type_line, scryfall: c }} hover={false} />
                      ) : (
                        <div className="card-frame skeleton w-full rounded-[4.75%/3.5%]" />
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="mt-2 truncate text-sm font-medium group-hover:text-gold-2">{a.name}</div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full rounded-full bg-gold/70" style={{ width: `${Math.max(4, (a.count / max) * 100)}%` }} />
                </div>
                {a.count} Decks
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
