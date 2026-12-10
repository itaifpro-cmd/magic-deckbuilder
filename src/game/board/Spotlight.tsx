/**
 * Centre-screen event spotlight (casts, resolutions, attacks, blocks, combat damage,
 * triggers, lands, eliminations). Queue lives in ../spotlight.ts; tap anywhere to skip.
 * While a decision dialog is open the announcement becomes a non-blocking banner at the top.
 */
import { useEffect, useMemo } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { clsx } from 'clsx'
import { Ban, Copy, Hand, Layers, Shield, Skull, Sparkles, Swords, Zap } from 'lucide-react'
import { OracleText } from '@/components/cards/ManaCost'
import { SPEED_FACTOR, useSettings } from '@/store/settings'
import { useSpotlight, type Spotlight } from '../spotlight'

const KIND_ICON = {
  cast: Sparkles,
  resolve: Layers,
  ability: Zap,
  trigger: Zap,
  counter: Ban,
  attack: Swords,
  block: Shield,
  combat: Swords,
  land: Sparkles,
  eliminated: Skull,
  manual: Hand,
} as const

function anchorOffset(selector: string | null, fallback: { x: number; y: number }) {
  if (typeof window === 'undefined') return fallback
  const el = selector ? document.querySelector(selector) : null
  const W = window.innerWidth
  const H = window.innerHeight
  if (!el) return { x: fallback.x * W, y: fallback.y * H }
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2 - W / 2, y: r.top + r.height / 2 - H / 2 }
}

export function SpotlightLayer({ decisionOpen, isMobile }: { decisionOpen: boolean; isMobile: boolean }) {
  const current = useSpotlight((s) => s.current)
  const backlog = useSpotlight((s) => s.queue.length)
  const mode = useSettings((s) => s.eventSpotlight ?? 'full')
  const speed = SPEED_FACTOR[useSettings((s) => s.gameSpeed)]
  const reduce = !!useReducedMotion()

  // pull the next announcement when idle
  useEffect(() => {
    if (!current && backlog > 0) useSpotlight.getState().next()
  }, [current, backlog])

  useEffect(() => {
    if (mode === 'off') useSpotlight.getState().clear()
  }, [mode])

  // hold time
  useEffect(() => {
    if (!current) return
    const ms = current.duration * speed * (mode === 'compact' ? 0.7 : 1) * (backlog >= 2 ? 0.6 : 1) * (current.mine ? 0.8 : 1)
    const t = window.setTimeout(() => useSpotlight.setState({ current: null }), Math.max(450, ms))
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id])

  if (mode === 'off') return null
  const skip = () => useSpotlight.setState({ current: null })
  // manual-action notes never block the board: always a banner
  const banner = !!current && (decisionOpen || mode === 'compact' || !!current.subtle || current.kind === 'manual')

  return (
    <>
      {/* full-screen, tap to skip */}
      <AnimatePresence mode="wait">
        {current && !banner && (
          <motion.div
            key={current.id}
            data-spot-kind={current.kind}
            className="fixed inset-0 z-[78] flex items-center justify-center px-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: reduce ? 0.12 : 0.28 } }}
            transition={{ duration: 0.16 }}
            onPointerDown={(e) => {
              e.preventDefault()
              skip()
            }}
            role="status"
            aria-live="polite"
          >
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(6,7,10,.82),rgba(6,7,10,.55)_75%)]" />
            <FullSpot s={current} reduce={reduce} isMobile={isMobile} />
            <span className="pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom)+14px)] left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-[11px] text-white/70 ring-1 ring-white/10">Tippen zum Überspringen</span>
          </motion.div>
        )}
      </AnimatePresence>
      {/* banner: compact mode, lands, or while a decision dialog is open (never blocks) */}
      <AnimatePresence mode="wait">
        {current && banner && (
          <motion.div
            key={current.id}
            data-spot-kind={current.kind}
            data-spot-banner=""
            className={clsx('pointer-events-none fixed inset-x-0 flex justify-center px-3', decisionOpen ? 'z-[87]' : 'z-[78]')}
            style={{ top: `calc(env(safe-area-inset-top) + ${decisionOpen ? 8 : 58}px)` }}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -14, scale: 0.96 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            role="status"
            aria-live="polite"
          >
            <BannerSpot s={current} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

function Label({ s }: { s: Spotlight }) {
  const Icon = s.label?.startsWith('Kopie') ? Copy : KIND_ICON[s.kind]
  const tone =
    s.kind === 'attack' || s.kind === 'combat'
      ? 'bg-[#ef5a3c]/20 text-[#ffb3a0] ring-[#ef5a3c]/40'
      : s.kind === 'block'
        ? 'bg-info/20 text-[#b9dcff] ring-info/40'
        : s.kind === 'counter' || s.kind === 'eliminated'
          ? 'bg-danger/20 text-[#ffb4b1] ring-danger/40'
          : s.kind === 'manual'
            ? 'bg-[#ffcf7a]/15 text-[#ffdf9e] ring-[#ffcf7a]/45'
            : s.label?.startsWith('Kopie')
              ? 'bg-[#7cc4ff]/15 text-[#9fd4ff] ring-[#7cc4ff]/40'
              : 'bg-gold/15 text-gold-2 ring-gold/40'
  const text = s.label ?? (s.kind === 'cast' ? 'Zauber' : s.kind === 'land' ? 'Land' : '')
  if (!text) return null
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1', tone)}>
      <Icon size={11} /> {text}
    </span>
  )
}

function Lines({ lines, className }: { lines?: string[]; className?: string }) {
  if (!lines?.length) return null
  return (
    <ul className={clsx('space-y-1 text-sm', className)}>
      {lines.map((l, i) => (
        <li key={i} className="flex items-start gap-2 text-ink">
          <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
          <span>{l}</span>
        </li>
      ))}
    </ul>
  )
}

function FullSpot({ s, reduce, isMobile }: { s: Spotlight; reduce: boolean; isMobile: boolean }) {
  // cast: fly in from the caster, shrink towards the stack on exit
  const from = useMemo(() => anchorOffset(s.playerId ? `[data-drop-id="player:${s.playerId}"]` : null, { x: 0, y: s.mine ? 0.42 : -0.38 }), [s.playerId, s.mine])
  const to = useMemo(() => anchorOffset('[data-spot-anchor="stack"]', { x: isMobile ? 0.3 : 0.36, y: -0.22 }), [isMobile])
  const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }

  if (s.kind === 'cast' || s.kind === 'counter') {
    const c = s.cards[0]
    const motionProps = reduce
      ? fade
      : {
          initial: { opacity: 0, scale: 0.3, x: from.x, y: from.y, rotate: -4 },
          animate: { opacity: 1, scale: 1, x: 0, y: 0, rotate: 0 },
          exit: s.kind === 'cast' ? { opacity: 0, scale: 0.18, x: to.x, y: to.y } : { opacity: 0, scale: 0.8 },
        }
    return (
      <motion.div {...motionProps} transition={{ type: 'spring', stiffness: 260, damping: 26 }} className="relative flex flex-col items-center gap-3">
        <div className="relative">
          {c?.image ? (
            <img
              src={c.image}
              alt={c.name}
              draggable={false}
              className={clsx(
                'h-[min(48vh,500px)] w-auto rounded-[4.75%/3.5%] shadow-[0_40px_90px_-20px_rgba(0,0,0,.95)] ring-1 ring-white/15 md:h-[min(54vh,520px)]',
                s.kind === 'counter' && 'grayscale',
              )}
              style={{ boxShadow: s.color ? `0 0 0 2px ${s.color}88, 0 40px 90px -20px rgba(0,0,0,.95)` : undefined }}
            />
          ) : (
            <div className="grid h-[40vh] w-[29vh] place-items-center rounded-2xl bg-surface-2 text-lg font-semibold">{c?.name}</div>
          )}
          {s.kind === 'counter' && (
            <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 rounded-xl border-4 border-danger px-4 py-1 text-2xl font-black uppercase tracking-wider text-danger">Neutralisiert</span>
          )}
        </div>
        <div className="glass flex max-w-[92vw] flex-col items-center gap-1 rounded-2xl border border-white/10 px-4 py-2.5 text-center shadow-2xl">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {s.color && <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />}
            <span className="text-base font-semibold md:text-lg">{s.title}</span>
            {s.label === 'Kopie' ? <Label s={s} /> : s.badge && <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[11px] font-semibold text-gold-2 ring-1 ring-gold/40">{s.badge}</span>}
          </div>
          {s.targets && <div className="text-sm text-ink-2">→ {s.targets.join(', ')}</div>}
        </div>
      </motion.div>
    )
  }

  if (s.kind === 'resolve' || s.kind === 'ability' || s.kind === 'trigger') {
    const c = s.cards[0]
    return (
      <motion.div
        {...(reduce ? fade : { initial: { opacity: 0, scale: 0.9, y: 16 }, animate: { opacity: 1, scale: 1, y: 0 }, exit: { opacity: 0, scale: 0.94, y: -10 } })}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        className="relative flex max-w-[min(94vw,780px)] flex-col items-center gap-3 md:flex-row md:items-center md:gap-5"
      >
        {c?.image && (
          <img
            src={c.image}
            alt={c.name}
            draggable={false}
            className={clsx('w-auto shrink-0 rounded-[4.75%/3.5%] shadow-[0_30px_70px_-20px_rgba(0,0,0,.95)] ring-1 ring-white/15', s.kind === 'resolve' ? 'h-[min(30vh,300px)] md:h-[min(42vh,380px)]' : 'h-[min(20vh,200px)] md:h-[min(30vh,280px)]')}
          />
        )}
        <div className="glass w-full max-w-md rounded-2xl border border-white/10 p-4 shadow-2xl" style={{ boxShadow: s.color ? `inset 0 2px 0 ${s.color}aa` : undefined }}>
          <Label s={s} />
          <div className="mt-1.5 text-lg font-semibold leading-tight">{s.title}</div>
          {s.text && <OracleText text={s.text} size={13} className="mt-1.5 line-clamp-6 text-sm text-ink-2" />}
          {s.targets && <div className="mt-2 text-sm text-ink-2">Ziel: {s.targets.join(', ')}</div>}
          <Lines lines={s.lines} className="mt-2.5 border-t border-white/10 pt-2.5" />
        </div>
      </motion.div>
    )
  }

  if (s.kind === 'attack' || s.kind === 'block') {
    const many = s.cards.length > 4
    return (
      <motion.div
        {...(reduce ? fade : { initial: { opacity: 0, y: 24 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -14 } })}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
        className="relative flex max-w-[94vw] flex-col items-center gap-3"
      >
        <div className="flex items-center gap-2">
          <Label s={s} />
          <span className="text-xl font-semibold md:text-2xl" style={{ color: s.color }}>
            {s.title}
          </span>
        </div>
        <div className="flex max-w-[94vw] flex-wrap items-end justify-center gap-2">
          {s.cards.slice(0, 10).map((c, i) => (
            <motion.div
              key={c.id}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 30, rotate: -6 }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, rotate: 0 }}
              transition={{ delay: i * 0.05, type: 'spring', stiffness: 380, damping: 26 }}
              className="relative"
            >
              {c.image ? (
                <img src={c.image} alt={c.name} draggable={false} className={clsx('w-auto rounded-[4.75%/3.5%] shadow-xl ring-1 ring-white/15', many ? 'h-[min(13vh,120px)] md:h-[min(22vh,200px)]' : 'h-[min(20vh,190px)] md:h-[min(32vh,300px)]')} />
              ) : (
                <div className="grid h-[16vh] w-[11vh] place-items-center rounded-xl bg-surface-2 p-1 text-center text-xs">{c.name}</div>
              )}
              {c.power != null && s.kind === 'attack' && (
                <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[#ef5a3c] px-2 text-xs font-bold leading-5 text-white shadow">{c.power}</span>
              )}
            </motion.div>
          ))}
        </div>
        <div className="glass mt-1 flex max-w-md flex-col items-center gap-1.5 rounded-2xl border border-white/10 px-4 py-2.5 text-center">
          <Lines lines={s.lines} className="text-left" />
          {s.badge && <span className="rounded-full bg-[#ef5a3c]/20 px-2.5 py-0.5 text-xs font-semibold text-[#ffb3a0] ring-1 ring-[#ef5a3c]/40">{s.badge}</span>}
        </div>
      </motion.div>
    )
  }

  // combat damage, eliminated
  return (
    <motion.div
      {...(reduce ? fade : { initial: { opacity: 0, scale: 0.9 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.95 } })}
      transition={{ type: 'spring', stiffness: 320, damping: 26 }}
      className="glass relative flex w-full max-w-sm flex-col items-center gap-2 rounded-3xl border border-white/10 p-5 text-center shadow-2xl"
    >
      <span className={clsx('grid h-12 w-12 place-items-center rounded-2xl', s.kind === 'eliminated' ? 'bg-danger/20 text-[#ffb4b1]' : 'bg-[#ef5a3c]/20 text-[#ffb3a0]')}>
        {s.kind === 'eliminated' ? <Skull size={24} /> : <Swords size={24} />}
      </span>
      <div className="text-xl font-semibold" style={{ color: s.kind === 'eliminated' ? s.color : undefined }}>
        {s.title}
      </div>
      {s.text && <p className="text-sm text-ink-2">{s.text}</p>}
      <Lines lines={s.lines} className="text-left" />
    </motion.div>
  )
}

/** Small, non-blocking variant (compact mode, lands, while a decision is open). */
function BannerSpot({ s }: { s: Spotlight }) {
  const c = s.cards[0]
  const sub = s.targets?.length ? `→ ${s.targets.join(', ')}` : s.lines?.[0] ?? (s.kind !== 'cast' ? s.text : undefined)
  return (
    <div className="glass flex max-w-[min(94vw,560px)] items-center gap-3 rounded-2xl border border-white/10 py-1.5 pl-1.5 pr-4 shadow-2xl" style={{ boxShadow: s.color ? `inset 3px 0 0 ${s.color}` : undefined }}>
      {c?.image ? (
        <img src={c.image} alt="" draggable={false} className={clsx('w-auto shrink-0 rounded-[4.75%/3.5%] ring-1 ring-white/15', s.subtle ? 'h-10' : 'h-14')} />
      ) : (
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/5">{(() => { const I = KIND_ICON[s.kind]; return <I size={18} /> })()}</span>
      )}
      <div className="min-w-0">
        {!s.subtle && <Label s={s} />}
        <div className={clsx('truncate font-semibold', s.subtle ? 'text-sm' : 'text-[15px]')}>
          {s.kind === 'resolve' || s.kind === 'ability' || s.kind === 'trigger' ? s.title : s.title}
          {s.badge && <span className="ml-2 text-xs font-medium text-gold-2">{s.badge}</span>}
        </div>
        {sub && !s.subtle && <div className={clsx('text-xs', s.kind === 'manual' ? 'line-clamp-3 text-[#ffdf9e]' : 'line-clamp-2 text-ink-2')}>{sub}</div>}
      </div>
    </div>
  )
}
