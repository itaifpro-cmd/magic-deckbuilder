import { useCallback, useEffect, useRef, useState } from 'react'
import { searchCards, searchMore, type ScryfallCard, type SearchOptions } from '@/lib/scryfall'

/** Scryfall search with infinite scroll ("next_page"). Empty query → idle. */
export function useScryfallSearch(q: string, opts: SearchOptions = {}) {
  const [cards, setCards] = useState<ScryfallCard[]>([])
  const [total, setTotal] = useState<number>(0)
  const [next, setNext] = useState<string | undefined>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<Error>()
  /** true while a new query runs – the previous results stay visible (no layout jump) */
  const [stale, setStale] = useState(false)
  const seq = useRef(0)
  const key = `${q}|${opts.order}|${opts.dir}|${opts.unique}`
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const id = ++seq.current
    setNext(undefined)
    setError(undefined)
    if (!q.trim()) {
      setCards([])
      setTotal(0)
      setStale(false)
      setLoading(false)
      return
    }
    setLoading(true)
    setStale(true)
    searchCards(q, opts)
      .then((res) => {
        if (id !== seq.current) return
        setCards(res.data)
        setTotal(res.total_cards ?? res.data.length)
        setNext(res.has_more ? res.next_page : undefined)
      })
      .catch((e) => {
        if (id !== seq.current) return
        setCards([])
        setTotal(0)
        setError(e)
      })
      .finally(() => {
        if (id !== seq.current) return
        setLoading(false)
        setStale(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick])

  const loadMore = useCallback(() => {
    if (!next || loading) return
    const id = seq.current
    setLoading(true)
    searchMore(next)
      .then((res) => {
        if (id !== seq.current) return
        setCards((c) => [...c, ...res.data])
        setNext(res.has_more ? res.next_page : undefined)
      })
      .catch((e) => id === seq.current && setError(e))
      .finally(() => id === seq.current && setLoading(false))
  }, [next, loading])

  return { cards, total, hasMore: !!next && !stale, loading, stale, error, loadMore, retry: () => setTick((t) => t + 1) }
}

/** Calls `onHit` when the returned ref's element scrolls into view. */
export function useInfiniteScroll(onHit: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null)
  const cb = useRef(onHit)
  cb.current = onHit
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && cb.current(), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [enabled])
  return ref
}
