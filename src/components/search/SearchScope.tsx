/**
 * "Suchen in": which parts of a card the free-text search looks at – everything (name, rules text,
 * type, keywords), only the name, or any mix incl. flavour text and artist. Saved in the settings,
 * so card search, library and deck editor search the same way.
 */
import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { Check, ChevronDown, ScanSearch } from 'lucide-react'
import { useSettings } from '@/store/settings'
import { DEFAULT_SEARCH_FIELDS, SEARCH_FIELDS, type SearchField } from '@/lib/searchQuery'

const same = (a: SearchField[], b: SearchField[]) => a.length === b.length && a.every((x) => b.includes(x))

export function scopeLabel(fields: SearchField[]): string {
  if (!fields.length || same(fields, DEFAULT_SEARCH_FIELDS)) return 'Alles'
  if (same(fields, SEARCH_FIELDS.map((f) => f.value))) return 'Alles + Flavor & Illustrator'
  if (fields.length === 1) return `Nur ${SEARCH_FIELDS.find((f) => f.value === fields[0])?.label}`
  return SEARCH_FIELDS.filter((f) => fields.includes(f.value)).map((f) => f.label).join(', ')
}

/** The placeholder that fits the chosen scope. */
export function scopePlaceholder(fields: SearchField[], fallback: string): string {
  if (!fields.length || same(fields, DEFAULT_SEARCH_FIELDS)) return fallback
  return `${SEARCH_FIELDS.filter((f) => fields.includes(f.value)).map((f) => f.label).join(', ')} durchsuchen …`
}

export function SearchScope({ className, small = false }: { className?: string; small?: boolean }) {
  const fields = useSettings((s) => s.searchFields) ?? DEFAULT_SEARCH_FIELDS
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

  const toggle = (f: SearchField) => {
    const next = fields.includes(f) ? fields.filter((x) => x !== f) : [...fields, f]
    if (next.length) set({ searchFields: next })
  }
  const custom = !same(fields, DEFAULT_SEARCH_FIELDS)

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
        title="Festlegen, was die Suche durchsucht"
        aria-haspopup="true"
        aria-expanded={open}
      >
        <ScanSearch size={15} />
        <span className="hidden sm:inline">Suchen in:</span>
        <span className="max-w-[140px] truncate font-medium">{scopeLabel(fields)}</span>
        <ChevronDown size={14} className={clsx('transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute left-0 z-50 mt-2 w-64 rounded-xl border border-white/10 bg-surface-2 p-1.5 shadow-2xl">
          <div className="flex gap-1 p-1">
            <button
              type="button"
              onClick={() => set({ searchFields: DEFAULT_SEARCH_FIELDS })}
              className={clsx('flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ring-1', !custom ? 'bg-gold/12 text-gold-2 ring-gold/40' : 'ring-line hover:bg-white/5')}
            >
              Alles
            </button>
            <button
              type="button"
              onClick={() => set({ searchFields: ['name'] })}
              className={clsx('flex-1 rounded-lg px-2 py-1.5 text-xs font-medium ring-1', same(fields, ['name']) ? 'bg-gold/12 text-gold-2 ring-gold/40' : 'ring-line hover:bg-white/5')}
            >
              Nur Name
            </button>
          </div>
          <div className="my-1 h-px bg-line" />
          {SEARCH_FIELDS.map((f) => {
            const on = fields.includes(f.value)
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => toggle(f.value)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-white/5"
              >
                <span className={clsx('grid h-4.5 w-4.5 shrink-0 place-items-center rounded-md ring-1', on ? 'bg-gold text-bg ring-gold' : 'ring-line-strong')}>
                  {on && <Check size={12} strokeWidth={3} />}
                </span>
                <span className="flex-1">{f.label}</span>
                {f.prefix && <code className="text-[10px] text-muted">{f.prefix}:</code>}
              </button>
            )
          })}
          <p className="px-2.5 pb-1.5 pt-1 text-[11px] leading-snug text-muted">Gilt für alle Kartensuchen. Scryfall-Syntax (z. B. <code>o:draw</code>) wird immer direkt verwendet.</p>
        </div>
      )}
    </div>
  )
}
