import { Sparkles } from 'lucide-react'
import type { ChangelogEntry } from '@/data/changelog'

const dateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })

/** Changelog entries as cards: date, title, what changed. */
export function ChangelogList({ entries }: { entries: ChangelogEntry[] }) {
  return (
    <div className="space-y-3">
      {entries.map((e) => (
        <article key={e.id} className="rounded-2xl bg-surface-2 p-4 ring-1 ring-line">
          <div className="mb-1 text-xs font-medium text-muted">{dateFmt.format(new Date(e.date))}</div>
          <h3 className="mb-2 flex items-center gap-2 text-base font-semibold">
            <Sparkles size={16} className="shrink-0 text-gold" />
            {e.title}
          </h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-snug text-ink-2 marker:text-gold/70">
            {e.items.map((it, i) => (
              <li key={i}>{it}</li>
            ))}
          </ul>
        </article>
      ))}
    </div>
  )
}
