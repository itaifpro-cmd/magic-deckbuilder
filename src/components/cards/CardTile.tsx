import { memo, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { CardImage, cardLikeFromScryfall } from './CardImage'
import { SetIcon } from './SetIcon'
import { ColorPips } from './ColorPips'
import { useUi } from '@/store/ui'
import { useFavArt } from '@/store/prints'
import { itemVariants } from '@/components/ui/motion'
import type { ScryfallCard } from '@/lib/scryfall'

/**
 * Scryfall card as image + name line with set symbol (and optional colour pips).
 * Click opens the global card detail modal unless `onClick` is given.
 */
export const CardTile = memo(function CardTile({
  card,
  onClick,
  pips = false,
  sub,
  badge,
  action,
  index = 0,
  className,
  dim,
  status = true,
  favArt = true,
}: {
  card: ScryfallCard
  onClick?: () => void
  pips?: boolean
  sub?: ReactNode
  badge?: ReactNode
  action?: ReactNode
  index?: number
  className?: string
  dim?: boolean
  status?: boolean
  /** Show the favourite print instead (follows the setting) – off where the exact print matters */
  favArt?: boolean
}) {
  const openCard = useUi((s) => s.openCard)
  const fav = useFavArt(card.name, card.id, favArt, card.oracle_id)
  return (
    <motion.div variants={itemVariants} initial={index < 30 ? 'hidden' : false} animate="show" className={clsx('group/tile relative flex flex-col gap-1.5', className)}>
      <CardImage card={cardLikeFromScryfall(card)} favArt={favArt} onClick={onClick ?? (() => openCard(card))} badge={badge} dim={dim} status={status} />
      <div className="flex items-center gap-1.5 px-0.5">
        <SetIcon code={fav?.set ?? card.set} rarity={fav?.rarity ?? card.rarity} size={14} title={fav ? `Lieblingsdruck: ${fav.setName ?? fav.set.toUpperCase()}` : `${card.set_name} · ${card.rarity}`} />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-2" title={card.name}>
          {card.name}
        </span>
        {pips && <ColorPips colors={card.color_identity} size={12} />}
      </div>
      {sub && <div className="-mt-1 px-0.5 text-[11px] text-muted">{sub}</div>}
      {action && <div className="absolute right-1.5 top-1.5 opacity-100 transition md:opacity-0 md:group-hover/tile:opacity-100">{action}</div>}
    </motion.div>
  )
})

export function CardGrid({ children, className, dense = false }: { children: ReactNode; className?: string; dense?: boolean }) {
  return (
    <div
      className={clsx(
        'grid gap-3 md:gap-4',
        dense ? 'grid-cols-[repeat(auto-fill,minmax(112px,1fr))] md:grid-cols-[repeat(auto-fill,minmax(140px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(140px,1fr))] md:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]',
        className,
      )}
    >
      {children}
    </div>
  )
}
