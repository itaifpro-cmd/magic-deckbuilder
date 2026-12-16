/**
 * „Spielstil“ eines Decks für Einsteiger: Spielweise (Aggro, Midrange, Kontrolle, Ramp, Combo),
 * die wichtigsten Themen mit kurzer Erklärung und Beispielkarten sowie Tempo, Interaktion und
 * Komplexität als einfache Balken. Gelesen aus den Kartentexten (lib/playstyle), daher „geschätzt“.
 * Genutzt im Deck-Editor, in der Deck-Ansicht (geteilte und Spieler-Decks) und bei den Precons.
 */
import { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Compass, Puzzle, Scale, Shield, Swords, TrendingUp } from 'lucide-react'
import { getCardsByIdentifiers, type ScryfallCard } from '@/lib/scryfall'
import { analyzePlaystyle, ARCHETYPES, meterLevel, playstyleCard, type ArchetypeId, type Meter, type Playstyle, type PlaystyleSummary } from '@/lib/playstyle'
import type { DeckCard } from '@/store/decks'
import { useUi } from '@/store/ui'

const OPEN_KEY = 'mf-playstyle-open'
/** ab so vielen Karten (ohne Commander) lohnt sich eine Einschätzung */
const MIN_CARDS = 25

export const ARCHETYPE_ICON: Record<ArchetypeId, typeof Swords> = {
  aggro: Swords,
  midrange: Scale,
  control: Shield,
  ramp: TrendingUp,
  combo: Puzzle,
}

/** Lädt die Kartentexte (meist aus dem Karten-Cache) und schätzt den Spielstil. */
export function usePlaystyle(commanders: DeckCard[], cards: DeckCard[], opts: { combos?: number } = {}) {
  const ids = useMemo(() => [...new Set([...commanders, ...cards].map((c) => c.id))].sort(), [commanders, cards])
  const idKey = ids.join(',')
  const [byId, setById] = useState<Map<string, ScryfallCard>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!ids.length) return
    let alive = true
    setFailed(false)
    getCardsByIdentifiers(ids.map((id) => ({ id })))
      .then(({ cards: res }) => {
        if (!alive) return
        const m = new Map<string, ScryfallCard>()
        res.forEach((c, i) => c && m.set(ids[i], c))
        setById(m)
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [idKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = cards.reduce((s, c) => s + c.qty, 0)
  const playstyle = useMemo<Playstyle | undefined>(() => {
    if (!byId || total < MIN_CARDS) return undefined
    const input = [
      ...commanders.map((c) => [c, true] as const),
      ...cards.map((c) => [c, false] as const),
    ].flatMap(([c, cmd]) => {
      const sc = byId.get(c.id)
      return sc ? [playstyleCard(sc, cmd ? 1 : c.qty, cmd)] : []
    })
    return input.length ? analyzePlaystyle(input, { combos: opts.combos }) : undefined
  }, [byId, commanders, cards, total, opts.combos])

  return { playstyle, loading: !byId && !failed && total >= MIN_CARDS, tooFew: total < MIN_CARDS, failed }
}

export function PlaystylePanel({
  commanders,
  cards,
  combos,
  onCard,
  className,
}: {
  commanders: DeckCard[]
  cards: DeckCard[]
  /** Zwei-Karten-Combos im Deck (aus der Bracket-Erkennung), falls bekannt */
  combos?: number
  /** Klick auf eine Beispielkarte – Standard: Kartendetails öffnen */
  onCard?: (c: DeckCard) => void
  className?: string
}) {
  const { playstyle: p, loading, tooFew, failed } = usePlaystyle(commanders, cards, { combos })
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1')
  const toggle = () =>
    setOpen((v) => {
      try {
        localStorage.setItem(OPEN_KEY, v ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !v
    })
  const byId = useMemo(() => new Map([...commanders, ...cards].map((c) => [c.id, c])), [commanders, cards])
  const show = (id: string) => {
    const c = byId.get(id)
    if (!c) return
    if (onCard) onCard(c)
    else useUi.getState().openCard({ name: c.name, id: c.id })
  }

  if (failed || (tooFew && !cards.length)) return null
  if (tooFew)
    return (
      <div className={clsx('flex items-center gap-2 rounded-xl bg-white/[.03] px-3 py-2 text-xs text-muted ring-1 ring-line', className)}>
        <Compass size={14} className="text-gold" /> Ab etwa {MIN_CARDS} Karten zeigt sich hier der Spielstil des Decks.
      </div>
    )
  if (loading || !p)
    return (
      <div className={clsx('rounded-2xl bg-white/[.03] p-4 ring-1 ring-line', className)} aria-busy="true">
        <div className="skeleton h-4 w-40 rounded" />
        <div className="skeleton mt-3 h-5 w-full max-w-lg rounded" />
        <div className="skeleton mt-3 h-3 w-full max-w-md rounded" />
      </div>
    )

  const Icon = ARCHETYPE_ICON[p.archetype.id]
  return (
    <section className={clsx('rounded-2xl bg-white/[.03] p-4 ring-1 ring-line', className)} aria-label="Spielstil">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Compass size={14} className="text-gold" />
            <span className="font-medium uppercase tracking-wider">Spielstil</span>
            <span title="Aus den Kartentexten geschätzt – das Deck kann sich am Tisch auch anders spielen.">· geschätzt</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/12 px-3 py-1 text-sm font-semibold text-gold-2 ring-1 ring-gold/35">
              <Icon size={15} /> {p.archetype.label}
            </span>
            {p.secondary && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-xs text-ink-2 ring-1 ring-line">
                mit {p.secondary.label}-Einschlag
              </span>
            )}
            {p.themes.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => !open && toggle()}
                title={t.text}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink ring-1 ring-line transition hover:ring-gold/40"
              >
                <StrengthDots value={t.strength} />
                {t.label}
              </button>
            ))}
          </div>
          <p className="mt-2 max-w-3xl text-sm text-ink-2">{p.archetype.text}</p>
        </div>
        <div className="grid shrink-0 grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3 lg:w-[380px] lg:grid-cols-1 lg:gap-2">
          <MeterRow name="Tempo" meter={p.speed} hint="Wie früh das Deck Druck macht" />
          <MeterRow name="Interaktion" meter={p.interaction} hint="Wie sehr das Deck die Gegner stört (Entfernung, Konter, Massenvernichtung)" />
          <MeterRow name="Komplexität" meter={p.complexity} hint="Wie viele Auslöser und Fähigkeiten man im Blick behalten muss" />
        </div>
      </div>

      {p.themes.length > 0 && (
        <button type="button" onClick={toggle} aria-expanded={open} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-gold-2 hover:underline">
          {open ? 'Weniger anzeigen' : 'Was heißt das? Themen erklärt'}
          <ChevronDown size={14} className={clsx('transition', open && 'rotate-180')} />
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {p.themes.map((t) => (
                <div key={t.id} className="rounded-xl bg-surface p-3 ring-1 ring-line">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {t.label}
                    {t.commander && <span className="rounded-full bg-gold/12 px-2 py-0.5 text-[10px] font-medium text-gold-2 ring-1 ring-gold/30">Commander</span>}
                    <span className="ml-auto">
                      <StrengthDots value={t.strength} />
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-2">{t.text}</p>
                  {t.cards.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {t.cards.slice(0, 6).map((c) => {
                        const dc = byId.get(c.id)
                        return (
                          <button key={c.id} type="button" onClick={() => show(c.id)} title={`${c.name} – ansehen`} className="rounded-[4.75%/3.5%] transition hover:-translate-y-0.5 hover:ring-2 hover:ring-gold">
                            {dc?.image ? <img src={dc.image} alt={c.name} loading="lazy" className="card-frame w-11 rounded-[4.75%/3.5%]" /> : <span className="block px-2 py-1 text-[11px]">{c.name}</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-muted">
              Spielweisen: <b className="font-medium text-ink-2">Aggro</b> greift früh an, <b className="font-medium text-ink-2">Midrange</b> ist ausgewogen,{' '}
              <b className="font-medium text-ink-2">Kontrolle</b> stört und gewinnt spät, <b className="font-medium text-ink-2">Ramp</b> beschleunigt Mana für große Zauber,{' '}
              <b className="font-medium text-ink-2">Combo</b> gewinnt mit Kartenkombinationen. Geschätzt aus {p.stats.nonland} Nicht-Land-Karten.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

function StrengthDots({ value }: { value: number }) {
  const n = value >= 0.8 ? 3 : value >= 0.55 ? 2 : 1
  return (
    <span className="inline-flex gap-0.5" aria-label={['schwach', 'deutlich', 'stark'][n - 1]} title={['Nebenthema', 'Deutliches Thema', 'Hauptthema'][n - 1]}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={clsx('h-1.5 w-1.5 rounded-full', i <= n ? 'bg-gold' : 'bg-white/15')} />
      ))}
    </span>
  )
}

function MeterRow({ name, meter, hint }: { name: string; meter: Meter; hint: string }) {
  return (
    <div title={`${hint}. ${meter.text}`} className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted">{name}</span>
        <span className="truncate font-medium text-ink-2">{meter.label}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-gold/80" style={{ width: `${Math.max(6, Math.round(meter.value * 100))}%` }} />
      </div>
    </div>
  )
}

/**
 * Kurzform für Kacheln und Listen: Spielweise + die ersten Themen.
 * `tone="overlay"` für Chips auf Bildern (dunkler Hintergrund).
 */
export function PlaystyleChips({ summary: p, themes = 2, tone = 'plain', className }: { summary: PlaystyleSummary; themes?: number; tone?: 'plain' | 'overlay'; className?: string }) {
  const a = ARCHETYPES[p.a]
  const Icon = ARCHETYPE_ICON[p.a]
  const easy = meterLevel(p.c / 100) === 0
  const title = [
    `${a.label}${p.b ? ` mit ${ARCHETYPES[p.b].label}-Einschlag` : ''}: ${a.text}`,
    p.t.length ? `Themen: ${p.t.map((t) => t[1]).join(', ')}` : '',
    easy ? 'Einsteigerfreundlich: wenige Auslöser und Fähigkeiten.' : '',
  ]
    .filter(Boolean)
    .join('\n')
  const base = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] leading-4'
  return (
    <div className={clsx('flex min-w-0 flex-wrap gap-1', className)} title={title}>
      <span className={clsx(base, 'font-semibold', tone === 'overlay' ? 'bg-black/60 text-gold-2 ring-1 ring-gold/40 backdrop-blur' : 'bg-gold/12 text-gold-2 ring-1 ring-gold/30')}>
        <Icon size={11} /> {a.label}
        {p.b && <span className="font-normal opacity-75">+ {ARCHETYPES[p.b].label}</span>}
      </span>
      {p.t.slice(0, themes).map(([id, label]) => (
        <span key={id} className={clsx(base, tone === 'overlay' ? 'bg-black/55 text-white/85 ring-1 ring-white/15 backdrop-blur' : 'bg-white/5 text-ink-2 ring-1 ring-line')}>
          {label}
        </span>
      ))}
    </div>
  )
}
