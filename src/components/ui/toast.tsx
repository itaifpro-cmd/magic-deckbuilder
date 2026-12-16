import { create } from 'zustand'
import { AnimatePresence, motion } from 'motion/react'
import { CheckCircle2, Info, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

interface Toast {
  id: number
  text: ReactNode
  kind: 'success' | 'info' | 'error'
  action?: { label: string; onClick: () => void }
  /** a new toast with the same key replaces the old one (status messages) */
  key?: string
}

interface ToastState {
  toasts: Toast[]
  push: (t: Omit<Toast, 'id'>, ms?: number) => void
  dismiss: (id: number) => void
}

let n = 0
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t, ms = 2600) => {
    const id = ++n
    set((s) => ({ toasts: [...s.toasts.filter((x) => !t.key || x.key !== t.key).slice(-3), { ...t, id }] }))
    window.setTimeout(() => get().dismiss(id), ms)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

export const toast = {
  success: (text: ReactNode, action?: Toast['action']) => useToasts.getState().push({ text, kind: 'success', action }, action ? 5000 : 2600),
  info: (text: ReactNode, action?: Toast['action']) => useToasts.getState().push({ text, kind: 'info', action }, action ? 5000 : 2600),
  error: (text: ReactNode) => useToasts.getState().push({ text, kind: 'error' }, 4200),
  /** Short status that replaces the previous one with the same key instead of stacking. */
  status: (key: string, text: ReactNode) => useToasts.getState().push({ text, kind: 'info', key }, 1600),
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts)
  const dismiss = useToasts((s) => s.dismiss)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[120] flex flex-col items-center gap-2 px-4 md:bottom-6">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            className="glass pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border border-white/10 px-4 py-3 text-sm shadow-2xl"
          >
            {t.kind === 'success' ? <CheckCircle2 size={18} className="text-success" /> : t.kind === 'error' ? <TriangleAlert size={18} className="text-danger" /> : <Info size={18} className="text-info" />}
            <span className="flex-1">{t.text}</span>
            {t.action && (
              <button
                className="font-semibold text-gold-2 hover:underline"
                onClick={() => {
                  t.action!.onClick()
                  dismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
