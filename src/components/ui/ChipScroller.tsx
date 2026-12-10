import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { clsx } from 'clsx'

/**
 * One-line chip row that scrolls sideways: swipe on touch, mouse wheel / trackpad and arrow buttons
 * on desktop. Faded edges show that there is more.
 */
export function ChipScroller({ children, className, label }: { children: ReactNode; className?: string; label?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  const update = () => {
    const el = ref.current
    if (!el) return
    setEdges({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 4 })
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    for (const c of Array.from(el.children)) ro.observe(c)
    // vertical wheel → horizontal scroll (only while there is room to scroll)
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return
      const max = el.scrollWidth - el.clientWidth
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max)) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      ro.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' })
  const fade = !edges.start && !edges.end ? 'mask-both' : !edges.start ? 'mask-left' : !edges.end ? 'mask-right' : ''
  return (
    <div className={clsx('flex min-w-0 items-center gap-1.5', className)}>
      {label}
      <div className="relative min-w-0 flex-1">
        <div
          ref={ref}
          onScroll={update}
          className={clsx('no-scrollbar flex items-center gap-1.5 overflow-x-auto overscroll-x-contain [&>*]:shrink-0', fade)}
          style={
            fade
              ? {
                  maskImage: `linear-gradient(to right, ${edges.start ? '#000' : 'transparent'} 0, #000 ${edges.start ? '0' : '40px'}, #000 calc(100% - ${edges.end ? '0px' : '40px'}), ${edges.end ? '#000' : 'transparent'} 100%)`,
                  WebkitMaskImage: `linear-gradient(to right, ${edges.start ? '#000' : 'transparent'} 0, #000 ${edges.start ? '0' : '40px'}, #000 calc(100% - ${edges.end ? '0px' : '40px'}), ${edges.end ? '#000' : 'transparent'} 100%)`,
                }
              : undefined
          }
        >
          {children}
        </div>
        {!edges.start && (
          <button type="button" aria-label="Nach links" onClick={() => scroll(-1)} className="absolute left-0 top-1/2 hidden h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-surface-3 text-ink shadow-lg ring-1 ring-line hover:text-gold-2 md:grid">
            <ChevronLeft size={16} />
          </button>
        )}
        {!edges.end && (
          <button type="button" aria-label="Nach rechts" onClick={() => scroll(1)} className="absolute right-0 top-1/2 hidden h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-surface-3 text-ink shadow-lg ring-1 ring-line hover:text-gold-2 md:grid">
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    </div>
  )
}
