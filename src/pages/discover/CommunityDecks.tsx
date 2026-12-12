/**
 * Entdecken → Community: decks their owners made public. Readable without an account; a click opens
 * the read-only deck view (/s/:id), where the deck can be copied.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { motion } from 'motion/react'
import { Globe, Users } from 'lucide-react'
import { EmptyState, SearchInput } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { ColorPips } from '@/components/cards/ColorPips'
import { listVariants, itemVariants } from '@/components/ui/motion'
import { useAsync } from '@/hooks/useAsync'
import { firebaseConfigured } from '@/lib/cloud/firebase'
import type { SharedDeck } from '@/lib/cloud/sync'

export function CommunityDecks() {
  const list = useAsync(async () => (await import('@/lib/cloud/sync')).listPublicDecks(120), [], firebaseConfigured)
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const all = list.data ?? []
    return t ? all.filter((d) => [d.name, d.ownerName, ...d.commanders].some((x) => x?.toLowerCase().includes(t))) : all
  }, [list.data, q])

  if (!firebaseConfigured) return <EmptyState icon={<Users size={26} />} title="Community-Decks sind hier nicht verfügbar" text="Diese Installation ist nicht mit der Cloud verbunden." className="mt-6" />

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput wrapperClassName="min-w-[220px] flex-1 max-w-md" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Deck, Commander oder Spieler …" aria-label="Community-Decks durchsuchen" />
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <Globe size={14} /> Öffentliche Decks anderer Spieler – im Deck-Editor unter „Sichtbarkeit“ kannst du deine eigenen zeigen.
        </p>
      </div>
      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-44 rounded-2xl" />
          ))}
        </div>
      ) : !shown.length ? (
        <EmptyState icon={<Users size={26} />} title={q ? 'Keine passenden Decks' : 'Noch keine öffentlichen Decks'} text={q ? 'Probier einen anderen Suchbegriff.' : 'Mach dein Deck im Deck-Editor öffentlich – dann erscheint es hier.'} className="mt-6" />
      ) : (
        <motion.div variants={listVariants} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((d) => (
            <CommunityTile key={d.id} d={d} />
          ))}
        </motion.div>
      )}
    </div>
  )
}

function CommunityTile({ d }: { d: SharedDeck }) {
  return (
    <motion.div variants={itemVariants}>
      <Link to={`/s/${d.id}`} className="group relative flex h-44 flex-col justify-end overflow-hidden rounded-2xl ring-1 ring-line transition hover:ring-gold/40">
        {d.coverArt ? <img src={d.coverArt} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" /> : <div className="absolute inset-0 bg-surface-2" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/0" />
        <div className="relative p-3">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-semibold text-white">{d.name}</span>
            {d.colors?.length > 0 && <ColorPips colors={d.colors} size={14} />}
          </div>
          <div className="truncate text-xs text-white/75">{d.commanders.join(' & ') || 'Ohne Commander'}</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-white/60">
            {d.ownerPhoto && <img src={d.ownerPhoto} alt="" referrerPolicy="no-referrer" className="h-4 w-4 rounded-full" />}
            <span className="truncate">{d.ownerName}</span>
            <span>·</span>
            <span>{d.cardCount} Karten</span>
            <span>·</span>
            <span>{new Date(d.updatedAt).toLocaleDateString('de-DE')}</span>
          </div>
        </div>
      </Link>
    </motion.div>
  )
}
