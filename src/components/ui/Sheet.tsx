/**
 * Responsive overlay panel: bottom sheet on mobile, side drawer (or centered modal) on desktop.
 * Used for filters, menus and dialogs so they never permanently eat screen space on phones.
 */
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { clsx } from 'clsx'

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  side = 'right',
  wide = false,
  full = false,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  side?: 'right' | 'center'
  wide?: boolean
  /** large centered window on desktop (big previews), full-height sheet on mobile */
  full?: boolean
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80]">
          <motion.div
            className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            className={clsx(
              'glass absolute flex max-h-[88dvh] flex-col border-white/10 shadow-2xl',
              // mobile: bottom sheet
              'inset-x-0 bottom-0 rounded-t-3xl border-t',
              full
                ? 'h-[94dvh] max-h-[94dvh] md:inset-auto md:left-1/2 md:top-1/2 md:h-[min(940px,94dvh)] md:w-[min(1440px,96vw)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border'
                : side === 'right'
                ? clsx('md:inset-y-3 md:left-auto md:right-3 md:max-h-none md:rounded-2xl md:border', wide ? 'md:w-[640px]' : 'md:w-[420px]')
                : clsx('md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85dvh] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border', wide ? 'md:w-[760px]' : 'md:w-[520px]'),
            )}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
          >
            <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-white/15 md:hidden" />
            {title !== undefined && (
              <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-3 md:pt-4">
                <h2 className="text-lg font-semibold">{title}</h2>
                <button aria-label="Schließen" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-ink-2 hover:bg-white/10">
                  <X size={18} />
                </button>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
            {footer && <div className="safe-bottom border-t border-line px-5 py-3">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
