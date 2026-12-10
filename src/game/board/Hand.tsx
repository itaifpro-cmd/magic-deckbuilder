/**
 * The human's hand: a fan on desktop (lifts on hover), a horizontal strip on phones.
 * Drop target for manual "return to hand". Tapping a card on touch devices selects it
 * and shows its actions.
 */
import { useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { MoreHorizontal, Sparkles } from 'lucide-react'
import { dropClass, useDropState } from '../dnd'
import { cardName } from '../engineSafe'
import { useBoard } from './context'
import { GameCard } from './GameCard'

export function Hand({ className }: { className?: string }) {
  const b = useBoard()
  const { me, metrics } = b
  const ids = me.hand
  const n = ids.length
  const dropId = `zone:hand:${me.id}`
  const dropState = useDropState(dropId)
  const mid = (n - 1) / 2
  const rootRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ w: number; cw: number }>({ w: 0, cw: 0 })
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const measure = () => {
      const cw = parseFloat(getComputedStyle(el).getPropertyValue('--cw-hand')) || 120
      setFit({ w: el.clientWidth - 24, cw })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // overlap so that the whole fan fits the available width (desktop); phones scroll instead
  const base = n <= 4 ? 0.04 : Math.min(0.5, 0.06 + (n - 4) * 0.06)
  const needed = n > 1 && fit.w > 0 ? 1 - (fit.w - fit.cw) / ((n - 1) * fit.cw) : 0
  const strip = metrics.isMobile && metrics.width <= metrics.height
  const overlap = strip ? 0.28 : Math.min(0.86, Math.max(base, needed))

  const selected = b.selected && ids.includes(b.selected) ? b.selected : null
  const selOpts = selected ? (b.playable[selected] ?? []).filter((o) => o.kind !== 'mana') : []

  return (
    <div
      ref={rootRef}
      data-drop-id={dropId}
      className={clsx('relative flex h-full items-end justify-center rounded-2xl transition', dropClass(dropState), className)}
      onClick={() => b.setSelected(null)}
    >
      <div
        className={clsx(
          'flex items-end px-3',
          metrics.isMobile && metrics.width <= metrics.height ? 'no-scrollbar w-full self-end overflow-x-auto overflow-y-visible pb-1 pt-4' : 'self-start justify-center pt-1',
        )}
      >
        {n === 0 && <span className="pb-6 text-xs text-muted">Keine Karten auf der Hand</span>}
        {ids.map((id, i) => {
          const off = i - mid
          const rot = strip ? 0 : off * Math.min(3.2, 24 / Math.max(n, 1))
          const dy = strip ? 0 : Math.abs(off) ** 1.6 * 2.4
          const isSel = selected === id
          return (
            <div
              key={id}
              className={clsx(
                'relative shrink-0 origin-bottom transition-[translate,rotate,scale] duration-150',
                !strip && !metrics.isMobile && 'hover:z-40! hover:[translate:0_-30%]! hover:[rotate:0deg]! hover:scale-[1.12]',
              )}
              style={{
                marginLeft: i === 0 ? 0 : `calc(var(--cw-hand) * -${overlap})`,
                zIndex: isSel ? 45 : i,
                translate: `0 ${isSel ? '-18%' : `${dy}px`}`,
                rotate: `${rot}deg`,
              }}
            >
              <GameCard id={id} size="hand" />
            </div>
          )
        })}
      </div>
      <AnimatePresence>
        {selected && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="glass absolute bottom-[calc(100%+6px)] left-1/2 z-50 flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/10 p-1.5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="max-w-[40vw] truncate px-2 text-xs text-ink-2">{cardName(b.state, selected)}</span>
            {selOpts.map((o, i) => (
              <button
                key={i}
                onClick={() => b.startPlay(selected, o)}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-b from-gold-2 to-gold px-3 text-sm font-semibold text-[#1b1206]"
              >
                <Sparkles size={14} /> {o.label}
              </button>
            ))}
            {!selOpts.length && <span className="px-2 text-xs text-muted">Gerade nicht spielbar</span>}
            <button
              aria-label="Mehr Aktionen"
              onClick={(e) => b.openMenu({ cardId: selected, x: e.clientX, y: e.clientY })}
              className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-ink"
            >
              <MoreHorizontal size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
