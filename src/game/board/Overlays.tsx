/**
 * Visual overlays: attack/block arrows, floating damage/life numbers, turn banner.
 * All pointer-events: none – they never block interaction.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { GameEvent, TargetRef } from '@/engine/types'
import { refId } from '../engineSafe'
import { useBoard } from './context'
import { useSpotlight } from '../spotlight'
import { useSettings } from '@/store/settings'

function centerOf(dropId: string): { x: number; y: number } | null {
  const el = document.querySelector(`[data-drop-id="${CSS.escape(dropId)}"], [data-card-id="${CSS.escape(dropId.replace(/^card:/, ''))}"]`) as HTMLElement | null
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (!r.width) return null
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

interface Arrow {
  key: string
  from: { x: number; y: number }
  to: { x: number; y: number }
  color: string
  draft: boolean
}

export function CombatArrows() {
  const b = useBoard()
  const [arrows, setArrows] = useState<Arrow[]>([])
  const attacks = b.attackDraft.length ? b.attackDraft.map((a) => ({ ...a, draft: true })) : (b.state.combat?.attackers ?? []).map((a) => ({ ...a, draft: false }))
  const blocks = b.blockDraft.length ? b.blockDraft.map((x) => ({ ...x, draft: true })) : (b.state.combat?.blockers ?? []).map((x) => ({ ...x, draft: false }))
  const sig = JSON.stringify([attacks, blocks])

  useLayoutEffect(() => {
    let raf = 0
    const compute = () => {
      const out: Arrow[] = []
      for (const a of attacks) {
        const from = centerOf(`card:${a.cardId}`)
        const to = centerOf(refId(a.target as TargetRef))
        if (from && to) out.push({ key: `a-${a.cardId}`, from, to, color: '#ef5a3c', draft: a.draft })
      }
      for (const x of blocks) {
        const from = centerOf(`card:${x.blockerId}`)
        const to = centerOf(`card:${x.attackerId}`)
        if (from && to) out.push({ key: `b-${x.blockerId}`, from, to, color: '#5aa7ff', draft: x.draft })
      }
      setArrows(out)
    }
    const schedule = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(compute)
    }
    // layout animations move cards for a moment – recompute a few times
    schedule()
    const t1 = window.setTimeout(schedule, 250)
    const t2 = window.setTimeout(schedule, 600)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, true)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t1)
      window.clearTimeout(t2)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, b.state])

  if (!arrows.length) return null
  return (
    <svg className="pointer-events-none fixed inset-0 z-[60] h-full w-full">
      <defs>
        {['#ef5a3c', '#5aa7ff'].map((c) => (
          <marker key={c} id={`head-${c.slice(1)}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={c} />
          </marker>
        ))}
      </defs>
      {arrows.map((a) => {
        const dx = a.to.x - a.from.x
        const dy = a.to.y - a.from.y
        const len = Math.hypot(dx, dy) || 1
        const shorten = 26
        const tx = a.to.x - (dx / len) * shorten
        const ty = a.to.y - (dy / len) * shorten
        const mx = (a.from.x + tx) / 2 - dy * 0.12
        const my = (a.from.y + ty) / 2 + dx * 0.12
        const d = `M${a.from.x},${a.from.y} Q${mx},${my} ${tx},${ty}`
        return (
          <g key={a.key}>
            <path d={d} stroke="rgba(0,0,0,.55)" strokeWidth={7} fill="none" strokeLinecap="round" />
            <motion.path
              d={d}
              stroke={a.color}
              strokeWidth={4}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={a.draft ? '10 7' : undefined}
              markerEnd={`url(#head-${a.color.slice(1)})`}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 0.95 }}
              transition={{ duration: 0.3 }}
            />
          </g>
        )
      })}
    </svg>
  )
}

interface Floater {
  id: number
  x: number
  y: number
  text: string
  color: string
}

export function FloatingNumbers({ events, tick }: { events: GameEvent[]; tick: number }) {
  const [items, setItems] = useState<Floater[]>([])
  const seq = useRef(0)
  useEffect(() => {
    if (!events.length) return
    const add: Floater[] = []
    for (const e of events) {
      let target: string | null = null
      let text = ''
      let color = ''
      if (e.kind === 'damage' && e.amount > 0) {
        target = refId(e.target)
        text = `−${e.amount}`
        color = '#ff6b5a'
      } else if (e.kind === 'life' && e.delta !== 0) {
        target = `player:${e.playerId}`
        text = e.delta > 0 ? `+${e.delta}` : `${e.delta}`
        color = e.delta > 0 ? '#3ecf8e' : '#ff6b5a'
        // damage events to players already produce a number
        if (e.delta < 0 && events.some((x) => x.kind === 'damage' && x.target.kind === 'player' && x.target.id === e.playerId)) continue
      }
      if (!target) continue
      const c = centerOf(target)
      if (!c) continue
      add.push({ id: ++seq.current, x: c.x + (Math.random() * 16 - 8), y: c.y, text, color })
    }
    if (!add.length) return
    setItems((s) => [...s, ...add].slice(-16))
    const ids = add.map((a) => a.id)
    const t = window.setTimeout(() => setItems((s) => s.filter((x) => !ids.includes(x.id))), 1300)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])

  return (
    <div className="pointer-events-none fixed inset-0 z-[70]">
      <AnimatePresence>
        {items.map((f) => (
          <motion.div
            key={f.id}
            className="absolute text-2xl font-black drop-shadow-[0_2px_6px_rgba(0,0,0,.9)]"
            style={{ left: f.x, top: f.y, color: f.color, x: '-50%' }}
            initial={{ opacity: 0, y: 0, scale: 0.6 }}
            animate={{ opacity: 1, y: -46, scale: 1.1 }}
            exit={{ opacity: 0, y: -70 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          >
            {f.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

export function TurnBanner() {
  const { state } = useBoard()
  const [show, setShow] = useState<{ key: string; text: string; color: string } | null>(null)
  const last = useRef<string | null>(null)
  useEffect(() => {
    const key = `${state.turn}-${state.activePlayerId}`
    if (last.current === null) {
      last.current = key
      return
    }
    if (last.current === key) return
    last.current = key
    const p = state.players.find((x) => x.id === state.activePlayerId)
    if (!p) return
    setShow({ key, text: p.isHuman ? 'Dein Zug' : `Zug von ${p.name}`, color: p.color })
    const t = window.setTimeout(() => setShow(null), 1300)
    return () => window.clearTimeout(t)
  }, [state.turn, state.activePlayerId, state.players])

  // a full-screen event spotlight owns the centre – don't stack the turn banner underneath it
  const spotFull = useSpotlight((s) => !!s.current && !s.current.subtle)
  const spotMode = useSettings((s) => s.eventSpotlight ?? 'full')
  const hidden = spotFull && spotMode === 'full'

  return (
    <AnimatePresence>
      {show && !hidden && (
        <motion.div
          key={show.key}
          className="pointer-events-none fixed inset-x-0 top-[38%] z-[75] flex justify-center"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.22 }}
        >
          <div className="relative overflow-hidden rounded-2xl px-10 py-4 text-center">
            <div className="absolute inset-0 bg-black/55 backdrop-blur-md" />
            <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${show.color}, transparent)` }} />
            <div className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${show.color}, transparent)` }} />
            <div className="relative font-display text-2xl font-semibold tracking-wide md:text-3xl" style={{ color: show.color }}>
              {show.text}
            </div>
            <div className="relative text-xs text-ink-2">Zug {state.turn}</div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
