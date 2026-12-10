/**
 * Library / graveyard / exile / command zone piles. Drop targets for manual moves,
 * click to browse (zone viewer) or for library actions.
 */
import { clsx } from 'clsx'
import { Library, Skull, Ban, Crown } from 'lucide-react'
import type { PlayerState, ZoneName } from '@/engine/types'
import { cardImageOf, commanderTaxOf } from '../engineSafe'
import { dropClass, useDropState } from '../dnd'
import { useBoard } from './context'
import { CardBack, GameCard } from './GameCard'

const LABEL: Record<string, string> = { library: 'Bibliothek', graveyard: 'Friedhof', exile: 'Exil', command: 'Kommandozone', hand: 'Hand' }
const ICON = { library: Library, graveyard: Skull, exile: Ban, command: Crown }

export function Pile({ player, zone, size = 'md' }: { player: PlayerState; zone: 'library' | 'graveyard' | 'exile'; size?: 'sm' | 'md' }) {
  const b = useBoard()
  const ids = player[zone]
  const dropId = `zone:${zone}:${player.id}`
  const dropState = useDropState(dropId)
  const top = ids[ids.length - 1]
  const img = top && zone !== 'library' ? cardImageOf(b.state, top, 'small') : undefined
  const Icon = ICON[zone]
  const w = size === 'sm' ? 'var(--cw-mini)' : 'var(--cw-pile)'
  return (
    <button
      type="button"
      data-drop-id={player.id === b.meId ? dropId : undefined}
      onClick={(e) => {
        if (zone === 'library' && player.id === b.meId) b.openMenu({ zone: { zone, playerId: player.id }, x: e.clientX, y: e.clientY })
        else b.setZoneView({ zone, playerId: player.id })
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        b.openMenu({ zone: { zone, playerId: player.id }, x: e.clientX, y: e.clientY })
      }}
      title={`${LABEL[zone]}: ${ids.length}`}
      className={clsx('group relative shrink-0 rounded-[4.75%/3.5%] transition hover:-translate-y-0.5', dropClass(dropState))}
      style={{ width: w, height: `calc(${w} * 1.3934)` }}
    >
      {zone === 'library' ? (
        ids.length ? (
          <>
            {ids.length > 1 && <CardBack className="absolute inset-0 translate-x-[3px] translate-y-[3px] opacity-60" />}
            <CardBack className="absolute inset-0" />
          </>
        ) : (
          <span className="absolute inset-0 rounded-[4.75%/3.5%] border border-dashed border-line-strong" />
        )
      ) : img ? (
        <img src={img} alt="" draggable={false} className="absolute inset-0 h-full w-full rounded-[4.75%/3.5%] object-cover opacity-90 ring-1 ring-black/40 group-hover:opacity-100" />
      ) : (
        <span className="absolute inset-0 grid place-items-center rounded-[4.75%/3.5%] border border-dashed border-line-strong text-muted">
          <Icon size={14} />
        </span>
      )}
      <span className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-black/85 px-1.5 text-[10px] font-semibold leading-4 text-ink ring-1 ring-white/15">
        <Icon size={9} /> {ids.length}
      </span>
    </button>
  )
}

/** Command zone: commanders (castable by drag) + tax badge. */
export function CommandZone({ player, size = 'md' }: { player: PlayerState; size?: 'sm' | 'md' }) {
  const b = useBoard()
  const dropId = `zone:command:${player.id}`
  const dropState = useDropState(dropId)
  const w = size === 'sm' ? 'var(--cw-mini)' : 'var(--cw-pile)'
  return (
    <div
      data-drop-id={player.id === b.meId ? dropId : undefined}
      className={clsx('flex shrink-0 items-end gap-1 rounded-lg', dropClass(dropState))}
      title={LABEL.command}
    >
      {player.command.length === 0 ? (
        <span className="grid place-items-center rounded-[4.75%/3.5%] border border-dashed border-gold/30 text-gold/60" style={{ width: w, height: `calc(${w} * 1.3934)` }}>
          <Crown size={13} />
        </span>
      ) : (
        player.command.map((id) => {
          const tax = commanderTaxOf(b.state, id)
          return (
            <div key={id} className="relative">
              <GameCard id={id} size={size === 'sm' ? 'mini' : 'pile'} />
              {tax > 0 && (
                <span className="pointer-events-none absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full bg-gold px-1.5 text-[10px] font-bold leading-4 text-[#1b1206]" title="Commandersteuer">
                  +{tax}
                </span>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}

export function zoneLabel(z: ZoneName) {
  return LABEL[z] ?? z
}
