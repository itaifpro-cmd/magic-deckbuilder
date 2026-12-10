/**
 * Artwork banners: set art (representative card art + set icon) and card art by name.
 * Requests start only when the element scrolls near the viewport (one shared IntersectionObserver)
 * and go through the batched/cached loaders in lib/artwork.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { clsx } from 'clsx'
import { SetIcon } from '@/components/cards/SetIcon'
import { useCardArt, useSetArt, type Artwork } from '@/lib/artwork'
import { productImage, useSetProducts, type SetProduct } from '@/lib/setProducts'

// ------------------------------------------------------------------ in-view (shared observer)
const observed = new WeakMap<Element, () => void>()
let io: IntersectionObserver | undefined
function observer() {
  io ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        observed.get(e.target)?.()
        observed.delete(e.target)
        io!.unobserve(e.target)
      }
    },
    { rootMargin: '400px 200px' },
  )
  return io
}

/** true once the element came within ~400px of the viewport (stays true). */
export function useNearView(ref: RefObject<Element | null>, eager = false): boolean {
  const [seen, setSeen] = useState(eager)
  useEffect(() => {
    const el = ref.current
    if (seen || !el) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    observed.set(el, () => setSeen(true))
    observer().observe(el)
    return () => {
      observed.delete(el)
      io?.unobserve(el)
    }
  }, [ref, seen])
  return seen
}

// ------------------------------------------------------------------ banners

function ArtLayer({ art, alt, position = 'center 30%', className }: { art: Artwork | null | undefined; alt?: string; position?: string; className?: string }) {
  const [loaded, setLoaded] = useState(false)
  if (!art) return null
  return (
    <img
      src={art.art}
      alt={alt ?? ''}
      title={`${art.name}${art.artist ? ` – Illustration: ${art.artist}` : ''}`}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      style={{ objectPosition: position }}
      className={clsx('absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-500', loaded ? 'opacity-100' : 'opacity-0', className)}
    />
  )
}

/** Product photo (display, bundle, deck …) standing in front of the set art. */
export function ProductLayer({ product, className }: { product: SetProduct; className?: string }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  if (state === 'error') return null
  return (
    <img
      src={productImage(product)}
      alt={product.name}
      title={product.name}
      loading="lazy"
      decoding="async"
      onLoad={() => setState('ok')}
      onError={() => setState('error')}
      className={clsx('pointer-events-none absolute object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,.7)] transition-[opacity,transform] duration-500', state === 'ok' ? 'opacity-100' : 'opacity-0', className)}
    />
  )
}

/**
 * Set banner: art crop with a gradient and (optionally) the set icon in a glass badge.
 * Without art (no cards yet / loading) a tinted gradient with a large faint icon is shown – never empty.
 */
export function SetBanner({
  code,
  iconSrc,
  className,
  imgClassName,
  eager = false,
  icon = true,
  iconSize = 22,
  rarity = 'rare',
  gradient = 'from-black/80 via-black/15 to-transparent',
  children,
  onArt,
  product = false,
}: {
  code?: string
  iconSrc?: string
  className?: string
  imgClassName?: string
  eager?: boolean
  icon?: boolean
  iconSize?: number
  rarity?: string
  gradient?: string
  children?: ReactNode
  onArt?: (a: Artwork | null | undefined) => void
  /** Show the set's main product (display, bundle …) in front of the art */
  product?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const near = useNearView(ref, eager)
  const art = useSetArt(code, near)
  const hero = useSetProducts(code, product && near)?.[0]
  useEffect(() => onArt?.(art), [art, onArt])
  return (
    <div ref={ref} className={clsx('relative isolate overflow-hidden bg-surface-2', className)}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgb(var(--acc-rgb)/.16),transparent_60%),linear-gradient(135deg,#1c2230,#121620)]" />
      {!art && code && (
        <div className="pointer-events-none absolute -bottom-4 -right-3 opacity-[0.12]">
          <SetIcon code={code} src={iconSrc} rarity="common" size={96} />
        </div>
      )}
      {art === undefined && near && code && <div className="skeleton absolute inset-0 opacity-40" />}
      <ArtLayer art={art} className={imgClassName} />
      <div className={clsx('absolute inset-0 bg-gradient-to-t', gradient)} />
      {product && hero && (
        <>
          <div className="absolute inset-0 bg-gradient-to-l from-black/55 via-black/10 to-transparent" />
          <ProductLayer product={hero} className="bottom-[7%] right-[5%] top-[7%] max-w-[58%] group-hover:-translate-y-0.5 group-hover:scale-[1.03]" />
        </>
      )}
      {icon && code && (
        <span className="absolute bottom-2 left-2 grid place-items-center rounded-xl bg-black/55 p-1.5 ring-1 ring-white/15 backdrop-blur-md">
          <SetIcon code={code} src={iconSrc} rarity={rarity} size={iconSize} />
        </span>
      )}
      {children}
    </div>
  )
}

/** Card-art banner by card name (for news without a set, ban timelines …). */
export function CardArtBanner({ name, className, imgClassName, eager = false, gradient = 'from-black/80 via-black/15 to-transparent', children }: { name?: string; className?: string; imgClassName?: string; eager?: boolean; gradient?: string; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const near = useNearView(ref, eager)
  const art = useCardArt(name, near)
  return (
    <div ref={ref} className={clsx('relative isolate overflow-hidden bg-surface-2', className)}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgb(var(--acc-rgb)/.16),transparent_60%),linear-gradient(135deg,#1c2230,#121620)]" />
      {art === undefined && near && name && <div className="skeleton absolute inset-0 opacity-40" />}
      <ArtLayer art={art} className={imgClassName} />
      <div className={clsx('absolute inset-0 bg-gradient-to-t', gradient)} />
      {children}
    </div>
  )
}
