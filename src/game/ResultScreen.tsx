/**
 * End-of-game overlay: placements, stats, life chart, rematch.
 */
import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { useNavigate } from 'react-router'
import { Crown, RotateCcw, ArrowLeft, Eye, Swords, Sparkles, Layers, Skull } from 'lucide-react'
import type { GameState } from '@/engine/types'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/toast'
import { placements, commanderOf } from './meta'
import { useSetups } from './setups'
import { startGame } from './startGame'
import { Avatar } from './board/PlayerBadge'

function LifeChart({ state }: { state: GameState }) {
  const series = state.players.map((p) => ({ p, pts: state.stats[p.id]?.lifeHistory ?? [] }))
  const maxTurn = Math.max(1, state.turn, ...series.flatMap((s) => s.pts.map((x) => x.turn)))
  const maxLife = Math.max(state.rules.startingLife, ...series.flatMap((s) => s.pts.map((x) => x.life)))
  const W = 520
  const H = 160
  const x = (t: number) => 28 + (t / maxTurn) * (W - 40)
  const y = (l: number) => 10 + (1 - Math.max(0, l) / maxLife) * (H - 30)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={28} x2={W - 12} y1={y(maxLife * f)} y2={y(maxLife * f)} stroke="rgba(255,255,255,.07)" />
          <text x={4} y={y(maxLife * f) + 4} fontSize={10} fill="#7f879a">{Math.round(maxLife * f)}</text>
        </g>
      ))}
      {series.map(({ p, pts }) =>
        pts.length > 1 ? (
          <motion.polyline
            key={p.id}
            points={pts.map((pt) => `${x(pt.turn)},${y(pt.life)}`).join(' ')}
            fill="none"
            stroke={p.color}
            strokeWidth={2.5}
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
          />
        ) : null,
      )}
      <text x={W - 12} y={H - 4} fontSize={10} fill="#7f879a" textAnchor="end">Zug {maxTurn}</text>
    </svg>
  )
}

export function ResultScreen({ state }: { state: GameState }) {
  const nav = useNavigate()
  const order = useMemo(() => placements(state), [state])
  const setup = useSetups((s) => s.byGame[state.id])
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(false)
  const winner = order[0]
  const human = state.players.find((p) => p.isHuman)
  const won = human && winner?.id === human.id

  const rematch = async () => {
    if (!setup) return
    setBusy(true)
    try {
      const id = await startGame({ ...setup, startingSeat: -1 })
      nav(`/play/game/${id}`, { replace: true })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Revanche konnte nicht gestartet werden')
    } finally {
      setBusy(false)
    }
  }

  if (hidden) {
    return (
      <button onClick={() => setHidden(false)} className="glass fixed bottom-24 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-2 rounded-full border border-gold/40 px-4 py-2 text-sm font-medium text-gold-2 shadow-2xl">
        <Crown size={15} /> Ergebnis anzeigen
      </button>
    )
  }

  return (
    <motion.div className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.div
        initial={{ y: 24, scale: 0.97, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30, delay: 0.1 }}
        className="glass w-full max-w-2xl rounded-3xl border border-white/10 p-5 shadow-2xl md:p-7"
      >
        <div className="text-center">
          <motion.div initial={{ scale: 0.4, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.2 }} className="mx-auto mb-3 grid h-16 w-16 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-on-gold shadow-[0_0_40px_-4px_rgb(var(--acc-rgb)/.8)]">
            <Crown size={30} />
          </motion.div>
          <h2 className="font-display text-3xl font-semibold text-gold-gradient">{state.winnerId ? (won ? 'Sieg!' : `${winner.name} gewinnt`) : 'Unentschieden'}</h2>
          <p className="mt-1 text-sm text-muted">Nach {state.turn} Zügen · {Math.max(1, Math.round((Date.now() - state.createdAt) / 60000))} Min.</p>
        </div>

        <div className="mt-6 space-y-2">
          {order.map((p, i) => {
            const st = state.stats[p.id]
            const cmd = commanderOf(state, p)
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.25 + i * 0.07 }}
                className="flex items-center gap-3 rounded-2xl bg-white/[.04] p-2.5 ring-1 ring-line"
              >
                <span className="w-6 text-center text-lg font-semibold text-muted">{i + 1}</span>
                <Avatar src={p.avatar ?? cmd?.art} name={p.name} color={p.color} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium">
                    {p.name} {i === 0 && state.winnerId && <Crown size={14} className="text-gold" />}
                  </div>
                  <div className="truncate text-xs text-muted">{cmd?.name ?? p.deckName}{p.eliminatedReason ? ` · ${p.eliminatedReason}` : ''}</div>
                </div>
                <div className="hidden gap-3 text-xs text-ink-2 sm:flex">
                  <span className="flex items-center gap-1" title="Verursachter Schaden"><Swords size={12} />{st?.damageDealt ?? 0}</span>
                  <span className="flex items-center gap-1" title="Gewirkte Zauber"><Sparkles size={12} />{st?.spellsCast ?? 0}</span>
                  <span className="flex items-center gap-1" title="Gezogene Karten"><Layers size={12} />{st?.cardsDrawn ?? 0}</span>
                  <span className="flex items-center gap-1" title="Zerstörte Kreaturen"><Skull size={12} />{st?.creaturesKilled ?? 0}</span>
                </div>
                <span className="w-10 text-right text-lg font-semibold tabular-nums">{p.life}</span>
              </motion.div>
            )
          })}
        </div>

        <div className="mt-5 rounded-2xl bg-white/[.03] p-3 ring-1 ring-line">
          <div className="mb-1 text-xs font-medium text-muted">Lebensverlauf</div>
          <LifeChart state={state} />
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" icon={<Eye size={16} />} onClick={() => setHidden(true)}>Brett ansehen</Button>
          <Button variant="secondary" icon={<ArrowLeft size={16} />} onClick={() => nav('/play')}>Zur Übersicht</Button>
          {setup && (
            <Button variant="primary" icon={<RotateCcw size={16} />} loading={busy} onClick={rematch}>Revanche</Button>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}
