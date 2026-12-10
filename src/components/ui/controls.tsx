import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Search, X } from 'lucide-react'

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
  layoutId,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; icon?: ReactNode }[]
  className?: string
  size?: 'sm' | 'md'
  layoutId?: string
}) {
  const id = layoutId ?? `seg-${options.map((o) => o.value).join('-')}`
  return (
    <div className={clsx('inline-flex rounded-xl bg-surface p-1 ring-1 ring-line', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'relative flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors',
            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3.5 text-sm',
            value === o.value ? 'text-ink' : 'text-muted hover:text-ink-2',
          )}
        >
          {value === o.value && (
            <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-surface-3 ring-1 ring-white/10" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />
          )}
          <span className="relative flex items-center gap-1.5">
            {o.icon}
            {o.label}
          </span>
        </button>
      ))}
    </div>
  )
}

export function Chip({
  active,
  onClick,
  children,
  className,
  title,
}: {
  active?: boolean
  onClick?: () => void
  children: ReactNode
  className?: string
  title?: string
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={clsx(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition',
        active ? 'bg-gold/15 text-gold-2 ring-1 ring-gold/40' : 'bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink hover:ring-line-strong',
        className,
      )}
    >
      {children}
    </button>
  )
}

export const SearchInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { onClear?: () => void; wrapperClassName?: string }>(
  function SearchInput({ className, wrapperClassName, onClear, value, ...rest }, ref) {
    return (
      <label className={clsx('relative flex items-center', wrapperClassName)}>
        <Search size={17} className="pointer-events-none absolute left-3.5 text-muted" />
        <input
          ref={ref}
          type="search"
          value={value}
          className={clsx(
            'h-11 w-full rounded-xl bg-surface-2 pl-10 pr-10 text-[16px] text-ink ring-1 ring-line outline-none transition placeholder:text-muted focus:ring-gold/50 [&::-webkit-search-cancel-button]:hidden',
            className,
          )}
          {...rest}
        />
        {onClear && value ? (
          <button type="button" aria-label="Leeren" onClick={onClear} className="absolute right-2 grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-white/10 hover:text-ink">
            <X size={15} />
          </button>
        ) : null}
      </label>
    )
  },
)

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={clsx('h-11 w-full rounded-xl bg-surface-2 px-3.5 text-[16px] text-ink ring-1 ring-line outline-none transition placeholder:text-muted focus:ring-gold/50', className)}
      {...rest}
    />
  )
})

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; description?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 rounded-xl py-2.5 text-left">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="block text-xs text-muted">{description}</span>}
      </span>
      <span className={clsx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-gold' : 'bg-surface-3 ring-1 ring-line-strong')}>
        <motion.span layout className={clsx('absolute top-0.5 h-5 w-5 rounded-full shadow', checked ? 'right-0.5 bg-[#1b1206]' : 'left-0.5 bg-ink-2')} transition={{ type: 'spring', stiffness: 600, damping: 35 }} />
      </span>
    </button>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('inline-block h-5 w-5 animate-spin rounded-full border-2 border-gold border-r-transparent', className)} />
}

export function EmptyState({ icon, title, text, action, className }: { icon?: ReactNode; title: ReactNode; text?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center', className)}>
      {icon && <div className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-gold ring-1 ring-line">{icon}</div>}
      <div className="text-base font-semibold">{title}</div>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {action}
    </div>
  )
}

export function SectionHeader({ title, subtitle, action, icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={clsx('mb-4 flex items-end justify-between gap-4', className)}>
      <div className="flex items-center gap-3">
        {icon && <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface-2 text-gold ring-1 ring-line">{icon}</span>}
        <div>
          <h2 className="text-xl font-semibold tracking-tight md:text-2xl">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function CardGridSkeleton({ count = 12, className }: { count?: number; className?: string }) {
  return (
    <div className={clsx('grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:gap-4', className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
      ))}
    </div>
  )
}
