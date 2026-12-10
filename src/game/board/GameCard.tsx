/**
 * One card on the board (hand, battlefield, command zone, stack, viewers).
 * Handles drag source, drop target, hover zoom, targeting / combat highlights,
 * tapped rotation, P/T + counter badges.
 */
import { memo, useMemo } from 'react'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { Crown, Hourglass, Shield, StickyNote, Swords } from 'lucide-react'
import type { CardId } from '@/engine/types'
import { useCardHover } from '@/components/cards/CardPreview'
import { cardImageOf, cardName, defOf, viewOf } from '../engineSafe'
import { dropClass, mergeHandlers, useDraggable, useDropState, useIsDragging } from '../dnd'
import { useBoard } from './context'

export const CARD_RATIO = 680 / 488

export type CardSize = 'hand' | 'myCreature' | 'myOther' | 'oppCreature' | 'oppOther' | 'mini' | 'pile' | 'viewer'

const SIZE_VAR: Record<CardSize, string> = {
  hand: 'var(--cw-hand)',
  myCreature: 'var(--cw-my-c)',
  myOther: 'var(--cw-my-l)',
  oppCreature: 'var(--cw-opp-c)',
  oppOther: 'var(--cw-opp-l)',
  mini: 'var(--cw-mini)',
  pile: 'var(--cw-pile)',
  viewer: '100%',
}

export const GameCard = memo(function GameCard({
  id,
  size,
  className,
  draggable = true,
  showTapped = true,
  interactive = true,
  layout = true,
}: {
  id: CardId
  size: CardSize
  className?: string
  draggable?: boolean
  showTapped?: boolean
  interactive?: boolean
  layout?: boolean
}) {
  const b = useBoard()
  const { state, meId } = b
  const card = state.cards[id]
  const def = defOf(state, id)
  const view = useMemo(() => (card?.zone === 'battlefield' ? viewOf(state, id) : null), [state, id, card?.zone])
  const image = cardImageOf(state, id, 'normal')
  const large = cardImageOf(state, id, 'large')
  const name = cardName(state, id)
  const dropId = `card:${id}`
  const dropState = useDropState(dropId)
  const dragging = useIsDragging(id)

  const mine = card && (card.controller === meId || card.owner === meId)
  const canDrag = interactive && draggable && !!mine && !!card && card.zone !== 'library'
  const drag = useDraggable(canDrag ? { cardId: id, image, name } : null)

  const extra = useMemo(() => {
    if (!card || !def) return undefined
    const bits: string[] = []
    if (view?.isCreature && view.power != null) {
      const base = `${view.basePower ?? '?'}/${view.baseToughness ?? '?'}`
      const now = `${view.power}/${view.toughness}`
      if (base !== now) bits.push(`Aktuell ${now} (Basis ${base})`)
    }
    if (card.damage > 0) bits.push(`${card.damage} Schaden`)
    for (const [k, v] of Object.entries(card.counters)) if (v) bits.push(`${v}× ${k}-Marke`)
    if (view && view.keywords.length) bits.push(view.keywords.join(', '))
    if (card.note) bits.push(`Notiz: ${card.note}`)
    if (card.isCommander) bits.push('Commander')
    return bits.length ? <div className="space-y-0.5 text-ink-2">{bits.map((t, i) => <div key={i}>{t}</div>)}</div> : undefined
  }, [card, def, view])

  const hover = useCardHover(
    def
      ? {
          name,
          image: large ?? image,
          backImage: def.back?.image ? (card?.transformed ? def.image.normal : def.back.image.normal) : undefined,
          extra,
        }
      : null,
  )

  if (!card || !def) return null

  const isTarget = b.legalTargetIds.has(dropId)
  const isChosen = b.chosenTargetIds.has(dropId)
  const attacking = b.attackDraft.some((a) => a.cardId === id) || (!b.attackDraft.length && state.combat?.attackers.some((a) => a.cardId === id))
  const blocking = b.blockDraft.some((x) => x.blockerId === id) || (!b.blockDraft.length && state.combat?.blockers.some((x) => x.blockerId === id))
  const isAttackCandidate = b.myDecision?.kind === 'declareAttackers' && b.myDecision.candidates.includes(id)
  const isBlockCandidate = b.myDecision?.kind === 'declareBlockers' && b.myDecision.candidates.includes(id)
  const isAttackerForBlock = b.myDecision?.kind === 'declareBlockers' && !!b.blockSelect && b.myDecision.attackers.includes(id)
  const opts = b.playable[id] ?? []
  const playableGlow =
    b.hasPriority && !b.targeting && mine && opts.some((o) => (card.zone === 'battlefield' ? o.kind === 'activate' : o.kind !== 'mana'))
  const dimInHand = card.zone === 'hand' && b.hasPriority && !playableGlow && !b.targeting
  const tapped = showTapped && card.tapped && card.zone === 'battlefield'
  const w = SIZE_VAR[size]
  const fluid = size === 'viewer'

  const counters = Object.entries(card.counters).filter(([k, v]) => v && k !== 'loyalty')
  const pt =
    view?.isCreature && view.power != null && view.toughness != null
      ? {
          p: view.power,
          t: view.toughness - card.damage,
          buffed: view.power > (view.basePower ?? view.power) || view.toughness > (view.baseToughness ?? view.toughness),
          hurt: card.damage > 0 || view.toughness < (view.baseToughness ?? view.toughness),
        }
      : null
  const loyalty = view?.isPlaneswalker ? card.counters.loyalty ?? view.loyalty : null
  const sick = view?.hasSummoningSickness && card.zone === 'battlefield'

  const handlers = interactive
    ? mergeHandlers(hover as Record<string, unknown>, drag as Record<string, unknown>, {
        onClick: (e: React.MouseEvent) => {
          const pe = e.nativeEvent as PointerEvent
          const did = b.clickCard(id, { clientX: e.clientX, clientY: e.clientY, pointerType: pe.pointerType || 'mouse' })
          if (did) e.stopPropagation()
        },
        onDoubleClick: (e: React.MouseEvent) => {
          if (!mine || card.zone !== 'battlefield' || b.targeting || b.myDecision) return
          e.stopPropagation()
          const mana = opts.find((o) => o.kind === 'mana')
          if (mana && !card.tapped) b.startPlay(id, mana)
          else b.dispatch({ type: 'setTapped', playerId: meId, cardId: id, tapped: !card.tapped })
        },
        onContextMenu: (e: React.MouseEvent) => {
          e.preventDefault()
          b.openMenu({ cardId: id, x: e.clientX, y: e.clientY })
        },
      })
    : (hover as Record<string, unknown>)

  const upright: React.CSSProperties | undefined = tapped ? { rotate: '-90deg' } : undefined
  return (
    <motion.div
      layoutId={layout ? `gc-${id}` : undefined}
      layout={layout ? 'position' : undefined}
      initial={layout ? { opacity: 0, scale: 0.85 } : false}
      animate={{ opacity: dragging ? 0.35 : 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.7 }}
      data-drop-id={card.zone === 'battlefield' ? dropId : undefined}
      data-card-id={id}
      data-playable={playableGlow ? opts.map((o) => o.kind).join(' ') : undefined}
      className={clsx('relative shrink-0 select-none', className)}
      style={{
        width: fluid ? '100%' : tapped ? `calc(${w} * ${CARD_RATIO})` : w,
        height: fluid ? undefined : `calc(${w} * ${CARD_RATIO})`,
        aspectRatio: fluid ? '488 / 680' : undefined,
        transition: 'width 180ms ease',
        touchAction: card.zone === 'hand' ? 'pan-x' : canDrag ? 'none' : undefined,
      }}
      {...(handlers as object)}
    >
      <div
        className={clsx(
          'absolute left-1/2 top-1/2 rounded-[4.75%/3.5%] transition-[transform,box-shadow,filter] duration-200',
          interactive && 'cursor-pointer',
          attacking && 'shadow-[0_0_0_2px_#ef5a3c,0_0_24px_2px_rgba(239,90,60,.6)]',
          blocking && 'shadow-[0_0_0_2px_#5aa7ff,0_0_22px_2px_rgba(90,167,255,.55)]',
          playableGlow && !attacking && 'shadow-[0_0_0_2px_rgba(240,181,74,.9),0_0_20px_-2px_rgba(240,181,74,.7)]',
          (isAttackCandidate || isBlockCandidate) && !attacking && !blocking && 'shadow-[0_0_0_1.5px_rgba(255,255,255,.55)]',
          (isTarget || isAttackerForBlock) && !isChosen && 'animate-pulse-ring shadow-[0_0_0_2px_#ffd58a]',
          isChosen && 'shadow-[0_0_0_3px_#ffd58a,0_0_30px_2px_rgba(240,181,74,.8)]',
          dropClass(dropState),
          dimInHand && 'brightness-[.8] saturate-[.85]',
        )}
        style={{
          width: fluid ? '100%' : w,
          height: fluid ? '100%' : `calc(${w} * ${CARD_RATIO})`,
          transform: `translate(-50%, -50%) rotate(${tapped ? 90 : 0}deg) translateY(${attacking && !tapped ? '-6%' : '0'})`,
        }}
      >
        {image ? (
          <img
            src={image}
            alt={name}
            draggable={false}
            loading="lazy"
            className={clsx('h-full w-full rounded-[4.75%/3.5%] object-cover shadow-[0_6px_16px_-6px_rgba(0,0,0,.8)] ring-1 ring-black/40', tapped && 'brightness-[.82]')}
          />
        ) : (
          <TokenFace name={name} typeLine={def.typeLine} pt={def.power != null ? `${def.power}/${def.toughness}` : undefined} />
        )}
        {sick && (
          <span className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-ink-2 ring-1 ring-white/20" title="Beschwörungskrank">
            <Hourglass size={11} />
          </span>
        )}
        {card.isCommander && (
          <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-gold-2 ring-1 ring-gold/50" title="Commander">
            <Crown size={11} />
          </span>
        )}
        {card.note && (
          <span className="absolute right-1 top-7 grid h-5 w-5 place-items-center rounded-full bg-gold text-[#1b1206]" title={card.note}>
            <StickyNote size={11} />
          </span>
        )}
        {counters.length > 0 && (
          <div className="absolute left-1 top-[22%] flex flex-col gap-0.5">
            {counters.map(([k, v]) => (
              <span key={k} className="rounded-md bg-black/80 px-1 text-[10px] font-bold leading-4 text-gold-2 ring-1 ring-gold/40" style={upright}>
                {k === '+1/+1' ? `+${v}/+${v}` : k === '-1/-1' ? `-${v}/-${v}` : `${v} ${k}`}
              </span>
            ))}
          </div>
        )}
        {pt && (
          <span
            className={clsx(
              'absolute bottom-[3%] right-[3%] rounded-md px-1.5 text-[11px] font-bold leading-5 ring-1 backdrop-blur',
              pt.hurt ? 'bg-danger/85 text-white ring-danger' : pt.buffed ? 'bg-success/85 text-[#03140b] ring-success' : 'bg-black/80 text-white ring-white/25',
            )}
            style={upright}
          >
            {pt.p}/{pt.t}
          </span>
        )}
        {loyalty != null && (
          <span className="absolute bottom-[3%] left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-md bg-black/85 px-1.5 text-[11px] font-bold leading-5 text-white ring-1 ring-white/30" style={upright}>
            <Shield size={10} /> {loyalty}
          </span>
        )}
        {attacking && (
          <span className="absolute -top-2 left-1/2 grid h-5 w-5 -translate-x-1/2 place-items-center rounded-full bg-[#ef5a3c] text-white shadow">
            <Swords size={11} />
          </span>
        )}
        {isChosen && <span className="absolute inset-0 rounded-[4.75%/3.5%] bg-gold/20" />}
      </div>
    </motion.div>
  )
})

/** Generated face for tokens / cards without an image. */
export function TokenFace({ name, typeLine, pt }: { name: string; typeLine?: string; pt?: string }) {
  return (
    <div className="flex h-full w-full flex-col justify-between overflow-hidden rounded-[4.75%/3.5%] bg-[linear-gradient(160deg,#2a3040,#151922)] p-[7%] ring-1 ring-white/15">
      <div className="text-[clamp(8px,0.9vw,12px)] font-semibold leading-tight text-ink">{name}</div>
      <div className="mx-auto h-[38%] w-[70%] rounded-full bg-[radial-gradient(circle,rgba(240,181,74,.35),transparent_70%)]" />
      <div className="flex items-end justify-between gap-1">
        <span className="line-clamp-2 text-[clamp(6px,0.7vw,9px)] text-muted">{typeLine}</span>
        {pt && <span className="rounded bg-black/60 px-1 text-[10px] font-bold">{pt}</span>}
      </div>
    </div>
  )
}

/** Card back for libraries / hidden hands. */
export function CardBack({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div
      className={clsx(!/\babsolute\b/.test(className ?? '') && 'relative', 'overflow-hidden rounded-[4.75%/3.5%] ring-1 ring-black/50', className)}
      style={{
        background: 'radial-gradient(circle at 50% 45%, #3a2a12 0%, #1a140c 45%, #0d0b08 100%)',
        boxShadow: 'inset 0 0 0 3px #2b2114, inset 0 0 0 4px rgba(240,181,74,.35), 0 6px 16px -6px rgba(0,0,0,.8)',
        ...style,
      }}
    >
      <img src="./icons/logo.svg" alt="" className="absolute left-1/2 top-1/2 w-[46%] -translate-x-1/2 -translate-y-1/2 opacity-80" />
    </div>
  )
}
