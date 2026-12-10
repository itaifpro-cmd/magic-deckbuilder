/**
 * Confirmation dialog for destructive actions (delete, remove, …).
 *
 *   if (await confirmDialog({ title: 'Deck löschen?', text: '…', confirmLabel: 'Löschen' })) remove()
 *
 * Mounted once via <ConfirmHost /> in App. Escape / backdrop = cancel, focus starts on "Abbrechen".
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle } from 'lucide-react'
import { create } from 'zustand'
import { Button } from './Button'

export interface ConfirmOptions {
  title: ReactNode
  text?: ReactNode
  /** label of the confirm button (default „Löschen“) */
  confirmLabel?: string
  cancelLabel?: string
  /** small image (card, deck cover) shown next to the text */
  image?: string
  /** red confirm button (default true) */
  danger?: boolean
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void
}

const useConfirm = create<{ pending: Pending | null }>(() => ({ pending: null }))

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirm.getState().pending?.resolve(false)
    useConfirm.setState({ pending: { ...opts, resolve } })
  })
}

function answer(ok: boolean) {
  const p = useConfirm.getState().pending
  useConfirm.setState({ pending: null })
  p?.resolve(ok)
}

export function ConfirmHost() {
  const pending = useConfirm((s) => s.pending)
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!pending) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        answer(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    const t = setTimeout(() => cancelRef.current?.focus(), 30)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      clearTimeout(t)
    }
  }, [pending])

  return createPortal(
    <AnimatePresence>
      {pending && (
        <div className="fixed inset-0 z-[130] grid place-items-end p-3 sm:place-items-center" onContextMenu={(e) => e.preventDefault()}>
          <motion.div className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => answer(false)} />
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="mf-confirm-title"
            aria-describedby={pending.text ? 'mf-confirm-text' : undefined}
            className="safe-bottom relative w-full max-w-md rounded-3xl border border-white/10 bg-surface-2 p-5 shadow-2xl"
            initial={{ y: 24, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
          >
            <div className="flex gap-4">
              {pending.image ? (
                <img src={pending.image} alt="" className="card-frame w-16 shrink-0 self-start rounded-[4.75%/3.5%] object-cover shadow-lg" />
              ) : (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-danger/15 text-[#ff8a87] ring-1 ring-danger/30">
                  <AlertTriangle size={20} />
                </span>
              )}
              <div className="min-w-0">
                <h2 id="mf-confirm-title" className="text-lg font-semibold leading-snug">
                  {pending.title}
                </h2>
                {pending.text && (
                  <div id="mf-confirm-text" className="mt-1 text-sm text-ink-2">
                    {pending.text}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button ref={cancelRef} variant="ghost" onClick={() => answer(false)}>
                {pending.cancelLabel ?? 'Abbrechen'}
              </Button>
              <Button variant={pending.danger === false ? 'primary' : 'danger'} onClick={() => answer(true)}>
                {pending.confirmLabel ?? 'Löschen'}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
