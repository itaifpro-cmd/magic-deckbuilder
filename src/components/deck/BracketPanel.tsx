/**
 * Commander bracket of a deck: chip for the editor header + a sheet that explains the estimate,
 * lists the five brackets and lets the owner pick the bracket the deck is meant for.
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { AlertTriangle, Check, ExternalLink, Gauge, Infinity as InfinityIcon, Info, Sparkles } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Spinner } from '@/components/ui/controls'
import { BRACKETS, bracketInfo, rangeLabel, useDeckBracket, type BracketReason, type DeckCombo } from '@/lib/bracket'
import { useDecks, type BracketLevel, type Deck, type DeckCard } from '@/store/decks'

type BracketState = ReturnType<typeof useDeckBracket>

/** Header chip: "Bracket 3 · Upgraded" (own choice) or "Bracket 1–2 · geschätzt". */
export function BracketChip({ state, onOpen, className }: { state: BracketState; onOpen: () => void; className?: string }) {
  const { estimate, target, conflicts } = state
  const shown = target ?? estimate.bracket
  const tooHigh = !!target && conflicts.length > 0
  const label = target ? `Bracket ${target}` : `Bracket ${rangeLabel(estimate)}`
  return (
    <button
      type="button"
      onClick={onOpen}
      className={clsx(
        'flex items-center gap-1.5 rounded-full px-3 py-1 ring-1 transition',
        tooHigh ? 'bg-gold/10 text-gold-2 ring-gold/40 hover:bg-gold/15' : 'bg-white/5 text-ink ring-line hover:bg-white/8 hover:ring-line-strong',
        className,
      )}
      title={target ? `Ziel: Bracket ${target} · Schätzung aus den Karten: ${rangeLabel(estimate)}` : 'Aus den Karten geschätzt – klicken für Details und um ein Ziel festzulegen'}
    >
      {tooHigh ? <AlertTriangle size={14} /> : <Gauge size={14} className="text-gold" />}
      <span className="font-semibold">{label}</span>
      <span className="text-muted">· {target ? bracketInfo(shown).name : 'geschätzt'}</span>
      {state.combosLoading && <Spinner className="h-3 w-3" />}
    </button>
  )
}

/** Small round badge for deck tiles ("B3", gold when chosen by the owner). */
export function BracketBadge({ state, className }: { state: BracketState; className?: string }) {
  const { estimate, target, conflicts } = state
  const text = target ? String(target) : rangeLabel(estimate)
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums backdrop-blur',
        target ? (conflicts.length ? 'bg-gold/80 text-on-gold' : 'bg-black/60 text-gold-2 ring-1 ring-gold/50') : 'bg-black/60 text-white/85',
        className,
      )}
      title={target ? `Bracket ${target} (${bracketInfo(target).name})${conflicts.length ? ` – ${conflicts.length} Karte(n) passen nicht` : ''}` : `Geschätztes Bracket ${rangeLabel(estimate)}`}
    >
      <Gauge size={10} /> B{text}
    </span>
  )
}

export function BracketSheet({
  deck,
  state,
  open,
  onClose,
  onJump,
  readOnly,
}: {
  deck: Deck
  state: BracketState
  open: boolean
  onClose: () => void
  onJump?: (c: DeckCard) => void
  /** someone else's deck: show the estimate only, no target to choose */
  readOnly?: boolean
}) {
  const updateDeck = useDecks((s) => s.updateDeck)
  const { estimate, target, conflicts, combosLoading, combosFailed, signals } = state
  const setTarget = (n: BracketLevel | undefined) => updateDeck(deck.id, { bracket: n })
  const jump = onJump
    ? (c: DeckCard) => {
        onClose()
        onJump(c)
      }
    : undefined
  const byName = new Map([...deck.commanders, ...deck.cards].map((c) => [c.name.split(' // ')[0].toLowerCase(), c]))
  const cardOf = (n: string) => byName.get(n.split(' // ')[0].toLowerCase())

  return (
    <Sheet open={open} onClose={onClose} title="Commander-Bracket" wide>
      <div className="space-y-6">
        {/* ------------------------------------------------ estimate */}
        <section className="rounded-2xl bg-surface-2 p-4 ring-1 ring-line">
          <div className="flex items-start gap-3">
            <span className="grid h-14 min-w-14 place-items-center rounded-xl bg-gold/15 px-2 text-xl font-bold text-gold-2 ring-1 ring-gold/30">{rangeLabel(estimate)}</span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium uppercase tracking-wider text-gold">Aus den Karten geschätzt</div>
              <div className="text-base font-semibold">
                Bracket {rangeLabel(estimate)} · {estimate.range[0] === estimate.range[1] ? bracketInfo(estimate.bracket).name : estimate.range.map((n) => bracketInfo(n).name).join(' / ')}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                {combosLoading ? (
                  <>
                    <Spinner className="h-3 w-3" /> Prüfe Combos …
                  </>
                ) : combosFailed ? (
                  'Combos konnten nicht geprüft werden (offline?).'
                ) : signals.combosChecked ? (
                  'Geprüft: Game Changer, Massen-Landzerstörung, Extra-Züge und die häufigsten Combos deiner Farben.'
                ) : (
                  'Ohne Commander werden keine Combos geprüft.'
                )}
              </div>
            </div>
          </div>
          <ul className="mt-4 space-y-2.5">
            {estimate.reasons.map((r) => (
              <ReasonRow key={r.kind} r={r} onJump={jump} cardOf={cardOf} />
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------ target */}
        {!readOnly && (
        <section>
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Für welches Bracket ist das Deck gedacht?</h3>
              <p className="text-xs text-muted">Wird mit dem Deck gespeichert und auf der Deck-Kachel angezeigt.</p>
            </div>
            <button
              type="button"
              onClick={() => setTarget(undefined)}
              className={clsx('rounded-full px-3 py-1 text-xs ring-1 transition', !target ? 'bg-gold/15 text-gold-2 ring-gold/40' : 'text-ink-2 ring-line hover:text-ink')}
            >
              {!target && <Check size={12} className="mr-1 inline" />}Automatisch (Schätzung)
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {BRACKETS.map((b) => {
              const active = target === b.n
              const fits = b.n >= estimate.range[0]
              return (
                <button
                  key={b.n}
                  type="button"
                  onClick={() => setTarget(active ? undefined : b.n)}
                  aria-pressed={active}
                  className={clsx('relative flex gap-3 rounded-xl p-3 text-left ring-1 transition', active ? 'bg-gold/10 ring-gold/60' : 'bg-surface-2/60 ring-line hover:ring-line-strong', b.n === 5 && 'sm:col-span-2')}
                >
                  <span className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-base font-bold', active ? 'bg-gold text-on-gold' : 'bg-surface-3 text-ink-2')}>{b.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="font-semibold">{b.name}</span>
                      <span className="text-xs text-muted">{b.short}</span>
                      {estimate.range[0] <= b.n && b.n <= estimate.range[1] && <span className="rounded-full bg-white/8 px-1.5 text-[10px] text-ink-2 ring-1 ring-line">Schätzung</span>}
                      {!fits && <span className="rounded-full bg-gold/10 px-1.5 text-[10px] text-gold-2 ring-1 ring-gold/30">passt noch nicht</span>}
                    </span>
                    <span className="mt-1 block text-xs text-ink-2">{b.text}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1">
                      {b.rules.map((rule) => (
                        <span key={rule} className="rounded-full bg-black/20 px-2 py-0.5 text-[10.5px] text-muted ring-1 ring-line">
                          {rule}
                        </span>
                      ))}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </section>
        )}

        {/* ------------------------------------------------ conflicts */}
        {target && (
          <section className={clsx('rounded-2xl p-4 ring-1', conflicts.length ? 'bg-gold/5 ring-gold/30' : 'bg-success/5 ring-success/25')}>
            {conflicts.length ? (
              <>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <AlertTriangle size={15} className="text-gold" /> {conflicts.length} Karte{conflicts.length > 1 ? 'n passen' : ' passt'} nicht zu Bracket {target}
                </div>
                <p className="mt-0.5 text-xs text-muted">Rausnehmen oder ins Vielleicht-Board legen – Klick zeigt die Karte im Deck.</p>
                <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                  {conflicts.map(({ card, reason }) => (
                    <CardChip key={card.id} card={card} sub={reason} onClick={jump ? () => jump(card) : undefined} />
                  ))}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-sm">
                <Check size={16} className="text-success" /> Nichts gefunden, was gegen Bracket {target} spricht.
                {target > estimate.range[1] && <span className="text-muted">Das Deck ist eher schwächer als andere Decks in diesem Bracket.</span>}
              </div>
            )}
          </section>
        )}

        <section className="flex gap-2 rounded-xl bg-white/[.03] p-3 text-xs text-muted ring-1 ring-line">
          <Info size={14} className="mt-0.5 shrink-0" />
          <p>
            Brackets sind das offizielle Stärke-System von Wizards für Commander. Sie helfen, vor dem Spiel ehrlich über die Stärke zu reden – die Absprache am Tisch geht immer vor. Die Schätzung sieht nur, was in der Liste steht: Tempo,
            Tutoren und Feinschliff (Bracket 4 vs. 5) erkennt sie nicht.{' '}
            <Link to="/gamechangers" onClick={onClose} className="text-gold hover:underline">
              Alle Game Changer
            </Link>
          </p>
        </section>
      </div>
    </Sheet>
  )
}

function ReasonRow({ r, onJump, cardOf }: { r: BracketReason; onJump?: (c: DeckCard) => void; cardOf: (n: string) => DeckCard | undefined }) {
  const tone = r.min >= 4 ? 'text-[#ff8a87]' : r.min === 3 ? 'text-gold-2' : 'text-success'
  return (
    <motion.li initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="text-sm">
      <div className="flex items-baseline gap-2">
        <span className={clsx('w-16 shrink-0 text-xs font-semibold', tone)}>{r.kind === 'none' ? '1–2' : r.min > 1 ? `ab ${r.min}` : 'jedes'}</span>
        <span className="min-w-0">
          <span className="font-medium">{r.title}</span>
          {r.detail && <span className="block text-xs text-muted">{r.detail}</span>}
        </span>
      </div>
      {r.cards && r.cards.length > 0 && (
        <div className="ml-[4.5rem] mt-1.5 flex flex-wrap gap-1.5">
          {r.cards.map((c) => (
            <Thumb key={c.id} card={c} onClick={onJump ? () => onJump(c) : undefined} />
          ))}
        </div>
      )}
      {r.combos && r.combos.length > 0 && (
        <div className="ml-[4.5rem] mt-1.5 space-y-1.5">
          {r.combos.slice(0, 8).map((cb) => (
            <ComboLine key={cb.url + cb.cards.join()} combo={cb} cardOf={cardOf} onJump={onJump} />
          ))}
          {r.combos.length > 8 && <div className="text-xs text-muted">+ {r.combos.length - 8} weitere</div>}
        </div>
      )}
    </motion.li>
  )
}

export function ComboLine({ combo, cardOf, onJump, extra }: { combo: Pick<DeckCombo, 'cards' | 'results' | 'url' | 'vote'>; cardOf?: (n: string) => DeckCard | undefined; onJump?: (c: DeckCard) => void; extra?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-black/15 p-1.5 pr-2 ring-1 ring-line">
      <div className="flex shrink-0 -space-x-3">
        {combo.cards.map((n) => {
          const c = cardOf?.(n)
          return c ? <Thumb key={n} card={c} small onClick={onJump ? () => onJump(c) : undefined} /> : null
        })}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium">{combo.cards.join(' + ')}</div>
        <div className="truncate text-[11px] text-muted">
          <InfinityIcon size={11} className="mr-1 inline" />
          {combo.results.slice(0, 2).join(' · ') || 'Combo'}
          {combo.vote && <span className="ml-1.5">· Abstimmung: Bracket {combo.vote === 'any' ? 'alle' : combo.vote}</span>}
        </div>
      </div>
      {extra}
      <a href={combo.url} target="_blank" rel="noreferrer" title="Combo auf EDHREC" className="shrink-0 text-muted hover:text-ink">
        <ExternalLink size={13} />
      </a>
    </div>
  )
}

function Thumb({ card, onClick, small }: { card: DeckCard; onClick?: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={card.name} className={clsx('shrink-0 rounded-[4.75%/3.5%] transition hover:-translate-y-0.5 hover:ring-2 hover:ring-gold', small ? 'w-8' : 'w-11')}>
      {card.image ? <img src={card.image} alt={card.name} loading="lazy" className="card-frame w-full rounded-[4.75%/3.5%] ring-1 ring-black/40" /> : <span className="card-frame block w-full rounded bg-surface-3" />}
    </button>
  )
}

export function CardChip({ card, sub, onClick, action }: { card: DeckCard; sub?: ReactNode; onClick?: () => void; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-surface-2 p-1.5 pr-2 ring-1 ring-line">
      <Thumb card={card} small onClick={onClick} />
      <button type="button" onClick={onClick} className="min-w-0 flex-1 text-left">
        <span className="block truncate text-xs font-medium">{card.name}</span>
        {sub && <span className="block truncate text-[11px] text-muted">{sub}</span>}
      </button>
      {action}
    </div>
  )
}

export function BracketHint({ text }: { text: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-gold-2">
      <Sparkles size={11} /> {text}
    </span>
  )
}
