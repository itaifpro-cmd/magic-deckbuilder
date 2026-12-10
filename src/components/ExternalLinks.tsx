import { clsx } from 'clsx'
import { ExternalLink as ExtIcon } from 'lucide-react'
import type { ExternalLink } from '@/lib/links'

/** Monogram + brand colour per site (no third-party favicon requests). */
const BRAND: Record<string, { mono: string; bg: string; fg?: string }> = {
  scryfall: { mono: 'S', bg: '#7b4bcf' },
  edhrec: { mono: 'E', bg: '#1d7fd1' },
  'edhrec-decks': { mono: 'E', bg: '#1d7fd1' },
  'edhrec-avg': { mono: 'E', bg: '#1d7fd1' },
  gatherer: { mono: 'G', bg: '#a3431b' },
  spellbook: { mono: 'CS', bg: '#2f7d5b' },
  moxfield: { mono: 'M', bg: '#e64a19' },
  archidekt: { mono: 'A', bg: '#3e6fd8' },
  goldfish: { mono: 'GF', bg: '#d7a31a', fg: '#1b1206' },
  cardmarket: { mono: 'CM', bg: '#0c3f7a' },
  tcgplayer: { mono: 'T', bg: '#1f4b99' },
  cardkingdom: { mono: 'CK', bg: '#1c1c1c' },
  source: { mono: '↗', bg: 'var(--color-gold)', fg: 'var(--color-on-gold)' },
  wotc: { mono: 'W', bg: '#e1251b' },
}

const GROUP_LABEL: Record<ExternalLink['group'], string> = { info: 'Infos', decks: 'Decklisten', buy: 'Kaufen' }

export function LinkChip({ link, className }: { link: ExternalLink; className?: string }) {
  const b = BRAND[link.id] ?? { mono: link.label[0], bg: '#3a4152' }
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      title={link.hint ? `${link.label} – ${link.hint}` : link.label}
      className={clsx(
        'group inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface-2 pl-1 pr-3 text-sm text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong',
        className,
      )}
    >
      <span className="grid h-7 min-w-7 place-items-center rounded-full px-1 text-[10px] font-bold" style={{ background: b.bg, color: b.fg ?? '#fff' }}>
        {b.mono}
      </span>
      {link.label}
      <ExtIcon size={12} className="opacity-40 transition group-hover:opacity-80" />
    </a>
  )
}

export function ExternalLinks({ links, className, compact = false }: { links: ExternalLink[]; className?: string; compact?: boolean }) {
  if (compact) {
    return (
      <div className={clsx('flex flex-wrap gap-2', className)}>
        {links.map((l) => (
          <LinkChip key={l.id + l.url} link={l} />
        ))}
      </div>
    )
  }
  const groups = (['info', 'decks', 'buy'] as const).map((g) => [g, links.filter((l) => l.group === g)] as const).filter(([, l]) => l.length)
  return (
    <div className={clsx('space-y-3', className)}>
      {groups.map(([g, ls]) => (
        <div key={g}>
          <div className="mb-1.5 text-xs font-medium text-muted">{GROUP_LABEL[g]}</div>
          <div className="flex flex-wrap gap-2">
            {ls.map((l) => (
              <LinkChip key={l.id + l.url} link={l} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
