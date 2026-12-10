import { useRef, useState, useEffect, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { clsx } from 'clsx'

/** Horizontal snap scroller with prev/next buttons (desktop) and swipe (touch). */
export function Carousel({ children, className, itemClassName, gap = 'gap-3 md:gap-4' }: { children: ReactNode[]; className?: string; itemClassName?: string; gap?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: false })
  const update = () => {
    const el = ref.current
    if (!el) return
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
  }
  useEffect(() => {
    update()
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [children.length])
  const scroll = (dir: number) => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' })
  }
  return (
    <div className={clsx('group/car relative', className)}>
      <div
        ref={ref}
        onScroll={update}
        className={clsx('scroll-x -mx-4 scroll-px-4 px-4 pb-2 md:mx-0 md:scroll-px-0 md:px-0', gap)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') scroll(1)
          if (e.key === 'ArrowLeft') scroll(-1)
        }}
      >
        {children.map((c, i) => (
          <div key={i} className={itemClassName}>
            {c}
          </div>
        ))}
      </div>
      {!edges.start && (
        <button aria-label="Zurück" onClick={() => scroll(-1)} className="glass absolute left-1 top-[40%] z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/10 text-ink shadow-xl transition hover:scale-105 md:grid">
          <ChevronLeft size={20} />
        </button>
      )}
      {!edges.end && (
        <button aria-label="Weiter" onClick={() => scroll(1)} className="glass absolute right-1 top-[40%] z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/10 text-ink shadow-xl transition hover:scale-105 md:grid">
          <ChevronRight size={20} />
        </button>
      )}
    </div>
  )
}
