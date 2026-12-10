import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { clsx } from 'clsx'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
type Size = 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-gold-2 to-gold text-on-gold font-semibold shadow-[0_6px_20px_-6px_rgb(var(--acc-rgb)/.6),inset_0_1px_0_rgba(255,255,255,.5)] hover:brightness-105 active:brightness-95',
  secondary: 'bg-surface-3 text-ink hover:bg-[#2a3142] ring-1 ring-white/8',
  ghost: 'text-ink-2 hover:bg-white/6 hover:text-ink',
  danger: 'bg-danger/15 text-[#ff8a87] ring-1 ring-danger/30 hover:bg-danger/25',
  outline: 'ring-1 ring-line-strong text-ink hover:bg-white/5',
}
const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-6 text-base gap-2 rounded-xl',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  iconRight?: ReactNode
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition duration-150 disabled:opacity-45',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : icon}
      {children}
      {iconRight}
    </button>
  )
})

export function IconButton({
  label,
  className,
  children,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={clsx(
        'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-ink-2 transition hover:bg-white/8 hover:text-ink disabled:opacity-40',
        active && 'bg-white/10 text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
