/**
 * Real decks of players for a commander (EDHREC's deck table): date, price, bracket, tags and the
 * card-type mix of every single deck, filterable by bracket / budget / theme and sortable.
 * With the deck proxy (worker/, src/proxy.config.ts) a click opens the full list right here, with
 * images, "Übernehmen" and "Drucken"; without it the list opens on EDHREC (its deck preview is not
 * available to other sites).
 *
 * Quality filter (on by default): EDHREC has no views or ratings, so it hides what is clearly not a
 * finished, playable deck – incomplete lists and odd land counts. "Meistgesehen" links to Archidekt's
 * search sorted by views (its API does not allow requests from other websites).
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ArrowDownWideNarrow, ChevronDown, Download, ExternalLink, Eye, Image as ImageIcon, Layers, LayoutList, Printer, ShieldCheck, Users } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Chip, Segmented, Spinner } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { EDHREC_BRACKETS, getCommanderDecks, type EdhrecTag, type EdhrecUserDeck } from '@/lib/edhrec'
import { bracketInfo } from '@/lib/bracket'
import { createDeckFromPlayerDeck, getPlayerDeckDetailed, playerDecksInApp } from '@/lib/playerDecks'
import { DeckImageList, PerRowSlider, formatDecks, usePerRow } from '@/pages/discover/shared'
import { DeckTextList } from './CommanderDecklists'

type Sort = 'new' | 'cheap' | 'expensive' | 'salt'
const SORTS: { value: Sort; label: string }[] = [
  { value: 'new', label: 'Neueste' },
  { value: 'cheap', label: 'Günstigste' },
  { value: 'expensive', label: 'Teuerste' },
  { value: 'salt', label: 'Salzigste' },
]
const STEP = 30
type View = 'images' | 'list'

/** A finished, playable list: 98–100 cards besides the commander(s) and a sane land count. */
export function isPlayableDeck(d: Pick<EdhrecUserDeck, 'types'>): boolean {
  const t = d.types
  const total = t.creature + t.instant + t.sorcery + t.artifact + t.enchantment + t.planeswalker + t.battle + t.land
  return total >= 97 && total <= 100 && t.land >= 28 && t.land <= 43
}

const archidektSearch = (commander: string) =>
  `https://archidekt.com/search/decks?${new URLSearchParams({ commanderName: commander, deckFormat: '3', orderBy: '-viewCount' })}`
/** bytes per table row on EDHREC (to warn before multi-MB downloads) */
const ROW_BYTES = 250

const TYPES: { key: keyof EdhrecUserDeck['types']; label: string; color: string }[] = [
  { key: 'creature', label: 'Kreaturen', color: '#5fb57a' },
  { key: 'instant', label: 'Spontanzauber', color: '#5aa6e0' },
  { key: 'sorcery', label: 'Hexereien', color: '#d46a5a' },
  { key: 'artifact', label: 'Artefakte', color: '#a7a9ad' },
  { key: 'enchantment', label: 'Verzauberungen', color: '#d8b75a' },
  { key: 'planeswalker', label: 'Planeswalker', color: '#b07ad8' },
  { key: 'battle', label: 'Schlachten', color: '#e0975a' },
  { key: 'land', label: 'Länder', color: '#8a6d4f' },
]

export function CommanderUserDecks({
  name,
  numDecks,
  bracketCounts,
  tags,
  onShowAverage,
}: {
  name: string
  numDecks?: number
  bracketCounts: Record<string, number>
  tags: EdhrecTag[]
  /** show EDHREC's average deck of the same selection (variant slug, '' = all) */
  onShowAverage?: (variant: string) => void
}) {
  const big = (numDecks ?? 0) > 6000
  const topBracket = useMemo(() => {
    const best = [...EDHREC_BRACKETS].sort((a, b) => (bracketCounts[String(b.n)] ?? 0) - (bracketCounts[String(a.n)] ?? 0))[0]
    return best && (bracketCounts[String(best.n)] ?? 0) >= 20 ? best.value : ''
  }, [bracketCounts])
  const [variant, setVariant] = useState<string>(() => (big ? topBracket || 'budget' : ''))
  const [sort, setSort] = useState<Sort>('new')
  const [tag, setTag] = useState('')
  const [quality, setQuality] = useState(true)
  const [shown, setShown] = useState(STEP)
  const [openHash, setOpenHash] = useState<string | null>(null)
  const [view, setView] = useState<View>(() => (localStorage.getItem('mf-decklist-view') as View) || 'images')
  const [perRow, setPerRow] = usePerRow('userdecks', 8)
  const changeView = (v: View) => {
    setView(v)
    try {
      localStorage.setItem('mf-decklist-view', v)
    } catch {
      /* ignore */
    }
  }
  const q = useAsync(() => getCommanderDecks(name, variant || undefined), [name, variant])
  const select = (v: string) => {
    setVariant(v)
    setTag('')
    setShown(STEP)
  }

  const decks = useMemo(() => {
    let list = q.data?.decks ?? []
    if (quality) list = list.filter(isPlayableDeck)
    if (tag) list = list.filter((d) => d.tags.includes(tag))
    const sorted = [...list]
    if (sort === 'cheap') sorted.sort((a, b) => a.price - b.price)
    else if (sort === 'expensive') sorted.sort((a, b) => b.price - a.price)
    else if (sort === 'salt') sorted.sort((a, b) => (b.salt ?? 0) - (a.salt ?? 0))
    else sorted.sort((a, b) => b.date.localeCompare(a.date))
    return sorted
  }, [q.data, tag, sort, quality])
  const hiddenByQuality = useMemo(() => (quality ? (q.data?.decks ?? []).filter((d) => !isPlayableDeck(d) && (!tag || d.tags.includes(tag))).length : 0), [q.data, quality, tag])

  // tags players gave their decks (within the loaded selection)
  const deckTags = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of q.data?.decks ?? []) for (const t of d.tags) m.set(t, (m.get(t) ?? 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 14)
  }, [q.data])

  const summary = useMemo(() => {
    if (!decks.length) return null
    const median = (xs: number[]) => {
      const s = [...xs].sort((a, b) => a - b)
      return s[Math.floor(s.length / 2)]
    }
    return {
      price: median(decks.map((d) => d.price)),
      lands: median(decks.map((d) => d.types.land)),
      creatures: median(decks.map((d) => d.types.creature)),
      withBracket: decks.filter((d) => d.bracket).length,
    }
  }, [decks])

  const mb = (n: number) => `≈ ${Math.max(0.1, (n * ROW_BYTES) / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`
  const bracketsAvail = EDHREC_BRACKETS.filter((b) => (bracketCounts[String(b.n)] ?? 0) > 0)

  return (
    <section className="mb-12" aria-labelledby="user-decks-h">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="user-decks-h" className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Users size={19} className="text-gold" /> Echte Decks von Spielern
          </h2>
          <p className="mt-0.5 text-sm text-muted">
            Einzelne Decks{numDecks ? ` (insgesamt ${formatDecks(numDecks)})` : ''} der letzten zwei Jahre auf EDHREC.{' '}
            {playerDecksInApp
              ? 'Ein Klick auf ein Deck zeigt die komplette Liste.'
              : 'Die komplette Liste öffnet sich auf EDHREC, dort geht es auch zum Original bei Moxfield oder Archidekt.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={archidektSearch(name)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 text-xs text-ink-2 ring-1 ring-line hover:text-gold-2 hover:ring-gold/40"
            title="Decks zu diesem Commander auf Archidekt, sortiert nach Aufrufen – viel gesehene, gepflegte Listen"
          >
            <Eye size={14} /> Meistgesehen auf Archidekt <ExternalLink size={12} />
          </a>
          <label className="flex items-center gap-1.5 text-xs text-muted">
          <ArrowDownWideNarrow size={14} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-8 rounded-lg bg-surface-2 px-2 text-sm text-ink ring-1 ring-line outline-none" aria-label="Sortieren">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          </label>
        </div>
      </div>

      <div className="no-scrollbar -mx-4 mb-2 flex items-center gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        <Chip
          active={quality}
          onClick={() => {
            setQuality((v) => !v)
            setShown(STEP)
          }}
          title="Blendet unfertige Listen aus: weniger als 98 Karten neben dem Commander, oder unter 28 bzw. über 43 Länder"
        >
          <ShieldCheck size={13} /> Nur spielfertige
        </Chip>
        <span className="mx-1 hidden h-5 w-px shrink-0 bg-line sm:block" />
        <Chip active={variant === ''} onClick={() => select('')} title={numDecks ? `Alle Decks laden (${mb(numDecks)})` : 'Alle Decks'}>
          Alle{big && numDecks ? <span className="text-[11px] text-muted">{mb(numDecks)}</span> : null}
        </Chip>
        {bracketsAvail.map((b) => (
          <Chip key={b.value} active={variant === b.value} onClick={() => select(b.value)} title={`${bracketInfo(b.n).name}: ${(bracketCounts[String(b.n)] ?? 0).toLocaleString('de-DE')} Decks mit diesem Bracket`}>
            Bracket {b.n}
            <span className="text-[11px] text-muted">{(bracketCounts[String(b.n)] ?? 0).toLocaleString('de-DE')}</span>
          </Chip>
        ))}
        <Chip active={variant === 'budget'} onClick={() => select('budget')}>
          Budget
        </Chip>
        <Chip active={variant === 'expensive'} onClick={() => select('expensive')}>
          High-End
        </Chip>
        {tags.length > 0 && (
          <select
            value={tags.some((t) => t.slug === variant) ? variant : ''}
            onChange={(e) => e.target.value && select(e.target.value)}
            className={clsx('h-8 shrink-0 rounded-full bg-surface-2 px-3 text-sm ring-1 outline-none', tags.some((t) => t.slug === variant) ? 'text-gold-2 ring-gold/40' : 'text-ink-2 ring-line')}
            aria-label="Thema"
          >
            <option value="">Thema …</option>
            {tags.slice(0, 30).map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.value} ({t.count.toLocaleString('de-DE')})
              </option>
            ))}
          </select>
        )}
      </div>

      {deckTags.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-3 flex items-center gap-1 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          <span className="mr-1 shrink-0 text-[11px] uppercase tracking-wider text-muted">Tags der Spieler</span>
          {deckTags.map(([t, n]) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTag(tag === t ? '' : t)
                setShown(STEP)
              }}
              className={clsx('shrink-0 rounded-full px-2 py-0.5 text-xs ring-1 transition', tag === t ? 'bg-gold/15 text-gold-2 ring-gold/40' : 'text-ink-2 ring-line hover:text-ink')}
            >
              {t} <span className="text-muted">{n}</span>
            </button>
          ))}
        </div>
      )}

      {q.error ? (
        <p className="rounded-xl bg-surface-2 p-3 text-sm text-muted ring-1 ring-line">Für diese Auswahl gibt es keine Decks auf EDHREC.</p>
      ) : !q.data || (q.loading && q.data.decks.length === 0) ? (
        <div className="flex items-center gap-2 rounded-xl bg-surface-2 p-4 text-sm text-muted ring-1 ring-line">
          <Spinner className="h-4 w-4" /> Lade Decks …{variant === '' && big && numDecks ? ` (${mb(numDecks)} – kann dauern)` : ''}
        </div>
      ) : (
        <div className={clsx('transition-opacity', q.loading && 'opacity-50')}>
          {summary && (
            <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span className="font-medium text-ink-2">{decks.length.toLocaleString('de-DE')} Decks</span>
              {hiddenByQuality > 0 && (
                <button type="button" onClick={() => setQuality(false)} className="hover:text-ink" title="Ausgeblendete, unfertige Listen trotzdem zeigen">
                  {hiddenByQuality.toLocaleString('de-DE')} unfertige ausgeblendet
                </button>
              )}
              <span>Median-Preis {usd(summary.price)}</span>
              <span>{summary.lands} Länder</span>
              <span>{summary.creatures} Kreaturen</span>
              {onShowAverage && (variant === '' || !tag) && (
                <button type="button" onClick={() => onShowAverage(variant)} className="inline-flex items-center gap-1 text-gold hover:underline">
                  <Layers size={12} /> Durchschnittsdeck dieser Auswahl
                </button>
              )}
            </div>
          )}
          <div className="overflow-hidden rounded-xl ring-1 ring-line">
            {decks.slice(0, shown).map((d, i) =>
              playerDecksInApp ? (
                <div key={d.hash} className={clsx(i > 0 && 'border-t border-line/60')}>
                  <DeckRow d={d} odd={i % 2 === 1} open={openHash === d.hash} onToggle={() => setOpenHash((h) => (h === d.hash ? null : d.hash))} />
                  <AnimatePresence initial={false}>
                    {openHash === d.hash && (
                      <motion.div id={`pdeck-${d.hash}`} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                        <PlayerDeckBody d={d} commander={name} view={view} onView={changeView} perRow={perRow} onPerRow={setPerRow} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <DeckRow key={d.hash} d={d} odd={i % 2 === 1} />
              ),
            )}
          </div>
          {shown < decks.length && (
            <button type="button" onClick={() => setShown((s) => s + STEP)} className="mt-2 w-full rounded-xl bg-surface-2 py-2.5 text-sm text-ink-2 ring-1 ring-line hover:text-ink">
              Mehr anzeigen ({(decks.length - shown).toLocaleString('de-DE')})
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function usd(n: number) {
  return `${Math.round(n).toLocaleString('de-DE')} $`
}

function dateLabel(iso: string) {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const days = Math.floor((Date.now() - t) / 86_400_000)
  if (days <= 0) return 'heute'
  if (days === 1) return 'gestern'
  if (days < 30) return `vor ${days} Tagen`
  return new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function DeckRow({ d, odd, open, onToggle }: { d: EdhrecUserDeck; odd: boolean; open?: boolean; onToggle?: () => void }) {
  const total = TYPES.reduce((s, t) => s + d.types[t.key], 0) || 1
  const mix = TYPES.filter((t) => d.types[t.key] > 0)
  const cls = clsx(
    'group grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-left text-sm transition hover:bg-white/[.05] md:grid-cols-[110px_96px_90px_minmax(140px,1fr)_minmax(0,1.2fr)_auto]',
    open ? 'bg-white/[.06]' : odd ? 'bg-white/[.015]' : 'bg-surface/40',
  )
  const content: ReactNode = (
    <>
      <span className="text-ink-2 md:order-none">{dateLabel(d.date)}</span>
      <span className="md:order-none">
        {d.bracket ? (
          <span className="rounded-full bg-gold/10 px-2 py-0.5 text-xs font-medium text-gold-2 ring-1 ring-gold/30" title={bracketInfo(d.bracket).name}>
            B{d.bracket} · {bracketInfo(d.bracket).name}
          </span>
        ) : (
          <span className="text-xs text-muted" title="Kein Bracket angegeben">
            –
          </span>
        )}
      </span>
      <span className="tabular-nums text-ink">{usd(d.price)}</span>
      <span className="flex h-2 w-full min-w-[120px] overflow-hidden rounded-full bg-surface-3" title={mix.map((t) => `${d.types[t.key]} ${t.label}`).join(' · ')}>
        {mix.map((t) => (
          <span key={t.key} style={{ width: `${(100 * d.types[t.key]) / total}%`, background: t.color }} className="h-full" />
        ))}
      </span>
      <span className="col-span-2 flex min-w-0 flex-wrap gap-1 md:col-span-1">
        {d.tags.slice(0, 4).map((t) => (
          <span key={t} className="truncate rounded-full bg-white/5 px-1.5 py-0.5 text-[11px] text-ink-2 ring-1 ring-line">
            {t}
          </span>
        ))}
        {d.salt != null && d.salt > 0 && <span className="text-[11px] text-muted" title="Salt-Summe aller Karten (wie sehr Gegner sie hassen)">Salt {Math.round(d.salt)}</span>}
      </span>
      {onToggle ? (
        <span className="hidden items-center gap-1 text-xs text-gold md:flex">
          {open ? 'Schließen' : 'Deckliste'} <ChevronDown size={13} className={clsx('transition', open && 'rotate-180')} />
        </span>
      ) : (
        <span className="hidden items-center gap-1 text-xs text-gold group-hover:underline md:flex">
          Deckliste <ExternalLink size={12} />
        </span>
      )}
    </>
  )
  if (onToggle)
    return (
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`pdeck-${d.hash}`} className={cls} title={open ? 'Deckliste schließen' : 'Deckliste anzeigen'}>
        {content}
      </button>
    )
  return (
    <a href={d.url} target="_blank" rel="noopener noreferrer" className={cls} title="Deckliste auf EDHREC öffnen">
      {content}
    </a>
  )
}

/** Full list of one player deck (through the deck proxy), with the same views as the average decks. */
function PlayerDeckBody({
  d,
  commander,
  view,
  onView,
  perRow,
  onPerRow,
}: {
  d: EdhrecUserDeck
  commander: string
  view: View
  onView: (v: View) => void
  perRow: number
  onPerRow: (n: number) => void
}) {
  const deck = useAsync(() => getPlayerDeckDetailed(d.hash), [d.hash])
  const navigate = useNavigate()
  const [busy, setBusy] = useState<'open' | 'print' | null>(null)
  const take = async (then: 'open' | 'print') => {
    setBusy(then)
    try {
      const { deck: saved, notFound } = await createDeckFromPlayerDeck(d, commander)
      if (notFound.length) toast.info(`${notFound.length} Karte(n) nicht gefunden: ${notFound.slice(0, 3).join(', ')}${notFound.length > 3 ? ' …' : ''}`)
      navigate(then === 'print' ? `/decks/${saved.id}/print` : `/decks/${saved.id}`)
    } catch (e) {
      toast.error(`Deck konnte nicht übernommen werden (${e instanceof Error ? e.message : 'Fehler'})`)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="border-t border-line bg-surface-2/40 p-3">
      {deck.error ? (
        <p className="text-sm text-muted">
          Die Liste konnte nicht geladen werden ({deck.error.message}).{' '}
          <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-gold hover:underline">
            Auf EDHREC öffnen
          </a>
        </p>
      ) : !deck.data ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted">
          <Spinner className="h-4 w-4" /> Lade Deckliste …
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="mr-auto text-xs text-muted">{deck.data.total} Karten</span>
            <Segmented<View>
              value={view}
              onChange={onView}
              size="sm"
              layoutId={`pdeck-view-${d.hash}`}
              options={[
                { value: 'images', label: 'Bilder', icon: <ImageIcon size={14} /> },
                { value: 'list', label: 'Liste', icon: <LayoutList size={14} /> },
              ]}
            />
            {view === 'images' && <PerRowSlider value={perRow} onChange={onPerRow} min={3} max={12} />}
            <Button size="sm" variant="primary" icon={<Download size={14} />} loading={busy === 'open'} disabled={!!busy} onClick={() => void take('open')}>
              Übernehmen
            </Button>
            <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={busy === 'print'} disabled={!!busy} onClick={() => void take('print')}>
              Drucken
            </Button>
            {deck.data.sourceUrl && (
              <a href={deck.data.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:text-ink" title="Originalliste des Spielers">
                Original <ExternalLink size={12} />
              </a>
            )}
            <a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:text-ink">
              EDHREC <ExternalLink size={12} />
            </a>
          </div>
          {view === 'images' ? (
            <DeckImageList groups={deck.data.groups} perRow={perRow} commanderIds={deck.data.commanderIds} commanderNames={deck.data.commanderNames} />
          ) : (
            <DeckTextList groups={[{ header: 'Commander', cards: deck.data.commanders.map((name) => ({ name, qty: 1, id: deck.data!.commanderIds[deck.data!.commanderNames.indexOf(name)] })) }, ...deck.data.groups]} />
          )}
        </>
      )}
    </div>
  )
}
