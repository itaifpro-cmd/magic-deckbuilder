/**
 * A player's battlefield, grouped into creatures (+ planeswalkers) / other permanents / lands.
 * Attached auras/equipment peek out behind their host. Same-name lands overlap in stacks.
 */
import { useMemo } from 'react'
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

  const creatureRow = (
    <div className="flex flex-wrap items-end gap-1.5 md:gap-2" style={{ minHeight: `calc(var(${side === 'me' ? '--cw-my-c' : '--cw-opp-c'}) * 1.3934)` }}>
      {g.creatures.map((id) => (
        <WithAttachments key={id} id={id} size={big} attachments={g.attachments} />
      ))}
    </div>
  )
  const landRow = (
    <div className="flex flex-wrap items-end gap-x-2 gap-y-1.5">
      {g.lands.map((group) => (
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
      ))}
      {g.others.map((id) => (
        <WithAttachments key={id} id={id} size={small} attachments={g.attachments} />
      ))}
    </div>
  )

  return (
    <div
      data-drop-id={playerId === meId ? dropId : undefined}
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
          {landRow}
          {creatureRow}
        </>
      ) : (
        <>
          {creatureRow}
          {landRow}
        </>
      )}
    </div>
  )
}
