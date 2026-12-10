/**
 * Sealed products per set (display, collector display, bundle, booster, commander decks …) with
 * self-hosted product photos under /set-products/<tcgplayerId>.webp (transparent background).
 * Source: MTGJSON sealedProduct + TCGplayer product images, generated once by
 * scripts/set-products/ – see to-do.md. The list is a lazily loaded chunk.
 */
import { useEffect, useState } from 'react'

export interface SetProduct {
  /** TCGplayer product id = image file name */
  id: number
  /** product name without the set name, e.g. "Play Booster Box" */
  name: string
  /** short German kind label: Display, Bundle, Booster, Deck … */
  kind: string
}

type ProductMap = Record<string, SetProduct[]>

let cache: ProductMap | undefined
let loading: Promise<ProductMap> | undefined

export function loadSetProducts(): Promise<ProductMap> {
  if (cache) return Promise.resolve(cache)
  loading ??= import('@/data/setProducts.json').then((m) => (cache = m.default as ProductMap))
  return loading
}

export function productImage(p: Pick<SetProduct, 'id'>): string {
  return `/set-products/${p.id}.webp`
}

/** Products of a set (first = hero product), [] when none are known; undefined while loading. */
export function useSetProducts(code: string | undefined, enabled = true): SetProduct[] | undefined {
  const [map, setMap] = useState<ProductMap | undefined>(cache)
  useEffect(() => {
    if (!enabled || map) return
    let alive = true
    loadSetProducts().then((m) => alive && setMap(m), () => alive && setMap({}))
    return () => {
      alive = false
    }
  }, [enabled, map])
  if (!code) return []
  if (!map) return undefined
  return map[code.toLowerCase()] ?? []
}
