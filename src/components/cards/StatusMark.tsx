import { Ban, Zap } from 'lucide-react'
import type { CardStatus } from '@/lib/cardStatus'

export const STATUS_LABEL: Record<Exclude<CardStatus, null>, string> = { gc: 'Game Changer', banned: 'Gebannt in Commander' }

/**
 * Outline + badge for Game Changers and banned cards. Never colour alone:
 * Game Changer = solid outline + lightning badge "GC"; banned = dashed outline + hatching + ban badge "Gebannt".
 * The two colours (violet / orange) also differ strongly in brightness, so they stay apart with red-green weakness.
 */
export function StatusMark({ status, compact = false }: { status: CardStatus; compact?: boolean }) {
  if (!status) return null
  const gc = status === 'gc'
  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={
          gc
            ? { boxShadow: 'inset 0 0 0 3px var(--mark-gc), inset 0 0 18px -4px var(--mark-gc)' }
            : {
                border: '3px dashed var(--mark-ban)',
                backgroundImage: 'repeating-linear-gradient(135deg, rgb(var(--mark-ban-rgb) / .22) 0 6px, transparent 6px 14px)',
              }
        }
      />
      <span
        title={STATUS_LABEL[status]}
        className={
          'pointer-events-none absolute left-[5%] top-[4.5%] inline-flex items-center gap-0.5 rounded-full font-bold leading-none shadow-[0_2px_8px_rgba(0,0,0,.6)] ring-1 ring-black/40 ' +
          (compact ? 'px-1 py-0.5 text-[9px]' : 'px-1.5 py-[3px] text-[10px]')
        }
        style={{ background: gc ? 'var(--mark-gc)' : 'var(--mark-ban)', color: '#0b0d12' }}
      >
        {gc ? <Zap size={compact ? 9 : 11} strokeWidth={2.75} fill="currentColor" /> : <Ban size={compact ? 9 : 11} strokeWidth={3} />}
        {gc ? 'GC' : 'Gebannt'}
      </span>
      <span className="sr-only">{STATUS_LABEL[status]}</span>
    </>
  )
}
