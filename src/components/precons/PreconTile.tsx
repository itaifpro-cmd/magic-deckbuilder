/**
 * Precon tiles in three looks: box art, commander cards, compact list row.
 * Box images come from cloudflare.edhrec.com – if they fail we fall back to the commander art.
 */
import { memo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { ColorPips } from '@/components/cards/ColorPips'
import { CardImage } from '@/components/cards/CardImage'
import { SetIcon } from '@/components/cards/SetIcon'
import { commanderArt, commanderImage, type PreconMeta, type PreconSummary } from '@/lib/precons'
import type { PlaystyleSummary } from '@/lib/playstyle'
import { PlaystyleChips } from '@/components/deck/PlaystylePanel'

export type PreconView = 'box' | 'cards' | 'list'

/** Box art with commander-art fallback (and blurred art backdrop for transparent PNGs). */
export function PreconBoxArt({ precon, className, imgClassName }: { precon: Pick<PreconSummary, 'image' | 'commanders' | 'deckName'>; className?: string; imgClassName?: string }) {
  const [failed, setFailed] = useState(!precon.image)
  const art = precon.commanders[0] ? commanderArt(precon.commanders[0]) : undefined
  return (
    <div className={clsx('relative overflow-hidden bg-surface-2', className)}>
      {art && <img src={art} alt="" aria-hidden className={clsx('absolute inset-0 h-full w-full object-cover', failed ? '' : 'scale-110 opacity-40 blur-lg')} loading="lazy" />}
      {precon.commanders[1] && failed && (
        <img src={commanderArt(precon.commanders[1])} alt="" aria-hidden className="absolute inset-y-0 right-0 h-full w-1/2 object-cover [mask-image:linear-gradient(90deg,transparent,#000_35%)]" loading="lazy" />
      )}
      {!failed && precon.image && (
        <img src={precon.image} alt={precon.deckName} onError={() => setFailed(true)} className={clsx('absolute inset-0 h-full w-full object-contain p-2 drop-shadow-[0_10px_20px_rgba(0,0,0,.6)]', imgClassName)} loading="lazy" />
      )}
    </div>
  )
}

interface TileProps {
  precon: PreconSummary
  meta?: PreconMeta
  /** Spielstil (vorberechnet); undefined = noch unbekannt */
  playstyle?: PlaystyleSummary
  /** Spielstil wird gerade ermittelt bzw. geladen */
  playstyleLoading?: boolean
  view: PreconView
  index?: number
}

export const PreconTile = memo(function PreconTile({ precon, meta, playstyle, playstyleLoading, view, index = 0 }: TileProps) {
  const navigate = useNavigate()
  const to = `/precons/${precon.slug}`
  const names = precon.commanders.map((c) => c.name.split(',')[0].split(' // ')[0]).join(' & ')
  const anim = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2, delay: Math.min(index, 14) * 0.02 } }

  if (view === 'list')
    return (
      <motion.div {...anim}>
        <Link to={to} className="group flex items-center gap-3 rounded-xl bg-surface p-2 pr-3 ring-1 ring-line transition hover:bg-surface-2 hover:ring-line-strong">
          <div className="flex shrink-0 -space-x-5">
            {precon.commanders.slice(0, 2).map((c) => (
              <img key={c.id} src={commanderImage(c)} alt={c.name} className="card-frame w-12 rounded-[4.75%/3.5%] shadow-md ring-1 ring-black/40" loading="lazy" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{precon.deckName}</div>
            <div className="truncate text-xs text-ink-2">{names}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
              {precon.set && <SetIcon code={precon.set} rarity="mythic" size={12} />}
              <span className="truncate">{precon.product}</span>
              {meta?.year && <span>· {meta.year}</span>}
            </div>
            {playstyle && <PlaystyleChips summary={playstyle} themes={1} className="mt-1 flex-nowrap overflow-hidden" />}
          </div>
          {meta && <ColorPips colors={meta.colors} size={14} />}
          <ChevronRight size={16} className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
        </Link>
      </motion.div>
    )

  if (view === 'cards')
    return (
      <motion.div {...anim} className="group">
        <div className={clsx('relative', precon.commanders.length > 1 && 'pr-[22%]')}>
          {precon.commanders.slice(0, 2).map((c, i) => (
            <div
              key={c.id}
              className={clsx(
                'transition duration-300',
                i === 1 && 'absolute right-0 top-[8%] w-[78%] rotate-[5deg] group-hover:rotate-[7deg] group-hover:translate-x-1',
                i === 0 && precon.commanders.length > 1 && 'relative z-10',
              )}
            >
              <CardImage card={{ name: c.name, image: commanderImage(c), id: c.id, typeLine: 'Legendary' }} onClick={() => navigate(to)} />
            </div>
          ))}
        </div>
        <Link to={to} className="mt-2 block px-0.5">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold group-hover:text-gold-2">{precon.deckName}</span>
            {meta && <ColorPips colors={meta.colors} size={13} />}
          </div>
          <div className="truncate text-[11px] text-muted">{names}</div>
          {playstyle && <PlaystyleChips summary={playstyle} themes={1} className="mt-1.5" />}
        </Link>
      </motion.div>
    )

  return (
    <motion.div {...anim} className="group">
      <Link to={to} className="block overflow-hidden rounded-2xl bg-surface ring-1 ring-line transition duration-200 hover:-translate-y-0.5 hover:ring-gold/40 hover:shadow-[0_16px_40px_-18px_rgba(0,0,0,.9)]">
        <div className="relative">
          <PreconBoxArt precon={precon} className="aspect-[4/3]" />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
          <div className="absolute bottom-2 right-2 flex -space-x-6">
            {precon.commanders.slice(0, 2).map((c, i) => (
              <img
                key={c.id}
                src={commanderImage(c)}
                alt={c.name}
                className={clsx('card-frame w-[68px] rounded-[4.75%/3.5%] shadow-xl ring-1 ring-black/50 transition duration-300 group-hover:-translate-y-1 md:w-[78px]', i === 0 ? 'rotate-[-4deg]' : 'rotate-[5deg]')}
                loading="lazy"
              />
            ))}
          </div>
          <div className="absolute bottom-2 left-3 right-[45%]">
            <div className="text-[15px] font-semibold leading-tight text-white drop-shadow">{precon.deckName}</div>
            <div className="mt-0.5 line-clamp-2 text-xs text-white/70">{names}</div>
          </div>
          {meta && (
            <div className="absolute left-2.5 top-2.5 rounded-full bg-black/55 px-1.5 py-1 backdrop-blur">
              <ColorPips colors={meta.colors} size={14} />
            </div>
          )}
        </div>
        <div className="flex h-9 items-center overflow-hidden px-2.5">
          {playstyle ? (
            <PlaystyleChips summary={playstyle} className="flex-nowrap" />
          ) : (
            playstyleLoading && <span className="skeleton h-4 w-32 rounded-full" aria-label="Spielstil wird ermittelt" />
          )}
        </div>
      </Link>
    </motion.div>
  )
})
