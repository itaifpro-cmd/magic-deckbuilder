/**
 * "Kartenbilder": which artwork cards show where no favourite print applies – the standard print,
 * or the best version (full art, borderless, extended art in the card's usual look) – and the slideshow through a card's
 * artworks. Saved in the settings, so it works everywhere cards appear (search, discover, lists …).
 */
import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { Check, ChevronDown, Images } from 'lucide-react'
import { useSettings } from '@/store/settings'

export const ART_STYLE_OPTIONS = [
  { value: 'standard', label: 'Standard', hint: 'Der normale Druck jeder Karte' },
  { value: 'special', label: 'Beste Version', hint: 'Full Art, randlos oder Extended Art – wenn es sie gibt. Ohne Showcase, Secret Lair & Co., die anders aussehen' },
] as const

export const SLIDESHOW_SPEEDS = [3, 6, 10, 20]

export function artModeLabel(style: 'standard' | 'special', slideshow: boolean): string {
  const base = style === 'special' ? 'Beste Version' : 'Standard'
  return slideshow ? `${base} · Dia-Show` : base
}

export function ArtModeMenu({ className, small = false, align = 'auto' }: { className?: string; small?: boolean; /** where the menu opens: 'right' for buttons at the right edge */ align?: 'auto' | 'right' }) {
  const style = useSettings((s) => s.artStyle) ?? 'standard'
  const slideshow = useSettings((s) => s.artSlideshow) ?? false
  const seconds = useSettings((s) => s.slideshowSeconds) ?? 6
  const set = useSettings((s) => s.set)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  const custom = style !== 'standard' || slideshow

  return (
    <div ref={ref} className={clsx('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          'flex items-center gap-1.5 rounded-xl px-3 text-sm ring-1 transition',
          small ? 'h-9 rounded-lg px-2.5' : 'h-11',
          custom ? 'bg-gold/12 text-gold-2 ring-gold/40' : 'bg-surface-2 text-ink-2 ring-line hover:text-ink hover:ring-line-strong',
        )}
        title="Welche Artworks die Karten zeigen"
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Images size={15} />
        <span className="hidden sm:inline">Bilder:</span>
        <span className="max-w-[140px] truncate font-medium">{artModeLabel(style, slideshow)}</span>
        <ChevronDown size={14} className={clsx('transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className={clsx('absolute right-0 z-50 mt-2 w-72 rounded-xl border border-white/10 bg-surface-2 p-1.5 shadow-2xl', align === 'auto' && 'sm:left-0 sm:right-auto')}>
          {ART_STYLE_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => set({ artStyle: o.value })}
              className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/5"
            >
              <span className={clsx('mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ring-1', style === o.value ? 'bg-gold text-on-gold ring-gold' : 'ring-line-strong')}>
                {style === o.value && <Check size={11} strokeWidth={3} />}
              </span>
              <span>
                <span className="block text-sm font-medium">{o.label}</span>
                <span className="block text-xs text-muted">{o.hint}</span>
              </span>
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <button type="button" onClick={() => set({ artSlideshow: !slideshow })} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/5">
            <span className={clsx('mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded ring-1', slideshow ? 'bg-gold text-on-gold ring-gold' : 'ring-line-strong')}>
              {slideshow && <Check size={11} strokeWidth={3} />}
            </span>
            <span>
              <span className="block text-sm font-medium">Dia-Show</span>
              <span className="block text-xs text-muted">{style === 'special' ? 'Wechselt durch die besten Versionen (sonst durch alle Artworks)' : 'Wechselt durch alle Artworks der Karte'}</span>
            </span>
          </button>
          {slideshow && (
            <div className="flex items-center gap-1 px-2.5 pb-1.5 pt-0.5">
              <span className="mr-1 text-xs text-muted">Wechsel alle</span>
              {SLIDESHOW_SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ slideshowSeconds: s })}
                  className={clsx('rounded-md px-2 py-1 text-xs ring-1', seconds === s ? 'bg-gold/12 text-gold-2 ring-gold/40' : 'ring-line hover:bg-white/5')}
                >
                  {s} s
                </button>
              ))}
            </div>
          )}
          <p className="px-2.5 pb-1.5 pt-1 text-[11px] leading-snug text-muted">Lieblingsdrucke gehen immer vor, in deinen Decks auch selbst ausgewählte Drucke. In Franchise-Suchen gilt das nur für Drucke aus dem Franchise.</p>
        </div>
      )}
    </div>
  )
}
