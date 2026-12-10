import { useId } from 'react'

/** The gem logo, coloured by the current accent palette (CSS variables). */
export function LogoMark({ className, plate = true }: { className?: string; plate?: boolean }) {
  const id = useId().replace(/:/g, '')
  const g = `lg-${id}`
  const h = `lh-${id}`
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'rgb(var(--acc2-rgb))' }} />
          <stop offset="0.55" style={{ stopColor: 'rgb(var(--acc-rgb))' }} />
          <stop offset="1" style={{ stopColor: 'rgb(var(--acc-deep-rgb))' }} />
        </linearGradient>
        <linearGradient id={h} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".9" />
          <stop offset="1" style={{ stopColor: 'var(--acc-hi)' }} stopOpacity="0" />
        </linearGradient>
      </defs>
      {plate && <rect width="64" height="64" rx="15" fill="#11141b" />}
      <path d="M32 8 L50 22 L44 50 L20 50 L14 22 Z" fill={`url(#${g})`} />
      <path d="M32 8 L50 22 L32 30 Z" style={{ fill: 'var(--acc-hi)' }} opacity=".9" />
      <path d="M32 8 L14 22 L32 30 Z" style={{ fill: 'rgb(var(--acc2-rgb))' }} opacity=".75" />
      <path d="M14 22 L32 30 L20 50 Z" style={{ fill: 'var(--acc-d0)' }} opacity=".85" />
      <path d="M50 22 L32 30 L44 50 Z" style={{ fill: 'var(--acc-d1)' }} opacity=".9" />
      <path d="M20 50 L32 30 L44 50 Z" style={{ fill: 'var(--acc-d2)' }} />
      <path d="M32 14 L36 27 L32 30 L28 27 Z" fill={`url(#${h})`} />
    </svg>
  )
}
