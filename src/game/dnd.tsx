/**
 * Tiny pointer-events drag & drop for the game board (mouse + touch).
 *
 * - `useDraggable(payload)` returns handlers to spread on a card.
 * - `dropProps(id)` marks an element as drop target (`data-drop-id`).
 * - The provider asks the board which targets are valid when a drag starts
 *   (`getTargets`) and reports the drop (`onDrop`). Hit testing uses
 *   `elementsFromPoint`, so the innermost/topmost valid element wins.
 * - Drag state lives in a small zustand store, so only the ghost and the
 *   affected targets re-render while the pointer moves.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { useCardPreview } from '@/components/cards/CardPreview'
import { useSettings } from '@/store/settings'

export interface DragPayload {
  cardId: string
  image?: string
  name: string
}

/** 'play' = real game action, 'manual' = sandbox move (shown more subtly) */
export type TargetKind = 'play' | 'manual'

interface DragData {
  payload: DragPayload
  x: number
  y: number
  vx: number
  targets: Map<string, TargetKind>
  overId: string | null
}

interface DragStore {
  drag: DragData | null
  start: (d: DragData) => void
  move: (x: number, y: number, overId: string | null) => void
  end: () => void
}

export const useDragStore = create<DragStore>((set) => ({
  drag: null,
  start: (d) => set({ drag: d }),
  move: (x, y, overId) =>
    set((s) => (s.drag ? { drag: { ...s.drag, vx: x - s.drag.x, x, y, overId } } : s)),
  end: () => set({ drag: null }),
}))

interface DndConfig {
  getTargets: (p: DragPayload) => Map<string, TargetKind>
  /** `at` = pointer position of the drop (viewport px) */
  onDrop: (p: DragPayload, targetId: string | null, at?: { x: number; y: number }) => void
}

type DndCtxValue = { cfg: React.MutableRefObject<DndConfig> }
const gDnd = globalThis as unknown as { __mfDndCtx?: React.Context<DndCtxValue | null> }
const DndCtx = (gDnd.__mfDndCtx ??= createContext<DndCtxValue | null>(null))

export function DndProvider({ children, getTargets, onDrop }: DndConfig & { children: ReactNode }) {
  const cfg = useRef<DndConfig>({ getTargets, onDrop })
  cfg.current = { getTargets, onDrop }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && useDragStore.getState().drag) useDragStore.getState().end()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const value = useMemo(() => ({ cfg }), [])
  return (
    <DndCtx.Provider value={value}>
      {children}
      <DragGhost />
    </DndCtx.Provider>
  )
}

function hitTest(x: number, y: number, targets: Map<string, TargetKind>): string | null {
  const els = document.elementsFromPoint(x, y)
  for (const el of els) {
    const host = (el as HTMLElement).closest?.('[data-drop-id]') as HTMLElement | null
    if (!host) continue
    const id = host.dataset.dropId!
    if (targets.has(id)) return id
  }
  return null
}

/** Handlers for a draggable element. `null` payload disables dragging. */
export function useDraggable(payload: DragPayload | null) {
  const ctx = useContext(DndCtx)
  const preview = useCardPreview()
  const haptics = useSettings((s) => s.haptics)
  const justDragged = useRef(false)

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!payload || !ctx) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const sx = e.clientX
      const sy = e.clientY
      const pid = e.pointerId
      const threshold = e.pointerType === 'mouse' ? 6 : 9
      let started = false
      justDragged.current = false

      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return
        if (!started) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return
          started = true
          preview.suppress(true)
          const targets = ctx.cfg.current.getTargets(payload)
          useDragStore.getState().start({ payload, x: ev.clientX, y: ev.clientY, vx: 0, targets, overId: null })
          if (haptics) navigator.vibrate?.(8)
        }
        ev.preventDefault()
        const d = useDragStore.getState().drag
        if (!d) return
        const over = hitTest(ev.clientX, ev.clientY, d.targets)
        if (over && over !== d.overId && haptics) navigator.vibrate?.(4)
        useDragStore.getState().move(ev.clientX, ev.clientY, over)
      }
      const finish = (ev: PointerEvent, cancelled: boolean) => {
        if (ev.pointerId !== pid) return
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        if (!started) return
        justDragged.current = true
        window.setTimeout(() => (justDragged.current = false), 50)
        preview.suppress(false)
        const d = useDragStore.getState().drag
        useDragStore.getState().end()
        if (!d || cancelled) return
        const target = hitTest(ev.clientX, ev.clientY, d.targets)
        ctx.cfg.current.onDrop(payload, target, { x: ev.clientX, y: ev.clientY })
      }
      const up = (ev: PointerEvent) => finish(ev, false)
      const cancel = (ev: PointerEvent) => finish(ev, true)
      window.addEventListener('pointermove', move, { passive: false })
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
    },
    [payload, ctx, preview, haptics],
  )

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (justDragged.current) {
      e.stopPropagation()
      e.preventDefault()
    }
  }, [])

  return { onPointerDown, onClickCapture }
}

export type DropState = 'none' | 'idle' | 'valid' | 'manual' | 'over' | 'over-manual'

/** Subscribe to the drop state of one target id. */
export function useDropState(id: string): DropState {
  return useDragStore((s) => {
    if (!s.drag) return 'none'
    const k = s.drag.targets.get(id)
    if (!k) return 'idle'
    if (s.drag.overId === id) return k === 'play' ? 'over' : 'over-manual'
    return k === 'play' ? 'valid' : 'manual'
  })
}

export function useIsDragging(cardId: string) {
  return useDragStore((s) => s.drag?.payload.cardId === cardId)
}

export function dropClass(s: DropState): string {
  switch (s) {
    case 'valid':
      return 'ring-2 ring-gold/70 shadow-[0_0_22px_-2px_rgb(var(--acc-rgb)/.55)]'
    case 'over':
      return 'ring-[3px] ring-gold-2 shadow-[0_0_34px_2px_rgb(var(--acc-rgb)/.8)] scale-[1.03]'
    case 'manual':
      return 'ring-1 ring-dashed ring-white/30'
    case 'over-manual':
      return 'ring-2 ring-white/70 bg-white/5'
    default:
      return ''
  }
}

function DragGhost() {
  const drag = useDragStore((s) => s.drag)
  if (!drag) return null
  const tilt = Math.max(-14, Math.min(14, drag.vx * 0.9))
  const over = drag.overId != null
  return (
    <div className="pointer-events-none fixed left-0 top-0 z-[200]" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}>
      <div
        className="w-[clamp(84px,9vw,132px)] -translate-x-1/2 -translate-y-[60%] transition-transform duration-100"
        style={{ rotate: `${tilt}deg`, scale: over ? '0.9' : '1.06' }}
      >
        {drag.payload.image ? (
          <img
            src={drag.payload.image}
            alt={drag.payload.name}
            className={`card-frame w-full rounded-[4.75%/3.5%] shadow-[0_24px_48px_-10px_rgba(0,0,0,.9)] ${over ? 'ring-2 ring-gold-2' : 'ring-1 ring-white/20'}`}
          />
        ) : (
          <div className="card-frame grid w-full place-items-center rounded-[4.75%/3.5%] bg-surface-3 p-2 text-center text-xs font-semibold ring-1 ring-white/20">
            {drag.payload.name}
          </div>
        )}
      </div>
    </div>
  )
}

/** Merge several handler objects (e.g. hover preview + drag) into one props object. */
// last pointer type (contextmenu events don't reliably carry one on Android)
let lastPointer: string = 'mouse'
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => (lastPointer = e.pointerType || 'mouse'), { capture: true, passive: true })
}
/** 'mouse' | 'touch' | 'pen' of the most recent pointerdown. */
export function lastPointerType() {
  return lastPointer
}

export function mergeHandlers(...objs: (object | undefined | null)[]) {
  const out: Record<string, unknown> = {}
  for (const o of objs) {
    if (!o) continue
    for (const [k, v] of Object.entries(o)) {
      const prev = out[k]
      if (typeof v === 'function' && typeof prev === 'function') {
        out[k] = (...args: unknown[]) => {
          ;(prev as (...a: unknown[]) => void)(...args)
          ;(v as (...a: unknown[]) => void)(...args)
        }
      } else out[k] = v
    }
  }
  return out
}
