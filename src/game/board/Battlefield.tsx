/**
 * A player's battlefield in three centred rows: creatures (+ planeswalkers, battles), other permanents
 * (artifacts, enchantments …), lands – lands on the player's own edge of the table, creatures towards the
 * middle. New cards join a row beside the others, the row stays centred.
 * Attached auras/equipment peek out behind their host. Same-name lands overlap in stacks.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { CardId, GameState, PlayerId } from '@/engine/types'
import { viewOf } from '../engineSafe'
import { dropClass, useDropState } from '../dnd'
import { useBoard } from './context'
import { GameCard, type CardSize } from './GameCard'

interface Groups {
  creatures: CardId[]
  others: CardId[]
  lands: CardId[][]
  attachments: Record<CardId, CardId[]>
}

export function groupBattlefield(state: GameState, playerId: PlayerId): Groups {
  const mine = state.battlefield.filter((id) => state.cards[id]?.controller === playerId)
  const attachments: Record<CardId, CardId[]> = {}
  const free: CardId[] = []
  for (const id of mine) {
    const host = state.cards[id].attachedTo
    if (host && state.cards[host]?.zone === 'battlefield') (attachments[host] ??= []).push(id)
    else free.push(id)
  }
  const creatures: CardId[] = []
  const others: CardId[] = []
  const landMap = new Map<string, CardId[]>()
  for (const id of free) {
    const v = viewOf(state, id)
    if (!v) continue
    if (v.isCreature || v.isPlaneswalker || v.types.includes('Battle')) creatures.push(id)
    else if (v.isLand) {
      const key = state.cards[id].defKey
      landMap.set(key, [...(landMap.get(key) ?? []), id])
    } else others.push(id)
  }
  const lands = [...landMap.values()].map((g) => [...g].sort((a, b) => Number(state.cards[a].tapped) - Number(state.cards[b].tapped)))
  lands.sort((a, b) => b.length - a.length)
  return { creatures, others, lands, attachments }
}

function WithAttachments({ id, size, attachments }: { id: CardId; size: CardSize; attachments: Record<CardId, CardId[]> }) {
  const att = attachments[id] ?? []
  if (!att.length) return <GameCard id={id} size={size} />
  return (
    <div className="relative" style={{ paddingTop: `${att.length * 16}px` }}>
      {att.map((a, i) => (
        <div key={a} className="absolute left-2 z-0" style={{ top: `${i * 16}px` }}>
          <GameCard id={a} size={size} showTapped={false} />
        </div>
      ))}
      <div className="relative z-10">
        <GameCard id={id} size={size} />
      </div>
    </div>
  )
}

export function Battlefield({ playerId, side, className }: { playerId: PlayerId; side: 'me' | 'opp'; className?: string }) {
  const { state, meId, metrics } = useBoard()
  const g = useMemo(() => groupBattlefield(state, playerId), [state, playerId])
  const dropId = `zone:battlefield:${playerId}`
  const dropState = useDropState(dropId)
  const big: CardSize = side === 'me' ? 'myCreature' : 'oppCreature'
  const small: CardSize = side === 'me' ? 'myOther' : 'oppOther'
  const empty = !g.creatures.length && !g.others.length && !g.lands.length

  // three rows may not fit: shrink this battlefield's cards until they do (never above the board's size)
  const rootRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const vars = side === 'me' ? (['--cw-my-c', '--cw-my-l'] as const) : (['--cw-opp-c', '--cw-opp-l'] as const)
  const [base, setBase] = useState<{ c: number; l: number } | null>(null)
  const [shared, setShared] = useState(false)
  // a phone held sideways never has the height for three rows
  const sideways = metrics.isMobile && metrics.width > metrics.height
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const fit = () => {
      const parent = el.parentElement
      if (!parent) return
      const cs = getComputedStyle(parent)
      const c = parseFloat(cs.getPropertyValue(vars[0]))
      const l = parseFloat(cs.getPropertyValue(vars[1]))
      if (!c || !l) return
      setBase((b) => (b && b.c === c && b.l === l ? b : { c, l }))
      // decided from the full card sizes, not the current layout, so it does not flip back and forth
      const style0 = getComputedStyle(el)
      const inner = el.clientHeight - parseFloat(style0.paddingTop) - parseFloat(style0.paddingBottom)
      const needThree = (c + 2 * l) * 1.3934 + 2 * parseFloat(style0.rowGap || '0')
      setShared(g.others.length > 0 && g.lands.length > 0 && (sideways || inner < needThree * 0.7))
      const rows = [...el.querySelectorAll<HTMLElement>(':scope > [data-bf-row]')]
      if (!rows.length) return
      const style = getComputedStyle(el)
      const avail = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - parseFloat(style.rowGap || '0') * (rows.length - 1 + 1)
      const used = rows.reduce((sum, r) => sum + r.offsetHeight, 0)
      setScale((cur) => {
        if (!used) return cur
        // card heights scale with the factor: what would fit at full size
        const next = Math.min(1, Math.max(0.45, (cur * avail) / used))
        return Math.abs(next - cur) < 0.02 ? cur : next
      })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    el.querySelectorAll<HTMLElement>(':scope > [data-bf-row]').forEach((r) => ro.observe(r))
    return () => ro.disconnect()
  }, [g, vars, scale, sideways])
  const scaled = base && scale < 1 ? ({ [vars[0]]: `${base.c * scale}px`, [vars[1]]: `${base.l * scale}px` } as React.CSSProperties) : undefined

  const creatureRow = (
    <div data-bf-row className="flex flex-wrap items-end justify-center gap-1.5 md:gap-2" style={{ minHeight: `calc(var(${side === 'me' ? '--cw-my-c' : '--cw-opp-c'}) * 1.3934)` }}>
      {g.creatures.map((id) => (
        <WithAttachments key={id} id={id} size={big} attachments={g.attachments} />
      ))}
    </div>
  )
  const otherCards = g.others.map((id) => <WithAttachments key={id} id={id} size={small} attachments={g.attachments} />)
  const landCards = g.lands.map((group) => (
        <div key={group[0]} className="flex items-end">
          {group.map((id, i) => (
            <div key={id} style={{ marginLeft: i === 0 ? 0 : `calc(var(${side === 'me' ? '--cw-my-l' : '--cw-opp-l'}) * -0.72)` }} className="relative" title={group.length > 1 ? `${group.length}×` : undefined}>
              <GameCard id={id} size={small} />
              {i === group.length - 1 && group.length > 1 && (
                <span className="pointer-events-none absolute -right-1 -top-1 z-10 grid h-5 min-w-5 place-items-center rounded-full bg-black/85 px-1 text-[10px] font-bold text-ink ring-1 ring-white/20">
                  {group.length}
                </span>
              )}
            </div>
          ))}
        </div>
      ))
  const otherRow = g.others.length > 0 && (
    <div data-bf-row className="flex flex-wrap items-end justify-center gap-x-2 gap-y-1.5">
      {otherCards}
    </div>
  )
  const landRow = g.lands.length > 0 && (
    <div data-bf-row className="flex flex-wrap items-end justify-center gap-x-2 gap-y-1.5">
      {landCards}
    </div>
  )
  // too little height for three rows (phone held sideways): artifacts & co. and lands share the line, as two groups
  const sharedRow = (
    <div data-bf-row className="flex flex-wrap items-end justify-center gap-x-5 gap-y-1.5">
      <div className="flex flex-wrap items-end justify-center gap-x-2 gap-y-1.5">{otherCards}</div>
      <div className="flex flex-wrap items-end justify-center gap-x-2 gap-y-1.5 border-l border-white/10 pl-5">{landCards}</div>
    </div>
  )
  const lower = shared ? (side === 'me' ? [null, sharedRow] : [sharedRow, null]) : [otherRow, landRow]

  return (
    <div
      ref={rootRef}
      data-drop-id={dropId}
      style={scaled}
      className={clsx(
        'relative flex min-h-0 flex-col gap-2 overflow-y-auto overflow-x-hidden rounded-2xl p-1.5 transition md:p-2 no-scrollbar',
        dropClass(dropState),
        className,
      )}
    >
      {empty && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-muted/70">
          {side === 'me' ? (metrics.isMobile ? 'Karten hierher ziehen' : 'Ziehe Karten aus deiner Hand hierher') : 'Noch keine bleibenden Karten'}
        </div>
      )}
      {side === 'opp' ? (
        <>
          {/* spacer instead of justify-end, so overflowing content stays scrollable */}
          <div className="min-h-0 flex-1" />
          {shared ? lower[0] : landRow}
          {shared ? null : otherRow}
          {creatureRow}
        </>
      ) : (
        <>
          {creatureRow}
          {shared ? null : otherRow}
          {/* lands on the bottom edge */}
          <div className="min-h-0 flex-1" />
          {shared ? lower[1] : landRow}
        </>
      )}
    </div>
  )
}
