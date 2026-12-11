/**
 * Photoshop-like free transform for the picture of a custom artwork: the picture's bounds are shown
 * even where they reach beyond the card (with a faint ghost of the picture there), with handles to
 * scale (corners and edges, anchored at the opposite side; Alt = from the centre) and to rotate
 * (handle above the top edge or just outside a corner; Shift = 15° steps). Moving, scaling and the
 * picture's edges snap to the card edges, the picture window and the centre lines (Ctrl/⌘ = no snapping).
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { ArtTransform } from '@/lib/customArt/types'
import { pictureSize, type Picture } from '@/lib/customArt/image'

export interface Win {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Everything needed to map a transform onto the stage (px of the card element on screen). */
export interface StageCtx {
  sw: number
  sh: number
  win: Win
  iw: number
  ih: number
}

export interface Geo {
  cx: number
  cy: number
  w: number
  h: number
  /** radians */
  a: number
}

export interface Guides {
  v: number[]
  h: number[]
}
export const NO_GUIDES: Guides = { v: [], h: [] }

const SNAP_PX = 7

function frameOf(c: StageCtx) {
  const wx = c.win.x0 * c.sw
  const wy = c.win.y0 * c.sh
  const ww = (c.win.x1 - c.win.x0) * c.sw
  const wh = (c.win.y1 - c.win.y0) * c.sh
  return { wx, wy, ww, wh, base: Math.max(ww / c.iw, wh / c.ih) }
}

/** Picture box on the stage for a transform (same maths as drawArt in render.ts). */
export function geoOf(c: StageCtx, t: ArtTransform): Geo {
  const f = frameOf(c)
  const s = f.base * t.scale
  return { cx: f.wx + f.ww / 2 + t.x * f.ww, cy: f.wy + f.wh / 2 + t.y * f.wh, w: c.iw * s, h: c.ih * s, a: (t.rotate * Math.PI) / 180 }
}

/** Transform offsets for a picture centre on the stage. */
export function centerToT(c: StageCtx, cx: number, cy: number) {
  const f = frameOf(c)
  return { x: (cx - (f.wx + f.ww / 2)) / f.ww, y: (cy - (f.wy + f.wh / 2)) / f.wh }
}

/** Axis-aligned bounds of the (rotated) picture. */
function bounds(g: Geo) {
  const c = Math.abs(Math.cos(g.a))
  const s = Math.abs(Math.sin(g.a))
  const hw = (g.w * c + g.h * s) / 2
  const hh = (g.w * s + g.h * c) / 2
  return { x: [g.cx - hw, g.cx, g.cx + hw], y: [g.cy - hh, g.cy, g.cy + hh] }
}

function targets(c: StageCtx) {
  const f = frameOf(c)
  const uniq = (a: number[]) => [...new Set(a.map((v) => Math.round(v * 100) / 100))]
  return { x: uniq([0, c.sw / 2, c.sw, f.wx, f.wx + f.ww]), y: uniq([0, c.sh / 2, c.sh, f.wy, f.wy + f.wh]) }
}

/** Snap a moved picture: its edges or centre onto card edges, window edges and centre lines. */
export function snapMove(c: StageCtx, g: Geo): { cx: number; cy: number; guides: Guides } {
  const b = bounds(g)
  const tg = targets(c)
  const axis = (edges: number[], ts: number[]) => {
    let best: { d: number; t: number } | null = null
    for (const e of edges) for (const t of ts) if (Math.abs(t - e) <= SNAP_PX && (!best || Math.abs(t - e) < Math.abs(best.d))) best = { d: t - e, t }
    return best
  }
  const sx = axis(b.x, tg.x)
  const sy = axis(b.y, tg.y)
  return { cx: g.cx + (sx?.d ?? 0), cy: g.cy + (sy?.d ?? 0), guides: { v: sx ? [sx.t] : [], h: sy ? [sy.t] : [] } }
}

/** Snap a scale factor k (about anchor ax/ay) so that a moving edge lands on a target. */
function snapScale(c: StageCtx, g0: Geo, ax: number, ay: number, k: number): { k: number; guides: Guides } {
  const b = bounds(g0)
  const tg = targets(c)
  let best: { d: number; k: number; v?: number; h?: number } | null = null
  const tryAxis = (edges: number[], a: number, ts: number[], dir: 'v' | 'h') => {
    for (const e0 of edges) {
      if (Math.abs(e0 - a) < 1) continue
      const e = a + (e0 - a) * k
      for (const t of ts) {
        const d = Math.abs(t - e)
        const k2 = (t - a) / (e0 - a)
        if (d <= SNAP_PX && k2 > 0 && (!best || d < best.d)) best = { d, k: k2, [dir]: t }
      }
    }
  }
  tryAxis([b.x[0], b.x[2]], ax, tg.x, 'v')
  tryAxis([b.y[0], b.y[2]], ay, tg.y, 'h')
  if (!best) return { k, guides: NO_GUIDES }
  const hit = best as { d: number; k: number; v?: number; h?: number }
  return { k: hit.k, guides: { v: hit.v != null ? [hit.v] : [], h: hit.h != null ? [hit.h] : [] } }
}

export function snapAngle(deg: number, fine: boolean) {
  if (fine) return Math.round(deg / 15) * 15
  const q = Math.round(deg / 90) * 90
  return Math.abs(deg - q) < 3 ? q : deg
}

const rot = (x: number, y: number, a: number) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) })

/** resize cursor matching the handle's direction on screen */
function resizeCursor(ux: number, uy: number, a: number) {
  const deg = (((Math.atan2(uy, ux) + a) * 180) / Math.PI + 360) % 180
  const i = Math.round(deg / 45) % 4
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][i]
}

const HANDLES: [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
]

type Drag =
  | { kind: 'scale'; id: number; t0: ArtTransform; g0: Geo; ux: number; uy: number }
  | { kind: 'rotate'; id: number; t0: ArtTransform; g0: Geo; a0: number }

export function TransformBox({
  stageRef,
  ctx,
  transform,
  picture,
  guides,
  setGuides,
  onChange,
  clampScale,
  onDragging,
}: {
  stageRef: RefObject<HTMLElement | null>
  ctx: StageCtx
  transform: ArtTransform
  picture: Picture
  guides: Guides
  setGuides: (g: Guides) => void
  onChange: (t: ArtTransform) => void
  clampScale: (s: number) => number
  onDragging?: (on: boolean) => void
}) {
  const g = geoOf(ctx, transform)
  const drag = useRef<Drag | null>(null)

  // ghost of the picture (shown only outside the card: the card canvas lies above it)
  const ghostRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ghostRef.current
    if (!cv) return
    const { w, h } = pictureSize(picture)
    const k = Math.min(1, 1024 / Math.max(w, h))
    cv.width = Math.max(1, Math.round(w * k))
    cv.height = Math.max(1, Math.round(h * k))
    cv.getContext('2d')?.drawImage(picture, 0, 0, cv.width, cv.height)
  }, [picture])

  const local = (e: React.PointerEvent) => {
    const el = stageRef.current
    const r = el?.getBoundingClientRect()
    // the stage may be shown zoomed out (CSS scale): back to its own px
    const z = el && r && el.clientWidth ? r.width / el.clientWidth : 1
    return { x: (e.clientX - (r?.left ?? 0)) / z, y: (e.clientY - (r?.top ?? 0)) / z }
  }

  const start = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = d
    onDragging?.(true)
  }

  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    e.stopPropagation()
    const p = local(e)
    const snap = !(e.ctrlKey || e.metaKey)
    if (d.kind === 'rotate') {
      const a = Math.atan2(p.y - d.g0.cy, p.x - d.g0.cx)
      let deg = d.t0.rotate + ((a - d.a0) * 180) / Math.PI
      deg = ((deg + 180) % 360 + 360) % 360 - 180
      deg = snapAngle(deg, e.shiftKey)
      if (!e.shiftKey && !snap) deg = Math.round(deg * 10) / 10
      onChange({ ...d.t0, rotate: Math.round(deg * 10) / 10 })
      return
    }
    const { g0, t0, ux, uy } = d
    // the dragged handle and the fixed anchor (opposite side, or the centre with Alt)
    const hv = rot((ux * g0.w) / 2, (uy * g0.h) / 2, g0.a)
    const anchor = e.altKey ? { x: g0.cx, y: g0.cy } : { x: g0.cx - hv.x, y: g0.cy - hv.y }
    const hx = g0.cx + hv.x - anchor.x
    const hy = g0.cy + hv.y - anchor.y
    let k = ((p.x - anchor.x) * hx + (p.y - anchor.y) * hy) / (hx * hx + hy * hy || 1)
    k = clampScale(t0.scale * Math.max(k, 0.01)) / t0.scale
    let gd = NO_GUIDES
    if (snap) ({ k, guides: gd } = snapScale(ctx, g0, anchor.x, anchor.y, k))
    setGuides(gd)
    const cx = anchor.x + (g0.cx - anchor.x) * k
    const cy = anchor.y + (g0.cy - anchor.y) * k
    onChange({ ...t0, ...centerToT(ctx, cx, cy), scale: t0.scale * k })
  }

  const end = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    e.stopPropagation()
    drag.current = null
    onDragging?.(false)
    setGuides(NO_GUIDES)
  }

  const box = {
    left: g.cx - g.w / 2,
    top: g.cy - g.h / 2,
    width: g.w,
    height: g.h,
    transform: `rotate(${transform.rotate}deg)`,
  }
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end }

  return (
    <>
      {/* ghost: below the card canvas */}
      <div className="pointer-events-none absolute z-0" style={box}>
        <canvas ref={ghostRef} className="h-full w-full opacity-30" style={{ transform: transform.flipX ? 'scaleX(-1)' : undefined }} />
      </div>
      {/* bounds and handles: above the card */}
      <div className="pointer-events-none absolute z-20" style={box}>
        <div className="absolute inset-0 outline outline-1 outline-sky-400/90 [outline-offset:0]" />
        {/* rotate zones just outside the corners */}
        {HANDLES.filter(([ux, uy]) => ux && uy).map(([ux, uy]) => (
          <div
            key={`r${ux}${uy}`}
            className="pointer-events-auto absolute h-6 w-6"
            style={{ left: `${(ux + 1) * 50}%`, top: `${(uy + 1) * 50}%`, transform: `translate(${ux < 0 ? -100 : 0}%, ${uy < 0 ? -100 : 0}%)`, cursor: 'alias' }}
            title="Ziehen zum Drehen (Shift = 15°-Schritte)"
            onPointerDown={(e) => {
              const p = local(e)
              start(e, { kind: 'rotate', id: e.pointerId, t0: transform, g0: g, a0: Math.atan2(p.y - g.cy, p.x - g.cx) })
            }}
            {...handlers}
          />
        ))}
        {/* rotate handle above the top edge */}
        <div className="absolute left-1/2 top-0 h-6 w-px -translate-y-full bg-sky-400/90" />
        <div
          className="pointer-events-auto absolute left-1/2 top-0 grid h-4 w-4 -translate-x-1/2 -translate-y-[calc(100%+22px)] cursor-grab place-items-center rounded-full border border-sky-400 bg-white shadow active:cursor-grabbing"
          title="Ziehen zum Drehen (Shift = 15°-Schritte)"
          onPointerDown={(e) => {
            const p = local(e)
            start(e, { kind: 'rotate', id: e.pointerId, t0: transform, g0: g, a0: Math.atan2(p.y - g.cy, p.x - g.cx) })
          }}
          {...handlers}
        />
        {/* scale handles */}
        {HANDLES.map(([ux, uy]) => (
          <div
            key={`s${ux}${uy}`}
            className="pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 border border-sky-500 bg-white shadow-sm"
            style={{ left: `${(ux + 1) * 50}%`, top: `${(uy + 1) * 50}%`, cursor: resizeCursor(ux, uy, g.a) }}
            title="Ziehen zum Skalieren (Alt = von der Mitte aus)"
            onPointerDown={(e) => start(e, { kind: 'scale', id: e.pointerId, t0: transform, g0: g, ux, uy })}
            {...handlers}
          />
        ))}
      </div>
      {/* snap guides */}
      {guides.v.map((x) => (
        <div key={`v${x}`} className="pointer-events-none absolute -bottom-6 -top-6 z-20 w-px bg-fuchsia-500" style={{ left: x }} />
      ))}
      {guides.h.map((y) => (
        <div key={`h${y}`} className="pointer-events-none absolute -left-6 -right-6 z-20 h-px bg-fuchsia-500" style={{ top: y }} />
      ))}
    </>
  )
}

/**
 * View zoom so that the whole picture box (and its handles) fits into the space around the card,
 * like zooming out in Photoshop. 1 = card at full size.
 */
export function fitZoom(c: StageCtx, t: ArtTransform, availW: number, availH: number) {
  const g = geoOf(c, t)
  const cs = Math.abs(Math.cos(g.a))
  const sn = Math.abs(Math.sin(g.a))
  const hw = (g.w * cs + g.h * sn) / 2
  const hh = (g.w * sn + g.h * cs) / 2
  // extent from the card centre, plus room for the handles (rotate handle above)
  const ex = Math.max(c.sw / 2, Math.abs(g.cx - hw - c.sw / 2), Math.abs(g.cx + hw - c.sw / 2)) + 16
  const ey = Math.max(c.sh / 2, Math.abs(g.cy - hh - c.sh / 2), Math.abs(g.cy + hh - c.sh / 2)) + 40
  const z = Math.min(1, availW / (2 * ex), availH / (2 * ey))
  return Math.max(0.3, Math.round(z * 50) / 50)
}

/** Size of an element, kept up to date. */
export function useElementSize(ref: RefObject<HTMLElement | null>, deps: unknown[] = []) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return size
}
