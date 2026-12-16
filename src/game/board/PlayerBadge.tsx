/**
 * Player avatar with life total. Acts as drop target (attacks, spells targeting players)
 * and as click target in targeting mode.
 */
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Skull, Droplet } from 'lucide-react'
import type { PlayerState } from '@/engine/types'
import { dropClass, useDropState } from '../dnd'
import { useBoard } from './context'
import { hoverHandlers } from '../hotkeys'

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function Avatar({ src, name, color, size = 40, className, dim }: { src?: string; name: string; color: string; size?: number; className?: string; dim?: boolean }) {
  return (
    <span
      className={clsx('relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-[#120d05]', dim && 'grayscale', className)}
      style={{ width: size, height: size, background: color, boxShadow: `0 0 0 2px ${color}`, fontSize: size * 0.38 }}
    >
      {src ? <img src={src} alt="" className="h-full w-full object-cover" draggable={false} /> : initials(name)}
    </span>
  )
}

export function PlayerBadge({
  player,
  size = 'md',
  onClick,
  showName = true,
  className,
}: {
  player: PlayerState
  size?: 'sm' | 'md' | 'lg'
  onClick?: () => void
  showName?: boolean
  className?: string
}) {
  const b = useBoard()
  const dropId = `player:${player.id}`
  const dropState = useDropState(dropId)
  const isTarget = b.legalTargetIds.has(dropId)
  const isChosen = b.chosenTargetIds.has(dropId)
  const active = b.state.activePlayerId === player.id
  const thinking = !player.isHuman && (b.state.priorityPlayerId === player.id || b.state.pending?.playerId === player.id) && !b.state.finished
  const attackedBy = b.attackDraft.filter((a) => a.target.kind === 'player' && a.target.id === player.id).length
  const px = size === 'lg' ? 56 : size === 'md' ? 44 : 34
  const preview = b.combatPreview?.players[player.id]

  return (
    <button
      type="button"
      data-drop-id={dropId}
      {...hoverHandlers('player', player.id)}
      onClick={(e) => {
        if (isTarget) {
          e.stopPropagation()
          b.chooseTarget({ kind: 'player', id: player.id })
          return
        }
        if (b.myDecision?.kind === 'declareAttackers' && player.id !== b.meId) {
          b.setFocusOpponent(player.id)
          return
        }
        onClick?.()
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        b.openMenu({ playerId: player.id, x: e.clientX, y: e.clientY })
      }}
      className={clsx(
        'relative flex items-center gap-2 rounded-2xl py-1 pl-1 pr-2.5 text-left transition',
        active ? 'bg-white/[.07] ring-1 ring-white/15' : 'hover:bg-white/5',
        isTarget && !isChosen && 'animate-pulse-ring ring-2 ring-gold-2',
        isChosen && 'ring-[3px] ring-gold-2 bg-gold/15',
        player.eliminated && 'opacity-50',
        dropClass(dropState),
        className,
      )}
      title={`${player.name} – ${player.life} Leben`}
    >
      <span className="relative">
        <Avatar src={player.avatar} name={player.name} color={player.color} size={px} dim={player.eliminated} />
        {active && !player.eliminated && <span className="absolute -inset-1 rounded-full ring-2 ring-gold/70 [animation:pulse-ring_2.2s_ease-out_infinite]" />}
        {player.eliminated && (
          <span className="absolute inset-0 grid place-items-center rounded-full bg-black/60">
            <Skull size={px * 0.45} className="text-ink-2" />
          </span>
        )}
        {thinking && (
          <span className="absolute -bottom-1 -right-1 flex h-4 items-center gap-[2px] rounded-full bg-surface-3 px-1 ring-1 ring-line">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-1 w-1 animate-bounce rounded-full bg-gold" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
          </span>
        )}
        {attackedBy > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ef5a3c] px-1 text-[10px] font-bold text-white">{attackedBy}</span>
        )}
      </span>
      <span className="min-w-0">
        {showName && <span className="block max-w-[9rem] truncate text-xs font-medium text-ink-2">{player.name}</span>}
        <span className="flex items-baseline gap-2">
          <motion.span
            key={player.life}
            initial={{ scale: 1.35, color: 'var(--color-gold-2)' }}
            animate={{ scale: 1, color: player.life <= 10 ? '#ff8a87' : '#eef0f5' }}
            transition={{ duration: 0.35 }}
            className={clsx('font-semibold tabular-nums leading-none', size === 'lg' ? 'text-3xl' : size === 'md' ? 'text-2xl' : 'text-lg')}
          >
            {player.life}
          </motion.span>
          {preview && (
            <span
              className={clsx(
                'flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[11px] font-bold leading-[18px] ring-1',
                preview.dies
                  ? 'bg-[#2a0b09] text-[#ff8a87] ring-[#ff5449]/70'
                  : preview.lifeAfter > preview.lifeBefore
                    ? 'bg-success/15 text-success ring-success/40'
                    : 'bg-black/60 text-[#ffb27a] ring-[#ff9a57]/50',
              )}
              title={preview.dies ? `Scheidet aus: ${preview.why}` : `Nach dem Kampf: ${preview.lifeAfter} Leben${preview.poison ? `, ${preview.poison} Gift` : ''}`}
            >
              {preview.dies && <Skull size={11} />}→ {preview.lifeAfter}
            </span>
          )}
          {player.poison > 0 && (
            <span className="flex items-center gap-0.5 text-xs font-semibold text-success" title="Giftmarken">
              <Droplet size={11} />
              {player.poison}
            </span>
          )}
        </span>
      </span>
    </button>
  )
}
