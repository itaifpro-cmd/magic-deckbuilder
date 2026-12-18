/**
 * The single big contextual button (+ secondary actions and a hint line).
 */
import { useEffect, useState } from 'react'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { ChevronDown, FastForward, Swords, Shield, Check, X, SkipForward } from 'lucide-react'
import type { ManaColor } from '@/engine/types'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { useSettings } from '@/store/settings'
import { useBoard } from './context'

interface Primary {
  label: string
  icon?: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  tone?: 'gold' | 'red' | 'blue' | 'muted'
  secondary?: { label: string; onClick: () => void; icon?: React.ReactNode }[]
  hint?: string
}

function usePrimary(): Primary {
  const b = useBoard()
  const { state, meId, myDecision, hasPriority, myTurn, targeting } = b
  const showHints = useSettings((s) => s.showHints)

  if (state.finished) return { label: 'Partie beendet', disabled: true, tone: 'muted' }

  if (targeting) {
    const req = targeting.requirements[targeting.index]
    const n = targeting.chosen[targeting.index]?.length ?? 0
    return {
      label: n >= (req?.min ?? 1) && n > 0 ? `Bestätigen (${n})` : req?.min === 0 ? 'Ohne Ziel weiter' : 'Ziel wählen…',
      icon: <Check size={18} />,
      onClick: b.confirmTargets,
      disabled: n < (req?.min ?? 0),
      secondary: targeting.source.type !== 'decision' ? [{ label: 'Abbrechen', onClick: b.cancelTargeting, icon: <X size={14} /> }] : [],
      hint: req?.prompt || 'Wähle ein Ziel – leuchtende Karten oder Spieler anklicken.',
    }
  }

  // Forge asks something that is answered on the board (attackers, blockers, targets, costs …)
  const rp = b.remote ? state.remote?.prompt : null

  // passing until the end of the turn / my turn: the button stays "Stop" the whole time – unless there is
  // something to decide (blockers, targets, a dialog). Our own attack prompt is answered by the pass itself.
  const skipping = b.remote ? state.remote?.skipping : null
  const mustAct = !!myDecision || (!!rp && !rp.priority && !(state.step === 'declareAttackers' && myTurn))
  if (skipping && !mustAct) {
    return {
      label: skipping === 'myTurn' ? 'Bis zu meinem Zug · Stopp' : 'Bis Zugende · Stopp',
      icon: <X size={18} />,
      tone: 'muted',
      onClick: b.remote!.stopSkip,
      hint: 'Du passt automatisch – es stoppt, sobald dich etwas betrifft. Tippe, um wieder selbst zu entscheiden.',
    }
  }
  if (rp && !rp.priority && !myDecision) {
    const remote = b.remote!
    const ok = rp.ok.enabled ? { label: rp.ok.label || 'OK', onClick: remote.ok } : null
    const cancel = rp.cancel.enabled ? { label: rp.cancel.label || 'Abbrechen', onClick: rp.cancel.endsTurn ? remote.endTurn : remote.cancel } : null
    // name Forge's plain "OK" after what it does in combat
    if (ok && /^ok$/i.test(ok.label)) {
      if (state.step === 'declareAttackers' && myTurn) {
        const n = state.combat?.attackers.filter((a) => state.cards[a.cardId]?.controller === meId).length ?? 0
        ok.label = n ? `Angreifen (${n})` : 'Nicht angreifen'
      } else if (state.step === 'declareBlockers' && !myTurn) {
        const n = state.combat?.blockers.filter((x) => state.cards[x.blockerId]?.controller === meId).length ?? 0
        ok.label = n ? `Blocken (${n})` : 'Nicht blocken'
      }
    }
    const primary = ok ?? cancel
    const combat = state.step === 'declareAttackers' ? 'red' : state.step === 'declareBlockers' ? 'blue' : 'gold'
    return {
      label: primary?.label ?? 'Auswählen…',
      icon: primary && primary === cancel ? <X size={18} /> : state.step === 'declareAttackers' ? <Swords size={18} /> : state.step === 'declareBlockers' ? <Shield size={18} /> : <Check size={18} />,
      tone: !primary || primary === cancel ? 'muted' : combat,
      onClick: primary?.onClick,
      disabled: !primary,
      secondary: ok && cancel ? [{ label: cancel.label, onClick: cancel.onClick, icon: <X size={14} /> }] : [],
      hint: rp.message && state.step !== 'declareAttackers' && state.step !== 'declareBlockers' ? rp.message.replace(/\s*\n+\s*/g, ' · ') : undefined,
    }
  }

  if (myDecision?.kind === 'declareAttackers') {
    const n = b.attackDraft.length
    return {
      label: n ? `Angreifen (${n})` : 'Nicht angreifen',
      icon: <Swords size={18} />,
      tone: n ? 'red' : 'muted',
      onClick: () => b.dispatch({ type: 'answer', playerId: meId, decisionId: myDecision.id, answer: { kind: 'attackers', attackers: b.attackDraft } }),
      secondary: [
        { label: 'Alle angreifen', onClick: () => b.attackAll(b.focusOpponent ? { kind: 'player', id: b.focusOpponent } : undefined), icon: <Swords size={14} /> },
        ...(n ? [{ label: 'Zurücksetzen', onClick: b.clearAttacks, icon: <X size={14} /> }] : []),
      ],
      hint: showHints ? 'Ziehe Kreaturen auf einen Gegner – oder tippe sie an, um sie angreifen zu lassen.' : undefined,
    }
  }
  if (myDecision?.kind === 'declareBlockers') {
    const n = b.blockDraft.length
    return {
      label: n ? `Blocken (${n})` : 'Nicht blocken',
      icon: <Shield size={18} />,
      tone: n ? 'blue' : 'muted',
      onClick: () => b.dispatch({ type: 'answer', playerId: meId, decisionId: myDecision.id, answer: { kind: 'blockers', blocks: b.blockDraft } }),
      hint: showHints ? 'Ziehe deine Kreaturen auf einen Angreifer, um zu blocken.' : undefined,
    }
  }
  if (myDecision) return { label: 'Entscheidung…', disabled: true, tone: 'muted' }

  if (!hasPriority) {
    const who = state.players.find((p) => p.id === (state.pending?.playerId ?? state.priorityPlayerId ?? state.activePlayerId))
    return { label: who && !who.isHuman ? `${who.name} ist dran…` : 'Warte…', disabled: true, tone: 'muted' }
  }

  const pass = () => b.dispatch({ type: 'pass', playerId: meId })
  const passUntil = (until: 'endOfTurn' | 'myTurn' | 'nextStep') => b.dispatch({ type: 'passUntil', playerId: meId, until })
  const secondary = [
    { label: 'Bis Zugende passen', onClick: () => passUntil('endOfTurn'), icon: <FastForward size={14} /> },
    { label: 'Bis zu meinem Zug', onClick: () => passUntil('myTurn'), icon: <SkipForward size={14} /> },
  ]
  const playableCount = Object.values(b.playable).filter((o) => o.some((x) => x.kind !== 'mana')).length
  const canLand = Object.values(b.playable).some((o) => o.some((x) => x.kind === 'land'))

  if (state.stack.length) {
    return { label: 'Auflösen lassen', icon: <Check size={18} />, onClick: pass, secondary, hint: showHints ? 'Du kannst noch mit Spontanzaubern antworten.' : undefined }
  }
  if (myTurn && state.step === 'main1') {
    return {
      label: 'Zum Kampf',
      icon: <Swords size={18} />,
      onClick: pass,
      secondary: [{ label: 'Zug beenden', onClick: () => passUntil('endOfTurn'), icon: <FastForward size={14} /> }],
      hint: showHints ? (canLand ? 'Ziehe ein Land aufs Schlachtfeld.' : playableCount ? 'Leuchtende Karten kannst du jetzt spielen – einfach hochziehen.' : undefined) : undefined,
    }
  }
  if (myTurn && state.step === 'main2') {
    return {
      label: 'Zug beenden',
      icon: <FastForward size={18} />,
      onClick: () => passUntil('endOfTurn'),
      secondary: [{ label: 'Nur weiter', onClick: pass, icon: <SkipForward size={14} /> }],
      hint: showHints && canLand ? 'Du hast noch kein Land gespielt.' : undefined,
    }
  }
  return { label: 'Weiter', icon: <SkipForward size={18} />, onClick: pass, secondary }
}

const TONE: Record<NonNullable<Primary['tone']>, string> = {
  gold: 'bg-gradient-to-b from-gold-2 to-gold text-on-gold shadow-[0_8px_24px_-8px_rgb(var(--acc-rgb)/.8),inset_0_1px_0_rgba(255,255,255,.5)]',
  red: 'bg-gradient-to-b from-[#ff8a6a] to-[#e2492b] text-white shadow-[0_8px_24px_-8px_rgba(239,90,60,.8)]',
  blue: 'bg-gradient-to-b from-[#8cc4ff] to-[#3d8ef0] text-[#04101f] shadow-[0_8px_24px_-8px_rgba(90,167,255,.8)]',
  muted: 'bg-surface-3 text-ink-2 ring-1 ring-line-strong',
}

/** `narrow`: little room beside the button (phone upright) – two options are stacked, the second one small above */
export function ActionBar({ className, layout = 'row', compact, narrow }: { className?: string; layout?: 'row' | 'stack'; compact?: boolean; narrow?: boolean }) {
  const p = usePrimary()
  const [more, setMore] = useState(false)
  const b = useBoard()
  const stacked = !!narrow && p.secondary?.length === 1

  // Space = primary action
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return
      if (e.code === 'Space' && p.onClick && !p.disabled) {
        e.preventDefault()
        p.onClick()
      }
      if (e.key.toLowerCase() === 'a' && b.myDecision?.kind === 'declareAttackers') b.attackAll()
      if (e.key === 'Escape' && b.targeting) b.cancelTargeting()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [p, b])

  return (
    <div className={clsx('flex gap-2', layout === 'stack' ? 'flex-col items-stretch' : 'items-center', className)}>
      {p.hint && layout === 'stack' && <p className="text-center text-xs leading-snug text-ink-2">{p.hint}</p>}
      <div className={clsx('relative flex gap-1.5', stacked ? 'flex-col-reverse items-stretch' : 'items-stretch')}>
        <motion.button
          whileTap={{ scale: 0.97 }}
          data-testid="primary-action"
          disabled={p.disabled || !p.onClick}
          onClick={p.onClick}
          className={clsx(
            'flex items-center justify-center gap-2 rounded-2xl font-semibold transition disabled:cursor-default',
            stacked ? 'flex-none' : 'flex-1',
            compact ? clsx('h-11 min-w-[92px] gap-1.5 px-3 text-sm', p.secondary?.length === 1 && !narrow ? 'max-w-[40vw]' : 'max-w-[46vw]') : clsx('h-12 text-[15px]', p.secondary?.length === 1 ? 'min-w-[120px] px-3' : 'min-w-[150px] px-5'),
            TONE[p.tone ?? 'gold'],
            p.disabled && 'opacity-80',
          )}
        >
          {p.disabled && p.tone === 'muted' && !p.icon ? (
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />
          ) : compact && p.label.length > 11 ? null : (
            p.icon
          )}
          <span className="line-clamp-2 text-center leading-tight">{p.label}</span>
        </motion.button>
        {p.secondary?.length === 1 && (
          // just two options: both as buttons side by side, no menu
          <motion.button
            whileTap={{ scale: 0.97 }}
            onClick={p.secondary[0].onClick}
            className={clsx(
              'flex items-center justify-center gap-1.5 rounded-2xl bg-surface-3 font-medium leading-tight text-ink-2 ring-1 ring-line-strong transition hover:text-ink',
              stacked ? 'flex-none' : 'flex-1',
              narrow ? 'h-8 px-3 text-xs' : compact ? 'h-11 max-w-[40vw] min-w-[84px] px-2.5 text-sm' : 'h-12 min-w-[110px] px-3 text-sm',
            )}
          >
            <span className="line-clamp-2">{p.secondary[0].label}</span>
          </motion.button>
        )}
        {p.secondary && p.secondary.length > 1 && (
          <>
            <button aria-label="Weitere Optionen" onClick={() => setMore((m) => !m)} className={clsx('grid place-items-center rounded-2xl bg-surface-3 text-ink-2 ring-1 ring-line-strong hover:text-ink', compact ? 'h-11 w-9' : 'h-12 w-10')}>
              <ChevronDown size={16} className={clsx('transition', more && 'rotate-180')} />
            </button>
            {more && (
              <div className="glass absolute bottom-[calc(100%+6px)] right-0 z-50 w-56 overflow-hidden rounded-2xl border border-white/10 p-1 shadow-2xl" onMouseLeave={() => setMore(false)}>
                {p.secondary.map((s) => (
                  <button
                    key={s.label}
                    onClick={() => {
                      setMore(false)
                      s.onClick()
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm text-ink-2 hover:bg-white/8 hover:text-ink"
                  >
                    {s.icon}
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {p.hint && layout === 'row' && <p className="hidden max-w-[260px] text-xs leading-snug text-ink-2 xl:block">{p.hint}</p>}
    </div>
  )
}

export function ManaPoolView() {
  const { me } = useBoard()
  const entries = (Object.entries(me.manaPool) as [ManaColor, number][]).filter(([, v]) => v > 0)
  if (!entries.length) return null
  return (
    <div className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-1 ring-1 ring-white/10" title="Manapool">
      {entries.map(([c, v]) => (
        <span key={c} className="flex items-center gap-0.5 text-xs font-semibold">
          <ManaSymbol symbol={`{${c}}`} size={14} />
          {v}
        </span>
      ))}
    </div>
  )
}
