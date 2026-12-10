/**
 * Full-screen "game is being prepared" screen: progress, card images popping in,
 * error state with retry. `useGameStarter` drives it.
 */
import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, Eye, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { startGame } from '@/game/startGame'
import type { LobbySetup } from '@/game/setups'
import { quickSetup, sampleImages } from './lobby'

export interface StartStatus {
  label: string
  done: number
  total: number
  images: string[]
  error?: string
  retry?: () => void
}

export function useGameStarter(opts: { onSetup?: (s: LobbySetup) => void } = {}) {
  const { onSetup } = opts
  const nav = useNavigate()
  const [status, setStatus] = useState<StartStatus | null>(null)

  const run = useCallback(
    async (getSetup: () => Promise<LobbySetup>) => {
      setStatus({ label: 'Bereite das Spiel vor…', done: 0, total: 1, images: [] })
      try {
        const setup = await getSetup()
        onSetup?.(setup)
        const images = sampleImages(setup.seats.map((s) => s.deckId))
        setStatus({ label: 'Lade Kartendaten…', done: 0, total: 1, images })
        const id = await startGame(setup, (p) => setStatus((s) => ({ ...(s ?? { images }), label: p.label || 'Lade Kartendaten…', done: p.done, total: Math.max(1, p.total), images })))
        setStatus((s) => (s ? { ...s, label: 'Los geht’s!', done: s.total } : s))
        nav(`/play/game/${id}`)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        setStatus((s) => ({
          ...(s ?? { label: '', done: 0, total: 1, images: [] }),
          error: msg === 'not implemented' ? 'Die Spiel-Engine ist in dieser Version noch nicht verfügbar.' : msg,
          retry: () => void run(getSetup),
        }))
      }
    },
    [nav, onSetup],
  )

  const start = useCallback((setup: LobbySetup) => run(async () => setup), [run])
  const quick = useCallback(
    (base: LobbySetup | null) =>
      run(() => quickSetup(base, (label) => setStatus((s) => ({ ...(s ?? { done: 0, total: 1, images: [] }), label })))),
    [run],
  )
  return { status, start, quick, close: () => setStatus(null) }
}

export function StartOverlay({ status, onClose }: { status: StartStatus | null; onClose: () => void }) {
  const nav = useNavigate()
  const ratio = status ? Math.min(1, status.done / Math.max(1, status.total)) : 0
  const shown = status ? Math.max(status.images.length ? 4 : 0, Math.round(status.images.length * ratio)) : 0
  return createPortal(
    <AnimatePresence>
      {status && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden bg-bg/95 px-6 backdrop-blur"
          role="dialog"
          aria-modal="true"
          aria-label="Spiel wird vorbereitet"
        >
          <div className="pointer-events-none absolute inset-0 opacity-60 [background:radial-gradient(60%_50%_at_50%_40%,rgb(var(--acc-rgb)/.14),transparent_70%)]" />
          {/* card images popping in */}
          <div className="relative mb-8 h-[min(46vh,340px)] w-full max-w-3xl">
            {status.images.slice(0, shown).map((src, i) => {
              // golden-angle spiral: the first cards are already spread around the centre
              const angle = i * 2.39996 - Math.PI / 2
              const r = 0.3 + (i % 4) * 0.05
              const x = 50 + Math.cos(angle) * r * 100
              const y = 50 + Math.sin(angle) * r * 80
              return (
                <motion.img
                  key={src + i}
                  src={src}
                  alt=""
                  draggable={false}
                  initial={{ opacity: 0, scale: 0.4, rotate: 0, x: '-50%', y: '-50%' }}
                  animate={{ opacity: 1, scale: 1, rotate: ((i * 37) % 24) - 12, x: '-50%', y: '-50%' }}
                  transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                  className="absolute w-[clamp(54px,9vw,96px)] rounded-[4.75%/3.5%] shadow-[var(--shadow-card)] ring-1 ring-black/40"
                  style={{ left: `${Math.max(6, Math.min(94, x))}%`, top: `${Math.max(10, Math.min(90, y))}%`, zIndex: i }}
                />
              )
            })}
            {status.images[0] && (
              <motion.img
                src={status.images[0]}
                alt=""
                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                animate={{ opacity: 1, y: '-50%', x: '-50%', scale: 1 }}
                className="absolute left-1/2 top-1/2 z-[60] w-[clamp(120px,18vw,190px)] rounded-[4.75%/3.5%] shadow-[0_30px_80px_-20px_rgba(0,0,0,.9),0_0_0_1px_rgb(var(--acc-rgb)/.4)]"
              />
            )}
          </div>

          {status.error ? (
            <div className="relative flex max-w-md flex-col items-center gap-3 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-danger/15 text-[#ff8a87] ring-1 ring-danger/30">
                <AlertTriangle size={22} />
              </span>
              <div className="text-lg font-semibold">Spiel konnte nicht gestartet werden</div>
              <p className="text-sm text-muted">{status.error}</p>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                {status.retry && (
                  <Button variant="primary" icon={<RotateCcw size={16} />} onClick={status.retry}>
                    Nochmal versuchen
                  </Button>
                )}
                <Button variant="secondary" icon={<Eye size={16} />} onClick={() => nav('/play/game/demo')}>
                  Demo-Brett ansehen
                </Button>
                <Button variant="ghost" icon={<X size={16} />} onClick={onClose}>
                  Schließen
                </Button>
              </div>
            </div>
          ) : (
            <div className="relative w-full max-w-sm text-center">
              <div className="mb-1 font-logo text-xl font-semibold text-gold-2">Command Zone</div>
              <div className="mb-4 min-h-5 text-sm text-ink-2" aria-live="polite">
                {status.label}
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-white/8">
                <motion.div className="h-full rounded-full bg-gradient-to-r from-gold-deep via-gold to-gold-2" animate={{ width: `${Math.max(4, ratio * 100)}%` }} transition={{ ease: 'easeOut' }} />
              </div>
              <div className="mt-2 text-xs tabular-nums text-muted">
                {status.total > 1 ? `${status.done} / ${status.total} Karten` : ' '}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
