/**
 * Which artwork a card image shows when it may differ from the delivered print:
 *  1. inside a franchise scope (franchise search, advisor with franchise …): the franchise print
 *  2. the favourite print (Lieblingsdruck)
 *  3. the "Kartenbilder" setting: a special frame and/or a slideshow through the artworks
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useSettings } from '@/store/settings'
import { loadPool, peekPool, type PoolKind, type PoolPrint } from '@/lib/artPool'
import { franchiseForSet, type Franchise } from '@/lib/franchises'
import type { ScryfallCard } from '@/lib/scryfall'

const ArtScopeCtx = createContext<Franchise | null>(null)

/** Cards inside show their print from this franchise (where one exists) instead of favourites / slideshow. */
export function ArtScope({ franchise, children }: { franchise: Franchise | null | undefined; children: ReactNode }) {
  return <ArtScopeCtx.Provider value={franchise ?? null}>{children}</ArtScopeCtx.Provider>
}

export const useArtScope = () => useContext(ArtScopeCtx)

/** Has the element been on (or near) the screen? Stays true once it was. */
export function useSeen(ref: RefObject<Element | null>, enabled: boolean): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!enabled || seen || !el) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSeen(true), { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, enabled, seen])
  return seen
}

/** Is the element visible right now? (pauses the slideshow off-screen) */
function useVisible(ref: RefObject<Element | null>, enabled: boolean): boolean {
  const [vis, setVis] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => setVis(e.some((x) => x.isIntersecting)))
    io.observe(el)
    return () => io.disconnect()
  }, [ref, enabled])
  return vis
}

function usePool(kind: PoolKind | null, name: string, enabled: boolean): PoolPrint[] | undefined {
  const [pool, setPool] = useState<{ key: string; list: PoolPrint[] } | undefined>()
  const key = kind ? `${kind}|${name}` : ''
  useEffect(() => {
    if (!kind || !enabled) return
    let alive = true
    void loadPool(kind, name).then((list) => alive && setPool({ key, list }))
    return () => {
      alive = false
    }
  }, [kind, name, enabled, key])
  if (!kind) return undefined
  return pool?.key === key ? pool.list : peekPool(kind, name)
}

/** Is this Scryfall print already from the franchise? */
export function inFranchise(card: ScryfallCard | undefined, f: Franchise): boolean {
  return !!card && franchiseForSet(card.set, undefined, card.collector_number)?.id === f.id
}

/**
 * The franchise print to show in a franchise scope: `undefined` = no scope or no franchise print
 * (favourites etc. apply), `'keep'` = the delivered print already is one, `'pending'` = still
 * loading (show the delivered print meanwhile), or the print to show.
 */
export function useFranchisePrint(name: string, printId: string | undefined, card: ScryfallCard | undefined, enabled: boolean, ref: RefObject<Element | null>): PoolPrint | 'pending' | 'keep' | undefined {
  const f = useArtScope()
  const active = enabled && !!f && !!name
  const already = active && inFranchise(card, f!)
  const on = active && !already
  const seen = useSeen(ref, on)
  const pool = usePool(on ? `fr:${f!.id}` : null, name, seen)
  if (already) return 'keep'
  if (!on) return undefined
  if (!pool) return 'pending'
  if (pool.some((x) => x.id === printId)) return 'keep'
  return pool[0]
}

const hash = (s: string) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/**
 * Artwork from the "Kartenbilder" setting (special frame / slideshow), or undefined for the delivered print.
 * Loads only once the card is near the screen; the slideshow only runs while it is visible and
 * switches only after the next image has loaded.
 */
export function useAltArt(name: string, printId: string | undefined, enabled: boolean, ref: RefObject<Element | null>): PoolPrint | undefined {
  const style = useSettings((s) => s.artStyle)
  const slideshow = useSettings((s) => s.artSlideshow)
  const seconds = Math.max(2, useSettings((s) => s.slideshowSeconds))
  const on = enabled && !!name && (style === 'special' || slideshow)
  const seen = useSeen(ref, on)
  const special = usePool(on && style === 'special' ? 'special' : null, name, seen)
  // slideshow: through the special prints, or through all artworks when there are none / style is standard
  const needAll = on && slideshow && (style === 'standard' || (special !== undefined && special.length < 2))
  const all = usePool(needAll ? 'all' : null, name, seen)
  const pool = slideshow ? (style === 'special' && special && special.length >= 2 ? special : all) : undefined
  const visible = useVisible(ref, on && slideshow)
  const [shown, setShown] = useState<PoolPrint | undefined>()
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    window.clearTimeout(timer.current)
    if (!on || !slideshow || !visible || !pool || pool.length < 2) return
    const ms = seconds * 1000
    const offset = hash(name) % ms
    let cancelled = false
    const step = () => {
      const now = Date.now() + offset
      const target = pool[Math.floor(now / ms) % pool.length]
      const show = () => !cancelled && setShown(target)
      if (target.image) {
        const img = new Image()
        img.onload = show
        img.onerror = show
        img.src = target.image
      } else show()
      timer.current = window.setTimeout(step, ms - (now % ms) + 30)
    }
    step()
    return () => {
      cancelled = true
      window.clearTimeout(timer.current)
    }
  }, [on, slideshow, visible, pool, seconds, name])

  if (!on) return undefined
  if (slideshow) {
    const cur = shown && pool?.some((p) => p.id === shown.id) ? shown : undefined
    if (cur) return cur.id === printId ? undefined : cur
    // before the first switch: the special print (if any), else the delivered one
  }
  const first = style === 'special' ? special?.[0] : undefined
  return first && first.id !== printId ? first : undefined
}
