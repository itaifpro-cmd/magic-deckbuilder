/**
 * Compact summary of the combat preview (who dies, life afterwards) at the top of the board.
 * The cards and player badges show the same numbers in place.
 */
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Heart, Skull, Swords } from 'lucide-react'
import { cardName } from '../engineSafe'
import { useBoard } from './context'

export function CombatPreviewPanel() {
  const b = useBoard()
  const { state, meId, combatPreview: p, metrics } = b
  // phones: the badges on cards and life totals carry the same information
  const show = !!p && !b.targeting && !metrics.isMobile
  const players = p
    ? state.players.filter((x) => p.players[x.id]).map((x) => ({ player: x, r: p.players[x.id] }))
    : []
  const deaths = p
    ? Object.entries(p.cards)
        .filter(([, v]) => v.dies)
        .map(([id]) => ({ id, ctrl: state.cards[id]?.controller }))
    : []
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.15 }}
          className={clsx(
            'pointer-events-none fixed left-1/2 z-[64] -translate-x-1/2 px-2',
            'top-[calc(env(safe-area-inset-top)+56px)] max-w-[min(760px,70vw)]',
          )}
        >
          <div className="glass mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border border-[#ef5a3c]/35 px-3 py-1.5 text-xs shadow-xl">
            <span className="flex items-center gap-1 font-semibold text-[#ff9a7a]">
              <Swords size={13} /> Kampfvorschau
            </span>
            {players.map(({ player, r }) => (
              <span key={player.id} className="flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full" style={{ background: player.color }} />
                <span className="text-ink-2">{player.id === meId ? 'Du' : player.name}</span>
                <span className={clsx('font-semibold tabular-nums', r.dies ? 'text-[#ff8a87]' : r.lifeAfter > r.lifeBefore ? 'text-success' : 'text-ink')}>
                  {r.lifeBefore} → {r.lifeAfter}
                </span>
                {r.dies ? (
                  <span className="flex items-center gap-0.5 font-semibold text-[#ff8a87]" title={r.why}>
                    <Skull size={12} /> raus
                  </span>
                ) : r.lifeAfter > r.lifeBefore ? (
                  <Heart size={11} className="text-success" />
                ) : null}
              </span>
            ))}
            {deaths.length > 0 && (
              <span className="flex min-w-0 items-center gap-1">
                <Skull size={12} className="shrink-0 text-[#ff8a87]" />
                <span className="truncate text-ink-2">
                  {deaths.map((d, i) => (
                    <span key={d.id} className={d.ctrl === meId ? 'text-[#ffb4b1]' : undefined}>
                      {i > 0 && ', '}
                      {cardName(state, d.id)}
                    </span>
                  ))}
                </span>
              </span>
            )}
            {!players.length && !deaths.length && <span className="text-muted">Niemand stirbt</span>}
          </div>
          <div className="mt-0.5 text-center text-[10px] text-muted/80">ohne Kampftricks und Trigger</div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
