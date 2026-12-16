/**
 * Which artwork a card image shows when it may differ from the delivered print:
 *  1. inside a franchise scope (franchise search, advisor with franchise …): a print from the
 *     franchise – the favourite print if it is one, else following the Kartenbilder setting
 *  2. the favourite print (Lieblingsdruck)
 *  3. the "Kartenbilder" setting: a special frame and/or a slideshow through the artworks
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useSettings } from '@/store/settings'
import { usePrints } from '@/store/prints'
import { loadPool, peekPool, type PoolKind, type PoolPrint } from '@/lib/artPool'
import { franchiseForSet, type Franchise } from '@/lib/franchises'
import type { ScryfallCard } from '@/lib/scryfall'

const ArtScopeCtx = createContext<Franchise | null>(null)

/** Cards inside only show prints from this franchise (where one exists). */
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

const hash = (s: string) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** One print per artwork (keeps the first). */
function byArtwork(list: PoolPrint[]): PoolPrint[] {
  const seen = new Set<string>()
  return list.filter((p) => {
    const k = p.artId ?? p.id
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * Slideshow through `list`: the print to show right now, or undefined before the first switch.
 * Runs only while the card is visible, switches after the next image has loaded; cards are
 * staggered so a grid doesn't change all at once.
 */
function useCycle(list: PoolPrint[] | undefined, enabled: boolean, name: string, ref: RefObject<Element | null>): PoolPrint | undefined {
  const seconds = Math.max(2, useSettings((s) => s.slideshowSeconds) ?? 6)
  const on = enabled && !!list && list.length >= 2
  const visible = useVisible(ref, on)
  const [shown, setShown] = useState<PoolPrint | undefined>()
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    window.clearTimeout(timer.current)
    if (!on || !visible || !list) return
    const ms = seconds * 1000
    const offset = hash(name) % ms
    let cancelled = false
    const step = () => {
      const now = Date.now() + offset
      const target = list[Math.floor(now / ms) % list.length]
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
  }, [on, visible, list, seconds, name])
  return on && shown && list!.some((p) => p.id === shown.id) ? shown : undefined
}

/**
 * The print to show in a franchise scope: `undefined` = no scope or no franchise print
 * (favourites etc. apply as usual), `'keep'` = show the delivered print, `'pending'` = still
 * loading, or the print to show. Inside the franchise the usual rules apply, limited to its prints:
 * a favourite print from the franchise first, then special frames / slideshow (Kartenbilder).
 */
export function useFranchisePrint(name: string, printId: string | undefined, card: ScryfallCard | undefined, enabled: boolean, ref: RefObject<Element | null>): PoolPrint | 'pending' | 'keep' | undefined {
  const f = useArtScope()
  const active = enabled && !!f && !!name
  const style = useSettings((s) => s.artStyle) ?? 'standard'
  const slideshow = useSettings((s) => s.artSlideshow) ?? false
  const favOn = useSettings((s) => s.favArtEverywhere)
  const favs = usePrints((s) => (active && favOn ? (s.favs[name.toLowerCase()] ?? s.favs[name.split(' // ')[0].toLowerCase()]) : undefined))
  const already = active && inFranchise(card, f!)
  const need = active && (!already || style === 'special' || slideshow || !!favs?.length)
  const seen = useSeen(ref, need)
  const pool = usePool(need ? `fr:${f!.id}` : null, name, seen)

  const fav = pool && favs?.length ? pool.find((p) => favs.some((x) => x.id === p.id)) : undefined
  const special = pool && style === 'special' ? byArtwork(pool.filter((p) => p.special)) : undefined
  const cycleList = !pool || fav || !slideshow ? undefined : special && special.length >= 2 ? special : byArtwork(pool)
  const cur = useCycle(cycleList, !!cycleList, name, ref)

  if (!active) return undefined
  if (!pool) return already ? 'keep' : 'pending'
  if (!pool.length) return already ? 'keep' : undefined
  const pick = fav ?? cur ?? special?.[0] ?? (already || pool.some((p) => p.id === printId) ? undefined : pool[0])
  if (!pick || pick.id === printId) return 'keep'
  return pick
}

/**
 * Artwork from the "Kartenbilder" setting (special frame / slideshow), or undefined for the delivered print.
 * Loads only once the card is near the screen.
 */
export function useAltArt(name: string, printId: string | undefined, enabled: boolean, ref: RefObject<Element | null>): PoolPrint | undefined {
  const style = useSettings((s) => s.artStyle)
  const slideshow = useSettings((s) => s.artSlideshow)
  const on = enabled && !!name && (style === 'special' || slideshow)
  const seen = useSeen(ref, on)
  const special = usePool(on && style === 'special' ? 'special' : null, name, seen)
  // slideshow: through the special prints, or through all artworks when there are none / style is standard
  const needAll = on && slideshow && (style === 'standard' || (special !== undefined && special.length < 2))
  const all = usePool(needAll ? 'all' : null, name, seen)
  const list = slideshow ? (style === 'special' && special && special.length >= 2 ? special : all) : undefined
  const cur = useCycle(list, on && slideshow, name, ref)

  if (!on) return undefined
  if (cur) return cur.id === printId ? undefined : cur
  // before the first switch: the special print (if any), else the delivered one
  const first = style === 'special' ? special?.[0] : undefined
  return first && first.id !== printId ? first : undefined
}

/**
 * Places that normally show the exact print (decks, precons) follow the "Kartenbilder" setting only
 * when it asks for something other than the standard print – then a favourite print goes first, as everywhere.
 */
export function useStyledArt(): boolean {
  return useSettings((s) => s.artStyle === 'special' || !!s.artSlideshow)
}
