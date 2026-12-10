/**
 * Small building blocks shared by the play hub sections.
 */
import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { Link2 } from 'lucide-react'
import { ColorPips } from '@/components/cards/ColorPips'
import { LinkChip } from '@/components/ExternalLinks'
import { deckLinks } from '@/lib/links'
import { deckColorIdentity, deckCount, type Deck } from '@/store/decks'
import type { PlayerProfile } from '@/store/players'

/** Scryfall image redirect by exact card name (works directly as <img src>). */
export function namedImage(name: string, version: 'art_crop' | 'normal' | 'small' = 'art_crop') {
  return `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}&format=image&version=${version}`
}

export function deckArt(deck: Deck | undefined) {
  return deck?.coverArt ?? deck?.commanders[0]?.art
}

export function ProfileAvatar({ profile, size = 44, className, ring }: { profile: Pick<PlayerProfile, 'name' | 'avatar' | 'color'>; size?: number; className?: string; ring?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      className={clsx('relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-[#0b0d12]', className)}
      style={{ width: size, height: size, background: profile.color, boxShadow: ring ? `0 0 0 2px ${profile.color}, 0 0 0 4px rgb(0 0 0 / .5)` : undefined, fontSize: size * 0.42 }}
    >
      {profile.avatar && !failed ? (
        <img src={profile.avatar} alt="" draggable={false} onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        (profile.name || '?').slice(0, 1).toUpperCase()
      )}
    </span>
  )
}

/** Tiny popover with the deck's source links (EDHREC etc.). */
export function DeckLinksButton({ deck, className }: { deck: Deck; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const links = deckLinks(deck)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  if (!links.length) return null
  return (
    <div ref={ref} className={clsx('relative', className)} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label="Quellen & Links"
        title="Quellen & Links"
        onClick={() => setOpen((o) => !o)}
        className={clsx('grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-white/8 hover:text-ink', open && 'bg-white/10 text-ink')}
      >
        <Link2 size={15} />
      </button>
      {open && (
        <div className="glass absolute right-0 top-[calc(100%+4px)] z-40 flex w-64 flex-col gap-1.5 rounded-2xl border border-white/10 p-2 shadow-2xl">
          {links.slice(0, 5).map((l) => (
            <LinkChip key={l.id + l.url} link={l} className="w-full" />
          ))}
        </div>
      )}
    </div>
  )
}

/** Compact deck row: art, name, commander, colours, count. */
export function DeckRow({ deck, active, onClick, right, className }: { deck: Deck; active?: boolean; onClick?: () => void; right?: React.ReactNode; className?: string }) {
  const art = deckArt(deck)
  const count = deckCount(deck)
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => onClick && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick())}
      className={clsx(
        'group flex min-w-0 items-center gap-3 rounded-xl p-1.5 pr-2 text-left transition',
        onClick && 'cursor-pointer hover:bg-white/5',
        active && 'bg-gold/10 ring-1 ring-gold/40',
        className,
      )}
    >
      <span className="relative h-11 w-16 shrink-0 overflow-hidden rounded-lg bg-surface-3 ring-1 ring-white/10">
        {art && <img src={art} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{deck.name}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <ColorPips colors={deckColorIdentity(deck)} size={12} />
          <span className="truncate">{deck.commanders.map((c) => c.name.split(',')[0]).join(' & ') || 'Kein Commander'}</span>
          <span className={clsx('shrink-0 tabular-nums', count !== 100 && 'text-[#ffb86b]')}>· {count}</span>
        </span>
      </span>
      {right}
    </div>
  )
}

export function pct(wins: number, games: number) {
  return games ? Math.round((wins / games) * 100) : 0
}

export function formatDuration(ms: number) {
  const m = Math.max(1, Math.round(ms / 60000))
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`
}

export function relativeTime(ts: number) {
  const diff = Date.now() - ts
  const m = Math.round(diff / 60000)
  if (m < 1) return 'gerade eben'
  if (m < 60) return `vor ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `vor ${h} h`
  const d = Math.round(h / 24)
  if (d === 1) return 'gestern'
  if (d < 7) return `vor ${d} Tagen`
  return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })
}
