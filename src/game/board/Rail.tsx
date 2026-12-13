/**
 * Phase tracker, stack and game log.
 */
import { useEffect, useMemo, useRef } from 'react'
import { clsx } from 'clsx'
import { motion, AnimatePresence } from 'motion/react'
import { RefreshCw, Sunrise, Layers, Sparkles, Swords, Moon, ArrowDown, Hand } from 'lucide-react'
import type { LogEntry, Step, TargetRef } from '@/engine/types'
import { STEP_LABEL } from '@/engine/types'
import { useCardHover } from '@/components/cards/CardPreview'
import { cardImageOf, cardName, isCopyItem, isManualNote, playerName, refId, stripCopyPrefix } from '../engineSafe'
import { dropClass, useDropState } from '../dnd'
import { useBoard } from './context'

const PHASES: { key: string; label: string; icon: typeof Sunrise; steps: Step[] }[] = [
  { key: 'begin', label: 'Anfang', icon: Sunrise, steps: ['untap', 'upkeep', 'draw'] },
  { key: 'main1', label: 'Haupt 1', icon: Sparkles, steps: ['main1'] },
  { key: 'combat', label: 'Kampf', icon: Swords, steps: ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat'] },
  { key: 'main2', label: 'Haupt 2', icon: Sparkles, steps: ['main2'] },
  { key: 'end', label: 'Ende', icon: Moon, steps: ['end', 'cleanup'] },
]

export function PhaseTracker({ compact = false }: { compact?: boolean }) {
  const { state } = useBoard()
  const active = state.players.find((p) => p.id === state.activePlayerId)
  return (
    <div className={clsx('flex items-center', compact ? 'gap-1' : 'flex-col items-stretch gap-2')}>
      {!compact && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Zug {state.turn}</span>
          <span className="flex items-center gap-1.5 font-medium" style={{ color: active?.color }}>
            <span className="h-2 w-2 rounded-full" style={{ background: active?.color }} />
            {active?.isHuman ? 'Dein Zug' : active?.name}
          </span>
        </div>
      )}
      <div className={clsx('flex', compact ? 'gap-0.5' : 'gap-1')}>
        {PHASES.map((p) => {
          const on = p.steps.includes(state.step)
          return (
            <div
              key={p.key}
              title={p.label}
              className={clsx(
                'relative flex items-center justify-center rounded-lg transition-colors',
                compact ? 'h-7 w-7' : 'h-9 flex-1',
                on ? 'text-on-gold' : 'bg-white/[.04] text-muted',
              )}
            >
              {on && <motion.span layoutId={compact ? 'phase-c' : 'phase'} className="absolute inset-0 rounded-lg bg-gradient-to-b from-gold-2 to-gold" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <p.icon size={compact ? 13 : 15} className="relative" />
            </div>
          )
        })}
      </div>
      {!compact && <div className="text-center text-sm font-medium text-ink">{STEP_LABEL[state.step]}</div>}
    </div>
  )
}

function TargetChip({ t }: { t: TargetRef }) {
  const { state } = useBoard()
  if (t.kind === 'player') {
    const p = state.players.find((x) => x.id === t.id)
    return <span className="rounded-full px-1.5 py-0.5 text-[11px] font-medium" style={{ background: `${p?.color}33`, color: p?.color }}>{p?.name}</span>
  }
  if (t.kind === 'card') return <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[11px]">{cardName(state, t.id)}</span>
  return <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[11px]">Zauber</span>
}

function StackEntry({ id, index }: { id: string; index: number }) {
  const b = useBoard()
  // after resolving, the entry still plays its exit animation while the item is already gone
  // from the stack: keep showing the last known item instead of crashing the board
  const found = b.state.stack.find((s) => s.id === id)
  const last = useRef(found)
  if (found) last.current = found
  const item = found ?? last.current!
  const img = cardImageOf(b.state, item.sourceId, 'small')
  const big = cardImageOf(b.state, item.sourceId, 'large')
  const hover = useCardHover({ name: cardName(b.state, item.sourceId), image: big })
  const owner = b.state.players.find((p) => p.id === item.controller)
  const copy = isCopyItem(item)
  const dropId = `stack:${item.id}`
  const isTarget = b.legalTargetIds.has(dropId)
  const dropState = useDropState(dropId)
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      data-drop-id={dropId}
      onClick={() => isTarget && b.chooseTarget({ kind: 'stack', id: item.id })}
      className={clsx(
        'flex gap-2.5 rounded-xl bg-surface-2 p-2 ring-1 ring-line',
        index === 0 && 'ring-gold/40',
        isTarget && 'cursor-pointer animate-pulse-ring ring-2 ring-gold-2',
        b.chosenTargetIds.has(dropId) && 'bg-gold/15 ring-2 ring-gold-2',
        dropClass(dropState),
      )}
    >
      <div {...hover} className="w-12 shrink-0">
        {img ? <img src={img} alt="" className="card-frame w-full rounded-[4.75%/3.5%] object-cover" /> : <div className="card-frame w-full rounded bg-surface-3" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px]" style={{ color: owner?.color }}>
          <span className="h-1.5 w-1.5 rounded-full" style={{ background: owner?.color }} />
          {owner?.name}
          {copy && <span className="rounded-full bg-[#7cc4ff]/15 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#9fd4ff] ring-1 ring-[#7cc4ff]/40">Kopie</span>}
          {index === 0 && <span className="ml-auto text-gold">als Nächstes</span>}
        </div>
        <div className="line-clamp-3 text-xs leading-snug text-ink">{(copy ? stripCopyPrefix(item.description) : item.description) || cardName(b.state, item.sourceId)}</div>
        {item.targets.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <ArrowDown size={10} className="-rotate-90 text-muted" />
            {item.targets.map((t) => (
              <TargetChip key={refId(t)} t={t} />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  )
}

export function StackView({ className }: { className?: string }) {
  const { state } = useBoard()
  const items = [...state.stack].reverse()
  if (!items.length) return null
  return (
    <div className={clsx('space-y-1.5', className)} data-spot-anchor="stack">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <Layers size={13} /> Stapel ({items.length})
      </div>
      <AnimatePresence initial={false}>
        {items.map((s, i) => (
          <StackEntry key={s.id} id={s.id} index={i} />
        ))}
      </AnimatePresence>
    </div>
  )
}

const KIND_COLOR: Record<LogEntry['kind'], string> = {
  info: 'text-ink-2',
  turn: 'text-gold-2 font-semibold',
  cast: 'text-ink',
  ability: 'text-ink-2',
  combat: 'text-[#ff9a85]',
  damage: 'text-[#ff8a87]',
  life: 'text-success',
  zone: 'text-ink-2',
  warn: 'text-[#ffcf7a]',
  system: 'text-muted',
}

function LogThumb({ id }: { id: string }) {
  const { state } = useBoard()
  const img = cardImageOf(state, id, 'small')
  const hover = useCardHover({ name: cardName(state, id), image: cardImageOf(state, id, 'large') })
  if (!img) return null
  return <img {...hover} src={img} alt="" className="h-8 w-6 shrink-0 rounded-[3px] object-cover ring-1 ring-black/40" />
}

export function GameLog({ className, limit = 120 }: { className?: string; limit?: number }) {
  const { state } = useBoard()
  const ref = useRef<HTMLDivElement>(null)
  const entries = useMemo(() => state.log.slice(-limit), [state.log, limit])
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' })
  }, [entries.length])
  return (
    <div ref={ref} className={clsx('space-y-1 overflow-y-auto pr-1 text-xs', className)}>
      {entries.map((e) => {
        const p = e.playerId ? state.players.find((x) => x.id === e.playerId) : undefined
        if (isManualNote(e))
          return (
            <div key={e.id} className="flex items-start gap-2 rounded-lg bg-[#ffcf7a]/10 px-1.5 py-1.5 ring-1 ring-[#ffcf7a]/35">
              <Hand size={14} className="mt-0.5 shrink-0 text-[#ffcf7a]" />
              <span className="leading-snug text-[#ffdf9e]">
                <span className="mr-1 font-semibold uppercase tracking-wide text-[10px] text-[#ffcf7a]">Manuell</span>
                {e.text}
              </span>
            </div>
          )
        return (
          <div key={e.id} className={clsx('flex items-start gap-2 rounded-lg px-1.5 py-1', e.kind === 'turn' && 'mt-2 bg-white/[.04]')}>
            {e.cardIds?.[0] ? <LogThumb id={e.cardIds[0]} /> : p ? <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} /> : <RefreshCw size={10} className="mt-1 shrink-0 text-muted" />}
            <span className={clsx('leading-snug', KIND_COLOR[e.kind])}>{e.text}</span>
          </div>
        )
      })}
      {!entries.length && <div className="text-muted">Noch keine Ereignisse.</div>}
    </div>
  )
}

export function activePlayerLabel(stateName: string, isHuman: boolean) {
  return isHuman ? 'Dein Zug' : `Zug von ${stateName}`
}

export { playerName }
