import { Fragment } from 'react'
import { clsx } from 'clsx'
import { symbolUrl } from '@/lib/scryfall'

const SYM = /\{[^}]+\}/g

export function ManaSymbol({ symbol, size = 16, className }: { symbol: string; size?: number; className?: string }) {
  return (
    <img
      src={symbolUrl(symbol)}
      alt={symbol}
      title={symbol}
      width={size}
      height={size}
      loading="lazy"
      className={clsx('inline-block shrink-0 align-[-0.15em] drop-shadow-[0_1px_1px_rgba(0,0,0,.5)]', className)}
      style={{ width: size, height: size }}
    />
  )
}

export function ManaCost({ cost, size = 16, className }: { cost?: string | null; size?: number; className?: string }) {
  if (!cost) return null
  const faces = cost.split(' // ')
  return (
    <span className={clsx('inline-flex items-center gap-[2px]', className)}>
      {faces.map((f, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="mx-1 text-muted">//</span>}
          {(f.match(SYM) || []).map((s, j) => (
            <ManaSymbol key={j} symbol={s} size={size} />
          ))}
        </Fragment>
      ))}
    </span>
  )
}

/** Oracle text with inline mana symbols and line breaks. */
export function OracleText({ text, className, size = 14 }: { text?: string; className?: string; size?: number }) {
  if (!text) return null
  return (
    <div className={clsx('space-y-1.5 leading-relaxed', className)}>
      {text.split('\n').map((line, i) => {
        const parts = line.split(/(\{[^}]+\}|\([^)]*\))/g)
        return (
          <p key={i}>
            {parts.map((p, j) =>
              /^\{[^}]+\}$/.test(p) ? (
                <ManaSymbol key={j} symbol={p} size={size} className="mx-[1px]" />
              ) : /^\(.*\)$/.test(p) ? (
                <i key={j} className="text-muted">{p}</i>
              ) : (
                <Fragment key={j}>{p}</Fragment>
              ),
            )}
          </p>
        )
      })}
    </div>
  )
}
