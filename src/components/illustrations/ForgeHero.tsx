/**
 * Hero illustration: a forged mana gem, a slowly turning rune ring and the five colours
 * of mana orbiting it. Pure SVG + CSS animations (cheap, respects reduced motion).
 */
import { clsx } from 'clsx'

const ORBS = [
  { c: '#f6eccb', d: '#c9b98a', sym: 'W' },
  { c: '#4a9be8', d: '#1f5fa8', sym: 'U' },
  { c: '#a68bd6', d: '#5a3f8f', sym: 'B' },
  { c: '#ef5a3c', d: '#a3291a', sym: 'R' },
  { c: '#3fb069', d: '#1d6a3a', sym: 'G' },
]

export function ForgeHero({ className }: { className?: string }) {
  return (
    <div className={clsx('relative aspect-square w-full select-none', className)} aria-hidden>
      <style>{`
        @keyframes mf-orbit { to { transform: rotate(360deg); } }
        @keyframes mf-counter { to { transform: rotate(-360deg); } }
        @keyframes mf-breathe { 0%,100% { opacity: .55; transform: scale(1); } 50% { opacity: .9; transform: scale(1.06); } }
        @keyframes mf-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
        @keyframes mf-spark { 0% { transform: translateY(0) scale(1); opacity: 0; } 15% { opacity: 1; } 100% { transform: translateY(-120px) scale(.3); opacity: 0; } }
        @keyframes mf-shine { 0%, 70% { transform: translateX(-140%) skewX(-20deg); } 100% { transform: translateX(240%) skewX(-20deg); } }
        .mf-orbit { transform-origin: 200px 200px; animation: mf-orbit 36s linear infinite; }
        .mf-orbit .mf-orb { transform-box: fill-box; transform-origin: center; animation: mf-counter 36s linear infinite; }
        .mf-ring { transform-origin: 200px 200px; animation: mf-orbit 90s linear infinite; }
        .mf-ring2 { transform-origin: 200px 200px; animation: mf-counter 120s linear infinite; }
        .mf-glow { transform-origin: 200px 200px; animation: mf-breathe 5s ease-in-out infinite; }
        .mf-gem { animation: mf-float 6s ease-in-out infinite; }
        .mf-spark { animation: mf-spark 3.6s ease-out infinite; }
        @media (prefers-reduced-motion: reduce) { .mf-orbit, .mf-orbit .mf-orb, .mf-ring, .mf-ring2, .mf-glow, .mf-gem, .mf-spark { animation: none; } }
      `}</style>
      <svg viewBox="0 0 400 400" className="h-full w-full overflow-visible">
        <defs>
          <radialGradient id="mf-g-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0" style={{ stopColor: 'var(--color-gold)' }} stopOpacity=".55" />
            <stop offset=".45" style={{ stopColor: 'var(--color-gold)' }} stopOpacity=".12" />
            <stop offset="1" style={{ stopColor: 'var(--color-gold)' }} stopOpacity="0" />
          </radialGradient>
          <linearGradient id="mf-g-gem" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--acc-hi)' }} />
            <stop offset=".5" style={{ stopColor: 'var(--color-gold)' }} />
            <stop offset="1" style={{ stopColor: 'var(--acc-d2)' }} />
          </linearGradient>
          <linearGradient id="mf-g-shine" x1="0" x2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset=".5" stopColor="#fff" stopOpacity=".55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <clipPath id="mf-gem-clip">
            <path d="M200 112 L262 160 L241 258 L159 258 L138 160 Z" />
          </clipPath>
          {ORBS.map((o) => (
            <radialGradient key={o.sym} id={`mf-orb-${o.sym}`} cx="35%" cy="30%" r="75%">
              <stop offset="0" stopColor="#fff" stopOpacity=".95" />
              <stop offset=".25" stopColor={o.c} />
              <stop offset="1" stopColor={o.d} />
            </radialGradient>
          ))}
        </defs>

        {/* ambient glow */}
        <circle className="mf-glow" cx="200" cy="200" r="190" fill="url(#mf-g-glow)" />

        {/* rune rings */}
        <g className="mf-ring" opacity=".5">
          <circle cx="200" cy="200" r="150" fill="none" style={{ stroke: 'var(--color-gold)' }} strokeOpacity=".25" strokeWidth="1" />
          <circle cx="200" cy="200" r="142" fill="none" style={{ stroke: 'var(--color-gold)' }} strokeOpacity=".18" strokeWidth="1" strokeDasharray="2 10" />
          {Array.from({ length: 24 }, (_, i) => {
            const a = (i / 24) * Math.PI * 2
            const x1 = 200 + Math.cos(a) * 146
            const y1 = 200 + Math.sin(a) * 146
            const x2 = 200 + Math.cos(a) * (i % 3 === 0 ? 158 : 152)
            const y2 = 200 + Math.sin(a) * (i % 3 === 0 ? 158 : 152)
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} style={{ stroke: 'var(--color-gold)' }} strokeOpacity=".45" strokeWidth={i % 3 === 0 ? 1.6 : 1} />
          })}
        </g>
        <g className="mf-ring2" opacity=".35">
          <circle cx="200" cy="200" r="104" fill="none" style={{ stroke: 'var(--color-gold-2)' }} strokeOpacity=".3" strokeWidth=".8" strokeDasharray="40 8 4 8" />
        </g>

        {/* orbiting mana */}
        <g className="mf-orbit">
          {ORBS.map((o, i) => {
            const a = (i / ORBS.length) * Math.PI * 2 - Math.PI / 2
            const x = 200 + Math.cos(a) * 150
            const y = 200 + Math.sin(a) * 150
            return (
              <g key={o.sym} className="mf-orb">
                <circle cx={x} cy={y} r="22" fill={o.c} opacity=".18" />
                <circle cx={x} cy={y} r="14" fill={`url(#mf-orb-${o.sym})`} stroke="#000" strokeOpacity=".35" />
                <circle cx={x - 4} cy={y - 5} r="3.5" fill="#fff" opacity=".7" />
              </g>
            )
          })}
        </g>

        {/* sparks */}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <circle
            key={i}
            className="mf-spark"
            cx={170 + i * 12}
            cy={250}
            r={i % 2 ? 1.6 : 2.2}
            style={{ fill: 'var(--color-gold-2)', animationDelay: `${i * 0.6}s` }}
          />
        ))}

        {/* gem */}
        <g className="mf-gem">
          <ellipse cx="200" cy="282" rx="62" ry="9" fill="#000" opacity=".45" />
          <path d="M200 112 L262 160 L241 258 L159 258 L138 160 Z" fill="url(#mf-g-gem)" />
          <path d="M200 112 L262 160 L200 186 Z" style={{ fill: 'var(--acc-hi)' }} opacity=".92" />
          <path d="M200 112 L138 160 L200 186 Z" style={{ fill: 'var(--color-gold-2)' }} opacity=".8" />
          <path d="M138 160 L200 186 L159 258 Z" style={{ fill: 'var(--acc-d0)' }} opacity=".9" />
          <path d="M262 160 L200 186 L241 258 Z" style={{ fill: 'var(--acc-d1)' }} opacity=".95" />
          <path d="M159 258 L200 186 L241 258 Z" style={{ fill: 'var(--acc-d2)' }} />
          <g clipPath="url(#mf-gem-clip)">
            <rect x="120" y="100" width="40" height="180" fill="url(#mf-g-shine)" style={{ animation: 'mf-shine 7s ease-in-out infinite' }} />
          </g>
          <path d="M200 112 L262 160 L241 258 L159 258 L138 160 Z" fill="none" stroke="#fff3d6" strokeOpacity=".35" strokeWidth="1.2" />
        </g>
      </svg>
    </div>
  )
}

/** Small decorative divider glyph */
export function ManaDivider({ className }: { className?: string }) {
  return (
    <div className={clsx('flex items-center gap-2', className)} aria-hidden>
      <span className="h-px flex-1 bg-gradient-to-r from-transparent to-line-strong" />
      {ORBS.map((o) => (
        <span key={o.sym} className="h-1.5 w-1.5 rounded-full" style={{ background: o.c, boxShadow: `0 0 8px ${o.c}` }} />
      ))}
      <span className="h-px flex-1 bg-gradient-to-l from-transparent to-line-strong" />
    </div>
  )
}
