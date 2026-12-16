import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { RotateCw } from 'lucide-react'
import { cardImage, type ScryfallCard } from '@/lib/scryfall'
import { useCardHover } from './CardPreview'
import { useCardMenuCtx, type CardMenuSpec } from './CardContextMenu'
import { StatusMark } from './StatusMark'
import { useStatusOf } from '@/lib/cardStatus'
import { useSettings } from '@/store/settings'
import { useUi } from '@/store/ui'
import { useCustomArtImage } from '@/store/customArts'
import { favImageLike, useFavArt } from '@/store/prints'
import { useAltArt, useFranchisePrint } from './artDisplay'

export interface CardLike {
  name: string
  image?: string
  backImage?: string
  /** Scryfall print id (enables print-specific menu actions) */
  id?: string
  typeLine?: string
  /** full Scryfall object if available */
  scryfall?: ScryfallCard
  /** own artwork id (Eigene Artworks) shown instead of the official image */
  custom?: string
  /** oracle id (tells apart tokens with the same name for favourite prints) */
  oracleId?: string
}

export function cardLikeFromScryfall(c: ScryfallCard): CardLike {
  return {
    name: c.name,
    image: cardImage(c, 'normal'),
    backImage: c.card_faces?.[1]?.image_uris ? cardImage(c, 'normal', 1) : undefined,
    id: c.id,
    typeLine: c.type_line,
    scryfall: c,
  }
}

/**
 * A card rendered as image (never only the name). Lazy-loads with a shimmer,
 * falls back to a styled frame with the name if no image exists.
 */
export const CardImage = memo(function CardImage({
  card,
  className,
  showName = false,
  badge,
  onClick,
  hover = true,
  rounded = true,
  dim = false,
  overlay,
  eager = false,
  menu,
  imgClassName,
  status = true,
  detail = false,
  favArt = true,
}: {
  card: CardLike
  className?: string
  showName?: boolean
  badge?: ReactNode
  onClick?: () => void
  hover?: boolean
  rounded?: boolean
  dim?: boolean
  overlay?: ReactNode
  eager?: boolean
  /** Context menu: default on; pass extra context (deck entry, items) or `false` to disable. */
  menu?: Partial<CardMenuSpec> | false
  imgClassName?: string
  /** Game Changer / banned outline (default on, follows the setting) */
  status?: boolean
  /** Click opens the card detail page (when no onClick is given) */
  detail?: boolean
  /**
   * May show another print of the card: the franchise print inside an ArtScope, the favourite print,
   * or a special frame / slideshow (Kartenbilder setting). Off where the exact print matters (deck, set, all prints).
   */
  favArt?: boolean
}) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [flip, setFlip] = useState(false)
  const menuCtx = useCardMenuCtx()
  const own = useCustomArtImage(card.custom)
  const frameRef = useRef<HTMLElement>(null)
  const swap = favArt && !card.custom
  const franchise = useFranchisePrint(card.name, card.id, card.scryfall, swap, frameRef)
  const favPrint = useFavArt(card.name, card.id, swap && franchise === undefined, card.oracleId ?? card.scryfall?.oracle_id)
  const alt = useAltArt(card.name, card.id, swap && franchise === undefined && !favPrint, frameRef)
  const fav = typeof franchise === 'object' ? franchise : (favPrint ?? alt)
  if (fav) {
    // anderer Druck statt des gelieferten (Franchise, Lieblingsdruck, Kartenbilder) – gleiche Bildgröße, eigene Rückseite
    card = { ...card, id: fav.id, image: favImageLike(fav, card.image) ?? card.image, backImage: fav.backImage ? favImageLike(fav, card.backImage, true) : undefined, scryfall: undefined }
  }
  const front = own.url && own.face === 0 ? own.url : card.image
  const back = own.url && own.face === 1 ? own.url : card.backImage
  const onMenu =
    menu === false || !menuCtx
      ? undefined
      : (x: number, y: number, touch: boolean) =>
          menuCtx.openMenu(
            {
              card: { name: card.name, id: card.id, image: front, backImage: back, typeLine: card.typeLine, card: card.scryfall, ...(menu?.card ?? {}), ...(own.url ? { image: front, backImage: back } : {}) },
              deck: menu?.deck,
              items: menu?.items,
            },
            x,
            y,
            touch,
          )
  const hoverProps = useCardHover(hover || onMenu ? { name: card.name, image: hover ? front : undefined, backImage: back } : null, { onMenu })
  const src = own.pending && (flip ? own.face === 1 : own.face === 0) ? undefined : flip && back ? back : front
  // slideshow: fade the new artwork in over the previous one
  const fade = typeof franchise === 'object' || (!!alt && fav === alt)
  const [swapImg, setSwapImg] = useState<{ cur?: string; prev?: string }>({ cur: src })
  if (swapImg.cur !== src) setSwapImg({ cur: src, prev: fade ? swapImg.cur : undefined })
  const prevSrc = swapImg.prev
  useEffect(() => {
    if (!prevSrc) return
    const t = window.setTimeout(() => setSwapImg((s) => ({ cur: s.cur })), 700)
    return () => window.clearTimeout(t)
  }, [prevSrc])
  const markOn = useSettings((s) => s.markCards)
  const cardStatus = useStatusOf(card.name, card.scryfall)
  if (!onClick && detail) onClick = () => useUi.getState().openCard(card.scryfall ?? { name: card.name, id: card.id })
  if (onClick && fav) {
    // a click on a favourite print should open that print, even if the handler passes on the original card
    const inner = onClick
    const shownId = fav.id
    onClick = () => {
      useUi.getState().noteShownPrint(card.name, shownId)
      inner()
    }
  }

  return (
    <figure ref={frameRef} className={clsx('group relative m-0 flex flex-col gap-1.5', className)}>
      <div
        {...hoverProps}
        onClick={onClick}
        className={clsx(
          'card-frame relative w-full overflow-hidden bg-surface-2 shadow-[var(--shadow-card)] ring-1 ring-white/5 transition duration-200',
          rounded && 'rounded-[4.75%/3.5%]',
          onClick && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-[0_16px_40px_-12px_rgba(0,0,0,.85)] hover:ring-white/20 active:scale-[.98]',
          dim && 'opacity-45 grayscale-[.4]',
        )}
      >
        {!loaded && !failed && (src || own.pending) && <div className="skeleton absolute inset-0" />}
        {prevSrc && prevSrc !== src && <img src={prevSrc} alt="" aria-hidden draggable={false} className="absolute inset-0 h-full w-full object-cover" />}
        {own.pending && !src ? null : src && !failed ? (
          <img
            src={src}
            key={src}
            alt={card.name}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={clsx('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0', prevSrc && 'art-fade-in', imgClassName)}
          />
        ) : (
          <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-surface-3 to-surface p-[8%]">
            <span className="text-[clamp(10px,1.1vw,14px)] font-semibold leading-tight">{card.name}</span>
            <span className="text-[10px] text-muted">Kein Bild</span>
          </div>
        )}
        {badge && <div className="absolute right-1.5 top-1.5">{badge}</div>}
        {card.backImage && (
          <button
            type="button"
            aria-label="Karte umdrehen"
            onClick={(e) => {
              e.stopPropagation()
              setFlip((f) => !f)
            }}
            className="absolute bottom-[8%] right-[6%] grid h-8 w-8 place-items-center rounded-full bg-black/60 text-white opacity-80 backdrop-blur transition hover:bg-black/80 group-hover:opacity-100"
          >
            <RotateCw size={15} />
          </button>
        )}
        {status && markOn && <StatusMark status={cardStatus} />}
        {overlay}
      </div>
      {showName && <figcaption className="truncate px-0.5 text-center text-xs text-ink-2">{card.name}</figcaption>}
    </figure>
  )
})

export function QtyBadge({ qty }: { qty: number }) {
  return <span className="grid h-6 min-w-6 place-items-center rounded-full bg-black/75 px-1.5 text-xs font-bold text-gold-2 ring-1 ring-gold/40 backdrop-blur">{qty}×</span>
}
