/**
 * "Für dich" – suggestions from a taste profile over ALL saved decks (see lib/taste.ts):
 *  - commanders that match your profile, with a match % and the reasons behind it
 *    (several of your decks point to it, same themes, same franchise …)
 *  - "Gleicher Stil, neue Farben" – same play style in colours you haven't played yet
 *  - high-synergy cards your most recent decks don't contain yet (one tap to add)
 * Works without any account or API key; the KI-Berater can refine further.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Check, ChevronDown, Info, Layers, Palette, Plus, RefreshCw, Sparkles, Wand2 } from 'lucide-react'
import { Carousel } from '@/components/ui/Carousel'
import { Spinner } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { ColorPips } from '@/components/cards/ColorPips'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { useDecks, type Deck } from '@/store/decks'
import { useUi } from '@/store/ui'
import { favPrintIds, usePrints } from '@/store/prints'
import { EDHREC_BRACKETS, EDHREC_THEMES, edhrecSlug, getTopCommanders } from '@/lib/edhrec'
import { bracketSignals, effectiveBracket, estimateBracket } from '@/lib/bracket'
import { getFranchise } from '@/lib/franchises'
import { profileStats } from '@/lib/profileStats'
import { SetIcon } from '@/components/cards/SetIcon'
import { getCardById, imageById } from '@/lib/scryfall'
import { computeTaste, readTasteCache, tasteKey, writeTasteCache, type CommanderMatch, type TasteProfile, type TasteProgress, type TasteResult } from '@/lib/taste'
import { ListCardTile, PerRowSlider, formatDecks, useEdhrecDeckCreate, usePerRow } from './shared'
import { CommanderDeckRow, ViewToggle, parseView } from './views'

// ------------------------------------------------------------------ data hook

type TasteListener = { onProgress: (p: TasteProgress) => void; onPartial: (r: TasteResult) => void }
/** One computation per deck set, shared by every mounted useTaste (Home hero + "Für dich"). */
let shared: { key: string; promise: Promise<TasteResult>; listeners: Set<TasteListener> } | null = null
function runTaste(key: string, decks: Deck[], force: boolean, l: TasteListener) {
  if (!shared || shared.key !== key || force) {
    const listeners = new Set<TasteListener>()
    const promise = computeTaste(decks, {
      onProgress: (p) => listeners.forEach((x) => x.onProgress(p)),
      onPartial: (r) => listeners.forEach((x) => x.onPartial(r)),
    })
    promise.then(writeTasteCache, () => {
      if (shared?.promise === promise) shared = null
    })
    shared = { key, promise, listeners }
  }
  const s = shared
  s.listeners.add(l)
  return { promise: s.promise, off: () => s.listeners.delete(l) }
}

export function useTaste(decks: Deck[], enabled: boolean) {
  const key = useMemo(() => tasteKey(decks), [decks])
  const [result, setResult] = useState<TasteResult | undefined>(() => readTasteCache(key))
  const [progress, setProgress] = useState<TasteProgress | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [tick, setTick] = useState(0)
  const decksRef = useRef(decks)
  decksRef.current = decks

  useEffect(() => {
    if (!enabled) return
    const cached = tick === 0 ? readTasteCache(key) : undefined
    if (cached) {
      setResult(cached)
      setProgress(undefined)
      return
    }
    let alive = true
    setError(undefined)
    const run = runTaste(key, decksRef.current, tick > 0, {
      onProgress: (p) => alive && setProgress(p),
      onPartial: (r) => alive && setResult(r),
    })
    run.promise
      .then((r) => alive && setResult(r))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setProgress(undefined))
    return () => {
      alive = false
      run.off()
    }
  }, [key, enabled, tick])

  return { result, progress, error, refresh: () => setTick((t) => t + 1) }
}

// ------------------------------------------------------------------ page section

export function ForYou({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate()
  const decks = useDecks((s) => s.decks)
  const hasDecks = decks.some((d) => d.commanders.length)
  const { result, progress, error, refresh } = useTaste(decks, hasDecks)
  const top = useAsync(() => getTopCommanders('week'), [], !hasDecks)
  const [params, setParams] = useSearchParams()
  const view = parseView(params.get('view'), 'spot')
  const setView = (v: string) => {
    const next = new URLSearchParams(params)
    if (v === 'spot') next.delete('view')
    else next.set('view', v)
    setParams(next, { replace: true })
  }
  const [perRow, setPerRow] = usePerRow('foryou', 6)
  const [deckPerRow, setDeckPerRow] = usePerRow('discover-deck', 10)
  const narrow = typeof window !== 'undefined' && window.innerWidth < 768

  if (!hasDecks)
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface/50 p-4 text-sm text-ink-2">
          <Sparkles size={18} className="text-gold" />
          <span className="flex-1">Speichere oder importiere ein Deck mit Commander – dann bauen wir daraus dein Profil und schlagen dir passende Commander und fehlende Karten vor.</span>
          <Link to="/decks?import=1" className="font-medium text-gold hover:underline">
            Deck importieren
          </Link>
          <Link to="/precons" className="font-medium text-gold hover:underline">
            Precon übernehmen
          </Link>
          <Link to="/advisor" className="font-medium text-gold hover:underline">
            KI-Berater
          </Link>
        </div>
        {top.data && (
          <>
            <div className="mb-2 text-sm font-medium text-muted">Solange: die beliebtesten Commander dieser Woche</div>
            <Carousel itemClassName="w-[38%] sm:w-[160px]">
              {top.data.slice(0, 16).map((c, i) => (
                <ListCardTile key={c.name} card={c} rank={c.rank} index={i} stat={formatDecks(c.numDecks)} onClick={() => navigate(`/commander/${edhrecSlug(c.name)}`)} />
              ))}
            </Carousel>
          </>
        )}
      </div>
    )

  if (!result)
    return error ? (
      <div className="rounded-2xl border border-line bg-surface/60 p-4 text-sm text-ink-2">
        Vorschläge konnten nicht geladen werden ({error}).{' '}
        <button type="button" onClick={refresh} className="font-medium text-gold hover:underline">
          Erneut versuchen
        </button>
      </div>
    ) : (
      <ProgressLine progress={progress ?? { step: 'Analysiere deine Decks …' }} />
    )

  const deckById = new Map(decks.map((d) => [d.id, d]))
  const perDeck = result.perDeck.map((p) => ({ deck: deckById.get(p.deckId), cards: p.cards })).filter((p): p is { deck: Deck; cards: typeof p.cards } => !!p.deck)

  if (compact)
    return (
      <div className="space-y-8">
        {result.matches.length > 0 && (
          <div>
            <SectionHead title="Commander, die zu dir passen" sub={profileLine(result.profile)} progress={progress} />
            <Carousel itemClassName="w-[38%] sm:w-[160px]">
              {result.matches.map((m, i) => (
                <ListCardTile
                  key={m.name}
                  card={m}
                  index={i}
                  onClick={() => navigate(`/commander/${edhrecSlug(m.name)}`)}
                  stat={<span className={clsx('font-semibold', m.rough ? 'text-muted' : 'text-gold-2')}>{m.rough ? '…' : `${m.percent} % Match`}</span>}
                  sub={<span className="line-clamp-2 text-muted">{m.reasons[0] ?? ''}</span>}
                />
              ))}
            </Carousel>
          </div>
        )}
        {perDeck.slice(0, 1).map((s) => (
          <MissingCards key={s.deck.id} deck={s.deck} cards={s.cards} />
        ))}
      </div>
    )

  return (
    <div className="space-y-10">
      <ProfilePanel profile={result.profile} decks={decks} onRefresh={refresh} busy={!!progress} />

      <section>
        <SectionHead title="Commander, die zu dir passen" sub="Sortiert nach Übereinstimmung mit allen deinen Decks" progress={progress} />
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <ViewToggle value={view} onChange={setView} layoutId="foryou-view" />
          {view === 'img' && <PerRowSlider value={perRow} onChange={setPerRow} min={2} max={10} />}
          {view === 'deck' && <PerRowSlider value={deckPerRow} onChange={setDeckPerRow} min={6} max={16} />}
        </div>
        {!result.matches.length ? (
          <p className="text-sm text-muted">Für deine Commander hat EDHREC noch keine Vergleichsdaten.</p>
        ) : view === 'img' ? (
          <div className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(${narrow ? Math.min(perRow, 3) : perRow}, minmax(0,1fr))` }}>
            {result.matches.map((m, i) => (
              <ListCardTile
                key={m.name}
                card={m}
                index={i}
                onClick={() => navigate(`/commander/${edhrecSlug(m.name)}`)}
                stat={<span className={clsx('font-semibold', m.rough ? 'text-muted' : 'text-gold-2')}>{m.rough ? '…' : `${m.percent} % Match`}</span>}
                sub={<span className="line-clamp-2 text-muted">{m.reasons[0] ?? ''}</span>}
              />
            ))}
          </div>
        ) : view === 'deck' ? (
          <div className="space-y-4">
            {result.matches.slice(0, 15).map((m) => (
              <CommanderDeckRow
                key={m.name}
                c={{ name: m.name, id: m.id, slug: edhrecSlug(m.name), numDecks: 0 }}
                perRow={narrow ? Math.min(deckPerRow, 6) : deckPerRow}
                badge={m.rough ? '…' : `${m.percent}%`}
                extra={
                  <ul className="space-y-1 text-xs text-ink-2">
                    {m.reasons.slice(0, 2).map((r) => (
                      <li key={r} className="flex gap-1.5">
                        <Check size={13} className="mt-px shrink-0 text-success" />
                        <span className="line-clamp-2">{r}</span>
                      </li>
                    ))}
                  </ul>
                }
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {result.matches.map((m, i) => (
              <MatchCard key={m.name} m={m} index={i} decks={deckById} />
            ))}
          </div>
        )}
      </section>

      {result.discovery.length > 0 && (
        <section>
          <div className="mb-3">
            <h3 className="flex items-center gap-2 text-base font-semibold">
              <Palette size={16} className="text-gold" /> Gleicher Stil, neue Farben
            </h3>
            <p className="text-xs text-muted">Passt zu deinen Themen – in Farben, die du noch nicht spielst</p>
          </div>
          <Carousel itemClassName="w-[38%] sm:w-[160px]">
            {result.discovery.map((m, i) => (
              <ListCardTile
                key={m.name}
                card={m}
                index={i}
                onClick={() => navigate(`/commander/${edhrecSlug(m.name)}`)}
                stat={
                  <span className="inline-flex items-center gap-1">
                    <span className="font-semibold text-gold-2">{m.percent} %</span>
                    <ColorPips colors={m.colors} size={11} />
                  </span>
                }
                sub={<span className="line-clamp-2 text-muted">{m.themes.length ? `Themen: ${m.themes.join(', ')}` : m.reasons[0]}</span>}
              />
            ))}
          </Carousel>
        </section>
      )}

      {perDeck.map((s) => (
        <MissingCards key={s.deck.id} deck={s.deck} cards={s.cards} />
      ))}
    </div>
  )
}

function profileLine(p: TasteProfile) {
  const n = p.decks.length
  const t = p.themes.slice(0, 2).map((x) => x.label)
  return `Aus ${n} ${n === 1 ? 'Deck' : 'Decks'}${t.length ? ` · ${t.join(', ')}` : ''}`
}

function SectionHead({ title, sub, progress }: { title: string; sub?: string; progress?: TasteProgress }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-base font-semibold">{title}</h3>
        {progress ? <ProgressLine progress={progress} small /> : sub && <p className="truncate text-xs text-muted">{sub}</p>}
      </div>
      <Link to="/advisor" className="flex shrink-0 items-center gap-1 whitespace-nowrap text-sm text-gold hover:underline">
        <Wand2 size={14} /> <span className="max-sm:hidden">Mit KI verfeinern</span>
        <span className="sm:hidden">KI-Berater</span>
      </Link>
    </div>
  )
}

function ProgressLine({ progress, small }: { progress: TasteProgress; small?: boolean }) {
  return (
    <div className={clsx('flex items-center gap-2 text-muted', small ? 'text-xs' : 'py-6 text-sm')}>
      <Spinner className={small ? 'h-3 w-3' : 'h-4 w-4'} />
      <span className="truncate">
        {progress.step}
        {progress.total ? ` ${progress.done ?? 0}/${progress.total}` : ''}
      </span>
    </div>
  )
}

// ------------------------------------------------------------------ profile

function ProfilePanel({ profile, decks, onRefresh, busy }: { profile: TasteProfile; decks: Deck[]; onRefresh: () => void; busy: boolean }) {
  const [how, setHow] = useState(false)
  const maxShare = Math.max(...profile.themes.map((t) => t.share), 0.01)
  const missing = profile.decks.filter((d) => !d.found)
  return (
    <section className="panel overflow-hidden p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-gold">Dein Commander-Profil</div>
          <p className="mt-1 text-sm text-ink-2">
            Aus {profile.decks.length} {profile.decks.length === 1 ? 'Deck' : 'Decks'}{profile.franchises.length > 0 && <> · Franchises: {profile.franchises.slice(0, 3).map((f) => f.name).join(', ')}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setHow((v) => !v)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-ink-2 ring-1 ring-line hover:text-ink hover:ring-line-strong">
            <Info size={13} /> So funktioniert's
          </button>
          <button type="button" onClick={onRefresh} disabled={busy} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-ink-2 ring-1 ring-line hover:text-ink hover:ring-line-strong disabled:opacity-50">
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Neu berechnen
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-5 md:grid-cols-[1fr_auto]">
        <div>
          <div className="mb-2 text-xs text-muted">Deine Themen (nach EDHREC)</div>
          <div className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {profile.themes.slice(0, 8).map((t) => (
              <div key={t.slug} className="flex items-center gap-2 text-sm" title={t.decks.length ? `In: ${t.decks.join(', ')}` : undefined}>
                <span className="w-32 shrink-0 truncate text-ink-2">{t.label}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <motion.span className="block h-full rounded-full bg-gradient-to-r from-gold-deep to-gold-2" initial={{ width: 0 }} animate={{ width: `${(t.share / maxShare) * 100}%` }} transition={{ duration: 0.6 }} />
                </span>
                <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted">{Math.round(t.share * 100)} %</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-xs text-muted">Farben (Anteil der Decks)</div>
          <div className="flex gap-3">
            {(['W', 'U', 'B', 'R', 'G'] as const).map((c) => (
              <div key={c} className={clsx('flex flex-col items-center gap-1', !profile.colors[c] && 'opacity-35')} title="Anteil deiner Decks mit dieser Farbe">
                <ManaSymbol symbol={`{${c}}`} size={22} />
                <span className="text-[11px] tabular-nums text-muted">{Math.round((profile.colors[c] ?? 0) * 100)} %</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ProfileInsights profile={profile} decks={decks} />

      <AnimatePresence initial={false}>
        {how && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm text-ink-2">
              <p>Alles wird lokal in deinem Browser berechnet, aus den öffentlichen Daten von EDHREC (wie oft Karten und Themen in echten Decks vorkommen). Ein Konto oder API-Key ist nicht nötig.</p>
              <ul className="list-disc space-y-1 pl-5 text-ink-2">
                <li>
                  <b className="text-ink">Ähnliche Commander (34 %):</b> EDHREC nennt zu jedem deiner Commander ähnliche. Wird ein Commander von <i>mehreren</i> deiner Decks genannt, zählt das deutlich mehr.
                </li>
                <li>
                  <b className="text-ink">Themen (32 %):</b> Aus allen deinen Commandern entsteht ein Themen-Mix (z. B. Tokens, +1/+1-Marken). Jeder Kandidat wird damit verglichen.
                </li>
                <li>
                  <b className="text-ink">Franchise (16 %):</b> Aus welchen Welten deine Decks stammen – Commander und die Drucke, die du selbst gewählt hast (Druckauswahl, Lieblingsdrucke, Franchise-Umwandlung, importierte Listen; automatisch gesetzte Drucke zählen nicht) (z. B. Final Fantasy, Warhammer 40K, Innistrad). Beliebte Commander deiner stärksten Franchises kommen als Kandidaten dazu. Ohne Franchise-Decks verteilt sich das Gewicht auf Ähnlichkeit und Themen. Welche Karten du schon hast, zählt nicht – du druckst sie ja ohnehin.
                </li>
                <li>
                  <b className="text-ink">Gegenseitig ähnlich (9 %), Farben (6 %), Datenmenge (3 %).</b>
                </li>
              </ul>
              <p className="text-muted">
                Genutzt: die {profile.decks.length} zuletzt bearbeiteten bzw. favorisierten Decks (max. 12), Ergebnis 12 Stunden zwischengespeichert.
                {missing.length > 0 && ` Ohne EDHREC-Daten: ${missing.map((d) => d.commander).join(', ')}.`}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

// ------------------------------------------------------------------ profile insights

const TYPE_COLORS: Record<string, string> = {
  creature: 'bg-[#7fb069]',
  spell: 'bg-[#5b9bd5]',
  artifact: 'bg-[#a8a8b3]',
  enchantment: 'bg-[#c39bd3]',
  planeswalker: 'bg-[#e0a458]',
  land: 'bg-[#8d6e63]',
}

function InsightBox({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx('rounded-xl bg-surface-2/60 p-3 ring-1 ring-line', className)}>
      <div className="mb-2 text-xs text-muted">{title}</div>
      {children}
    </div>
  )
}

function ProfileInsights({ profile, decks }: { profile: TasteProfile; decks: Deck[] }) {
  const favs = usePrints((s) => s.favs)
  const stats = useMemo(() => profileStats(decks, (d) => effectiveBracket(d, estimateBracket(bracketSignals(d))), favPrintIds()), [decks, favs])
  const themeSlugs = new Set(profile.themes.filter((t) => t.share >= 0.04).map((t) => t.slug))
  const newThemes = EDHREC_THEMES.filter((t) => !themeSlugs.has(t.slug)).slice(0, 8)
  const maxBracket = Math.max(1, ...Object.values(stats.brackets))
  const printed = stats.topSets.length > 0
  return (
    <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {stats.creatureTypes.length > 0 && (
        <InsightBox title="Lieblings-Kreaturentypen">
          <div className="flex flex-wrap gap-1.5">
            {stats.creatureTypes.map((t, i) => (
              <span key={t.type} className={clsx('rounded-full px-2 py-0.5 text-xs ring-1', i < 3 ? 'bg-gold/10 text-gold-2 ring-gold/30' : 'bg-white/5 text-ink-2 ring-line')} title={`${t.cards} Karten in ${t.decks} ${t.decks === 1 ? 'Deck' : 'Decks'}`}>
                {t.type} <span className="text-muted">{t.cards}</span>
              </span>
            ))}
          </div>
        </InsightBox>
      )}

      <InsightBox title="Spielstil">
        <div className="mb-2 flex items-baseline gap-4 text-sm">
          <span>
            <b className="text-lg font-semibold tabular-nums text-ink">{stats.avgMv.toFixed(2).replace('.', ',')}</b> <span className="text-xs text-muted">Ø Manawert</span>
          </span>
          {stats.partnerDecks > 0 && (
            <span className="text-xs text-muted">
              {stats.partnerDecks} {stats.partnerDecks === 1 ? 'Deck' : 'Decks'} mit zwei Commandern
            </span>
          )}
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-surface-3">
          {stats.typeMix.filter((t) => t.share > 0).map((t) => (
            <span key={t.key} className={TYPE_COLORS[t.key]} style={{ width: `${t.share * 100}%` }} title={`${t.label}: ${Math.round(t.share * 100)} %`} />
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-ink-2">
          {stats.typeMix.map((t) => (
            <span key={t.key} className="flex items-center gap-1.5">
              <span className={clsx('h-2 w-2 shrink-0 rounded-full', TYPE_COLORS[t.key])} />
              <span className="truncate">{t.label}</span>
              <span className="ml-auto tabular-nums text-muted">{Math.round(t.share * 100)} %</span>
            </span>
          ))}
        </div>
      </InsightBox>

      <InsightBox title="Brackets deiner Decks">
        <div className="flex h-20 items-end gap-2">
          {([1, 2, 3, 4, 5] as const).map((b) => (
            <div key={b} className="flex flex-1 flex-col items-center gap-1" title={`Bracket ${b}: ${stats.brackets[b]} ${stats.brackets[b] === 1 ? 'Deck' : 'Decks'}`}>
              <span className="text-[11px] tabular-nums text-muted">{stats.brackets[b] || ''}</span>
              <span className={clsx('w-full rounded-t-md', stats.brackets[b] ? 'bg-gradient-to-t from-gold-deep to-gold-2' : 'bg-surface-3')} style={{ height: `${Math.max(4, (stats.brackets[b] / maxBracket) * 48)}px` }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-2 text-center text-[11px] text-muted">
          {EDHREC_BRACKETS.map((b) => (
            <span key={b.value} className="flex-1 truncate" title={b.label}>
              {b.n}
            </span>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-muted">Gewähltes Bracket oder Schätzung aus den Karten</p>
      </InsightBox>

      {printed && (
        <InsightBox title="Deine Drucke">
          <div className="space-y-1">
            {stats.eras.map((e) => (
              <div key={e.key} className="flex items-center gap-2 text-[11px]">
                <span className="w-36 shrink-0 truncate text-ink-2">{e.label}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-gold/80" style={{ width: `${e.share * 100}%` }} />
                </span>
                <span className="w-8 text-right tabular-nums text-muted">{Math.round(e.share * 100)} %</span>
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {stats.topSets.map((s) => (
              <Link key={s.code} to={`/sets/${s.code}`} className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-ink-2 ring-1 ring-line hover:text-gold-2" title={`${s.name}: ${s.cards} Karten`}>
                <SetIcon code={s.code} size={12} rarity="rare" /> <span className="max-w-[9rem] truncate">{s.name}</span> <span className="text-muted">{s.cards}</span>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            {[
              stats.fromChosen ? `Aus ${stats.chosenPrints} selbst gewählten Drucken` : stats.chosenPrints ? `Erst ${stats.chosenPrints} Drucke selbst gewählt – hier zählen noch alle` : 'Noch keine Drucke selbst gewählt – hier zählen die automatisch gewählten',
              stats.ownArtworks ? `${stats.ownArtworks} eigene Artworks` : '',
              stats.secretLair ? `${stats.secretLair} Secret-Lair-Drucke` : '',
              stats.foils ? `${stats.foils} Foils` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </InsightBox>
      )}

      {profile.franchises.length > 0 && (
        <InsightBox title="Deine Franchises">
          <div className="space-y-1">
            {profile.franchises.map((f) => {
              const fr = getFranchise(f.id)
              return (
                <Link key={f.id} to={`/discover?fr=${f.id}`} className="flex items-center gap-2 rounded-md text-[11px] hover:text-gold-2" title={`In: ${f.decks.join(', ')}`}>
                  {fr && <SetIcon code={fr.icon} size={13} rarity="mythic" />}
                  <span className="w-32 shrink-0 truncate text-ink-2">{f.name}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                    <span className="block h-full rounded-full bg-gold/80" style={{ width: `${f.share * 100}%` }} />
                  </span>
                  <span className="w-12 shrink-0 text-right text-muted">{f.decks.length} {f.decks.length === 1 ? 'Deck' : 'Decks'}</span>
                </Link>
              )
            })}
          </div>
        </InsightBox>
      )}

      {(stats.untriedColors.length > 0 || newThemes.length > 0) && (
        <InsightBox title="Noch nicht ausprobiert" className={clsx(profile.franchises.length > 0 && printed ? 'md:col-span-2 xl:col-span-1' : '')}>
          {stats.untriedColors.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {stats.untriedColors.slice(0, 8).map((c) => (
                <Link key={c.key} to={`/discover?c=${c.key}`} className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-ink-2 ring-1 ring-line hover:text-gold-2 hover:ring-gold/40">
                  <ColorPips colors={c.colors} size={11} /> {c.name}
                </Link>
              ))}
              {stats.untriedColors.length > 8 && <span className="self-center text-[11px] text-muted">+{stats.untriedColors.length - 8}</span>}
            </div>
          )}
          {newThemes.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {newThemes.map((t) => (
                <Link key={t.slug} to={`/discover?theme=${t.slug}`} className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-ink-2 ring-1 ring-line hover:text-gold-2 hover:ring-gold/40">
                  {t.label}
                </Link>
              ))}
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted">Farbkombinationen und Themen, die in deinen Decks fehlen – antippen zum Entdecken.</p>
        </InsightBox>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ match card

const PARTS: { key: keyof CommanderMatch['parts']; label: string }[] = [
  { key: 'similar', label: 'Ähnlich zu deinen Commandern' },
  { key: 'themes', label: 'Themen-Übereinstimmung' },
  { key: 'franchise', label: 'Dein Franchise' },
  { key: 'mutual', label: 'Gegenseitig ähnlich' },
  { key: 'colors', label: 'Deine Farben' },
]

function MatchCard({ m, index, decks }: { m: CommanderMatch; index: number; decks: Map<string, Deck> }) {
  const openCard = useUi((s) => s.openCard)
  const { create, isBusy } = useEdhrecDeckCreate()
  const [open, setOpen] = useState(false)
  const slug = edhrecSlug(m.name)
  return (
    <motion.article
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 10) * 0.04 }}
      className={clsx('panel flex gap-3 p-3 md:gap-4', m.rough && 'opacity-80')}
    >
      <div className="relative w-28 shrink-0 md:w-32">
        <CardImage card={{ name: m.name, id: m.id, image: m.id ? imageById(m.id) : undefined }} onClick={() => openCard({ name: m.name, id: m.id })} />
        <span className="absolute -left-1.5 -top-1.5 grid h-10 w-10 place-items-center rounded-full bg-bg text-xs font-bold text-gold-2 shadow-lg ring-2 ring-gold/60">
          {m.rough ? <Spinner className="h-3.5 w-3.5" /> : `${m.percent}%`}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          <Link to={`/commander/${slug}`} className="line-clamp-2 min-w-0 flex-1 font-semibold leading-snug hover:text-gold-2" title={m.name}>
            {m.name}
          </Link>
          {m.colors.length > 0 && <ColorPips colors={m.colors} size={14} />}
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <motion.div className="h-full rounded-full bg-gradient-to-r from-gold-deep to-gold-2" initial={{ width: 0 }} animate={{ width: `${m.rough ? 20 : m.percent}%` }} transition={{ duration: 0.7, delay: 0.1 }} />
        </div>

        <ul className="mt-2 space-y-1 text-xs text-ink-2">
          {m.reasons.slice(0, 3).map((r) => (
            <li key={r} className="flex gap-1.5">
              <Check size={13} className="mt-px shrink-0 text-success" />
              <span className="line-clamp-2">{r}</span>
            </li>
          ))}
        </ul>

        {m.franchise && (
          <span className="mt-2 inline-flex w-fit items-center rounded-full bg-gold/10 px-2 py-0.5 text-[11px] text-gold-2 ring-1 ring-gold/30">{m.franchise}</span>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-xs">
          <button type="button" onClick={() => create(m.name, undefined, undefined, 'stay')} disabled={isBusy(m.name, undefined, 'stay')} className="inline-flex items-center gap-1 font-medium text-gold hover:underline disabled:opacity-50">
            {isBusy(m.name, undefined, 'stay') ? <Spinner className="h-3 w-3" /> : <Layers size={13} />} Durchschnittsdeck speichern
          </button>
          {!m.rough && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-0.5 text-muted hover:text-ink">
              Warum? <ChevronDown size={13} className={clsx('transition', open && 'rotate-180')} />
            </button>
          )}
          {m.numDecks != null && <span className="ml-auto text-muted">{formatDecks(m.numDecks)}</span>}
        </div>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="mt-2 space-y-1.5 border-t border-line pt-2">
                {PARTS.map((p) => (
                  <div key={p.key} className="flex items-center gap-2 text-[11px]">
                    <span className="w-40 shrink-0 truncate text-muted">{p.label}</span>
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
                      <span className="block h-full rounded-full bg-gold/80" style={{ width: `${Math.round(m.parts[p.key] * 100)}%` }} />
                    </span>
                    <span className="w-8 text-right tabular-nums text-muted">{Math.round(m.parts[p.key] * 100)}</span>
                  </div>
                ))}
                {m.via.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {m.via.map((v) => (
                      <Link key={v.deckId} to={`/decks/${v.deckId}`} className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] text-ink-2 hover:text-gold-2" title={`EDHREC-Platz ${v.rank} bei ${v.commander}`}>
                        {decks.get(v.deckId)?.name ?? v.deck} · #{v.rank}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.article>
  )
}

// ------------------------------------------------------------------ missing cards

function MissingCards({ deck, cards }: { deck: Deck; cards: { id?: string; name: string; inclusion?: number; synergy?: number }[] }) {
  const addCard = useDecks((st) => st.addCard)
  const [added, setAdded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const add = async (id: string | undefined, name: string) => {
    if (!id) return
    setBusy(name)
    try {
      const card = await getCardById(id)
      addCard(deck.id, card)
      setAdded((a) => new Set(a).add(name))
      toast.success(`${name} → „${deck.name}“`)
    } catch {
      toast.error(`${name} konnte nicht geladen werden`)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div>
      <div className="mb-3">
        <h3 className="text-base font-semibold">
          Fehlt in{' '}
          <Link to={`/decks/${deck.id}`} className="text-gold hover:underline">
            „{deck.name}“
          </Link>
        </h3>
        <p className="text-xs text-muted">Hohe Synergie mit {deck.commanders[0].name} laut EDHREC – tippe auf + zum Hinzufügen</p>
      </div>
      <Carousel itemClassName="w-[38%] sm:w-[150px]">
        {cards.map((c, i) => (
          <ListCardTile
            key={c.name}
            card={c}
            index={i}
            stat={
              <>
                {c.inclusion != null && `${c.inclusion} % der Decks`}
                {c.synergy != null && c.synergy > 0.01 && <span className="ml-1 text-success">+{Math.round(c.synergy * 100)} %</span>}
              </>
            }
            action={
              <button
                type="button"
                aria-label={`${c.name} hinzufügen`}
                onClick={() => add(c.id, c.name)}
                disabled={added.has(c.name) || busy === c.name}
                className={added.has(c.name) ? 'grid h-9 w-9 place-items-center rounded-full bg-success text-[#06251a] shadow-lg' : 'grid h-9 w-9 place-items-center rounded-full bg-gold text-on-gold shadow-lg transition hover:brightness-110 active:scale-90'}
              >
                {busy === c.name ? <Spinner className="h-4 w-4" /> : added.has(c.name) ? <Check size={18} /> : <Plus size={18} />}
              </button>
            }
          />
        ))}
      </Carousel>
    </div>
  )
}
