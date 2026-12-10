import { clsx } from 'clsx'
import { COLORS, type Color } from '@/lib/scryfall'
import { ManaSymbol } from './ManaCost'

export function ColorPips({ colors, size = 16, className }: { colors: Color[] | string[]; size?: number; className?: string }) {
  const list = COLORS.filter((c) => (colors as string[]).includes(c))
  return (
    <span className={clsx('inline-flex items-center gap-0.5', className)}>
      {list.length === 0 ? <ManaSymbol symbol="{C}" size={size} /> : list.map((c) => <ManaSymbol key={c} symbol={`{${c}}`} size={size} />)}
    </span>
  )
}

const HEX: Record<string, string> = { W: '#f6eccb', U: '#4a9be8', B: '#a68bd6', R: '#ef5a3c', G: '#3fb069', C: '#b9b4ad' }

/** Thin gradient bar in the deck's colours – nice accent for tiles. */
export function ColorBar({ colors, className }: { colors: Color[]; className?: string }) {
  const list = colors.length ? COLORS.filter((c) => colors.includes(c)) : ['C']
  const stops = list.map((c, i) => `${HEX[c]} ${(i / list.length) * 100}%, ${HEX[c]} ${((i + 1) / list.length) * 100}%`).join(', ')
  return <div className={clsx('h-1 w-full', className)} style={{ background: `linear-gradient(90deg, ${stops})` }} />
}

export function colorHex(c: string) {
  return HEX[c] ?? HEX.C
}
