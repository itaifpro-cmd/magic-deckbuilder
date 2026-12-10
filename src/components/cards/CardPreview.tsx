/**
 * Global card zoom:
 *  - Mouse: hovering a card shows a large preview next to the cursor (after a short delay).
 *  - Touch: long-press opens a full-screen zoom (tap anywhere to close).
 * Usage: `const hover = useCardHover({ image, name })` and spread `{...hover}` on the element.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { RotateCw, X } from 'lucide-react'
import { useSettings } from '@/store/settings'

export interface PreviewData {
  name: string
  image?: string
  backImage?: string
  /** optional extra info shown under the zoomed card (e.g. P/T changes in game) */
  extra?: ReactNode
}

interface Ctx {
  show: (d: PreviewData, x: number, y: number) => void
  move: (x: number, y: number) => void
  hide: () => void
  open: (d: PreviewData) => void
  suppress: (v: boolean) => void
}

const PreviewCtx = createContext<Ctx | null>(null)

export function CardPreviewProvider({ children }: { children: ReactNode }) {
  const [hover, setHover] = useState<PreviewData | null>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState<PreviewData | null>(null)
  const [flipped, setFlipped] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const suppressed = useRef(false)
  const enabled = useSettings((s) => s.hoverPreview)

  const ctx = useMemo<Ctx>(
    () => ({
      show: (d, x, y) => {
        if (suppressed.current) return
        window.clearTimeout(timer.current)
        setPos({ x, y })
        timer.current = window.setTimeout(() => setHover(d), 140)
      },
      move: (x, y) => setPos({ x, y }),
      hide: () => {
        window.clearTimeout(timer.current)
        setHover(null)
      },
      open: (d) => {
        window.clearTimeout(timer.current)
        setHover(null)
        setFlipped(false)
        setZoom(d)
      },
      suppress: (v) => {
        suppressed.current = v
        if (v) {
          window.clearTimeout(timer.current)
          setHover(null)
        }
      },
    }),
    [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const W = typeof window !== 'undefined' ? window.innerWidth : 1200
  const H = typeof window !== 'undefined' ? window.innerHeight : 800
  const pw = Math.min(340, Math.max(240, W * 0.2))
  const ph = pw * (680 / 488)
  const left = pos.x + 24 + pw > W ? pos.x - 24 - pw : pos.x + 24
  const top = Math.min(Math.max(12, pos.y - ph / 2), H - ph - 12)

  return (
    <PreviewCtx.Provider value={ctx}>
      {children}
      <AnimatePresence>
        {enabled && hover?.image && (
          <motion.div
            key={hover.image}
            className="pointer-events-none fixed z-[90] hidden [@media(pointer:fine)]:block"
            style={{ left, top, width: pw }}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.08 } }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
          >
            <img src={hover.image} alt={hover.name} className="card-frame w-full shadow-[0_30px_60px_-15px_rgba(0,0,0,.9)] ring-1 ring-white/10" />
            {hover.backImage && (
              <img src={hover.backImage} alt="" className="card-frame absolute -right-6 top-6 -z-10 w-[60%] opacity-90 shadow-xl" />
            )}
            {hover.extra && <div className="glass mt-2 rounded-xl border border-white/10 p-2 text-sm">{hover.extra}</div>}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {zoom && (
          <motion.div
            className="fixed inset-0 z-[100] grid place-items-center bg-black/80 p-6 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setZoom(null)}
          >
            <motion.div
              className="relative flex w-full max-w-[min(420px,85vw)] flex-col items-center gap-3"
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            >
              {zoom.image ? (
                <img
                  src={flipped && zoom.backImage ? zoom.backImage : zoom.image}
                  alt={zoom.name}
                  className="card-frame max-h-[75dvh] w-full object-contain shadow-2xl"
                />
              ) : (
                <div className="card-frame grid w-full place-items-center bg-surface-2 p-6 text-center text-xl font-semibold">{zoom.name}</div>
              )}
              {zoom.extra && <div className="glass w-full rounded-xl border border-white/10 p-3 text-sm" onClick={(e) => e.stopPropagation()}>{zoom.extra}</div>}
              <div className="flex gap-2">
                {zoom.backImage && (
                  <button
                    className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/15"
                    onClick={(e) => {
                      e.stopPropagation()
                      setFlipped((f) => !f)
                    }}
                  >
                    <RotateCw size={16} /> Umdrehen
                  </button>
                )}
                <button className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/15" onClick={() => setZoom(null)}>
                  <X size={16} /> Schließen
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PreviewCtx.Provider>
  )
}

export function useCardPreview() {
  const ctx = useContext(PreviewCtx)
  if (!ctx) throw new Error('CardPreviewProvider missing')
  return ctx
}

/** Spreadable handlers: hover preview (mouse) + long-press zoom (touch). */
export function useCardHover(
  data: PreviewData | null | undefined,
  opts: {
    longPress?: boolean
    /** Context menu: right-click (mouse) / long-press (touch) call this instead of zooming. */
    onMenu?: (x: number, y: number, touch: boolean) => void
  } = {},
) {
  const ctx = useCardPreview()
  const lp = useRef<{ t: number; x: number; y: number } | null>(null)
  const fired = useRef(false)
  const longPress = opts.longPress ?? true
  const clear = useCallback(() => {
    if (lp.current) window.clearTimeout(lp.current.t)
    lp.current = null
  }, [])

  return useMemo(() => {
    if (!data) return {}
    return {
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse') ctx.show(data, e.clientX, e.clientY)
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse') ctx.move(e.clientX, e.clientY)
        else if (lp.current && Math.hypot(e.clientX - lp.current.x, e.clientY - lp.current.y) > 8) clear()
      },
      onPointerLeave: () => {
        ctx.hide()
        clear()
      },
      onPointerDown: (e: React.PointerEvent) => {
        fired.current = false
        if (e.pointerType !== 'mouse' && longPress) {
          clear()
          const x = e.clientX
          const y = e.clientY
          const t = window.setTimeout(() => {
            fired.current = true
            navigator.vibrate?.(10)
            if (opts.onMenu) opts.onMenu(x, y, true)
            else ctx.open(data)
          }, 420)
          lp.current = { t, x: e.clientX, y: e.clientY }
        }
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onContextMenu: (e: React.MouseEvent) => {
        const pt = (e.nativeEvent as PointerEvent).pointerType
        if (opts.onMenu && !fired.current && (pt === 'mouse' || pt === undefined || pt === '')) {
          e.preventDefault()
          ctx.hide()
          opts.onMenu(e.clientX, e.clientY, false)
          return
        }
        if (fired.current || pt !== 'mouse') e.preventDefault()
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (fired.current) {
          e.preventDefault()
          e.stopPropagation()
          fired.current = false
        }
      },
    }
  }, [data?.image, data?.name, data?.backImage, data?.extra, ctx, clear, longPress, opts.onMenu])
}
