/** Building blocks shared by /discover, /commander/:slug, /advisor and Home. */
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { CardImage } from '@/components/cards/CardImage'
import { toast } from '@/components/ui/toast'
import { useUi } from '@/store/ui'
import { imageById } from '@/lib/scryfall'
import { createDeckFromEdhrec } from '@/lib/deckOps'
import type { EdhrecDeckGroup, EdhrecListCard } from '@/lib/edhrec'
import { itemVariants } from '@/components/ui/motion'

export function formatDecks(n: number) {
  if (n >= 10_000) return `${(n / 1000).toLocaleString('de-DE', { maximumFractionDigits: 0 })} Tsd. Decks`
  return `${n.toLocaleString('de-DE')} ${n === 1 ? 'Deck' : 'Decks'}`
}

/** An EDHREC list entry as card image + name + stat line (rank badge optional). */
export const ListCardTile = memo(function ListCardTile({
  card,
  stat,
  rank,
  onClick,
  sub,
  action,
  index = 0,
}: {
  card: Pick<EdhrecListCard, 'id' | 'name'>
  stat?: ReactNode
  rank?: number
  onClick?: () => void
  sub?: ReactNode
  action?: ReactNode
  index?: number
}) {
  const openCard = useUi((s) => s.openCard)
  return (
    <motion.div variants={itemVariants} initial={index < 30 ? 'hidden' : false} animate="show" className="group/tile relative flex flex-col gap-1.5">
      <CardImage
        card={{ name: card.name, id: card.id, image: card.id ? imageById(card.id) : undefined }}
        onClick={onClick ?? (() => openCard({ name: card.name, id: card.id }))}
        badge={
          rank ? (
            <span className={clsx('grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-xs font-bold shadow-lg ring-1 backdrop-blur', rank <= 3 ? 'bg-gold text-on-gold ring-gold-2' : 'bg-black/75 text-ink ring-white/15')}>
              {rank}
            </span>
          ) : undefined
        }
      />
      <div className="px-0.5">
        <div className="truncate text-xs font-medium text-ink-2" title={card.name}>
          {card.name}
        </div>
        {stat && <div className="mt-0.5 truncate text-[11px] text-muted">{stat}</div>}
        {sub && <div className="mt-0.5 text-[11px]">{sub}</div>}
      </div>
      {action && <div className="absolute right-1.5 top-1.5 opacity-100 transition md:opacity-0 md:group-hover/tile:opacity-100">{action}</div>}
    </motion.div>
  )
})

/** "Als Deck übernehmen" / "Drucken" for EDHREC average decks. */
export function useEdhrecDeckCreate() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState<string | null>(null)
  const create = async (commander: string, variant?: string, label?: string, then: 'open' | 'print' | 'stay' = 'open') => {
    const key = `${commander}|${variant ?? ''}|${then}`
    setBusy(key)
    try {
      const { deck, notFound } = await createDeckFromEdhrec(commander, variant, label)
      if (notFound.length) toast.info(`${notFound.length} Karte(n) nicht gefunden: ${notFound.slice(0, 3).join(', ')}${notFound.length > 3 ? ' …' : ''}`)
      if (then === 'print') navigate(`/decks/${deck.id}/print`)
      else if (then === 'open') navigate(`/decks/${deck.id}`)
      else toast.success(`„${deck.name}“ gespeichert`, { label: 'Öffnen', onClick: () => navigate(`/decks/${deck.id}`) })
      return deck
    } catch (e) {
      toast.error(`Deck konnte nicht geladen werden (${e instanceof Error ? e.message : 'Fehler'})`)
      return undefined
    } finally {
      setBusy(null)
    }
  }
  return { create, busy, isBusy: (commander: string, variant?: string, then: 'open' | 'print' | 'stay' = 'open') => busy === `${commander}|${variant ?? ''}|${then}` }
}

/** Full decklist as images grouped by type; `perRow` controls the card size. */
export function DeckImageList({ groups, perRow, commanderIds, commanderNames }: { groups: EdhrecDeckGroup[]; perRow: number; commanderIds?: string[]; commanderNames?: string[] }) {
  const size = perRow >= 9 ? 'small' : 'normal'
  const cols = { gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }
  return (
    <div className="space-y-6">
      {commanderIds && commanderIds.length > 0 && (
        <section>
          <GroupHeader title="Commander" count={commanderIds.length} />
          <div className="grid gap-2 md:gap-3" style={cols}>
            {commanderIds.map((id, i) => (
              <CardImage key={id} detail card={{ name: commanderNames?.[i] ?? 'Commander', id, image: imageById(id, size) }} />
            ))}
          </div>
        </section>
      )}
      {groups.map((g) => (
        <section key={g.header}>
          <GroupHeader title={g.header} count={g.cards.reduce((s, c) => s + c.qty, 0)} />
          <div className="grid gap-2 md:gap-3" style={cols}>
            {g.cards.map((c) => (
              <CardImage
                detail
                key={c.name}
                card={{ name: c.name, id: c.id, image: c.id ? imageById(c.id, size) : undefined }}
                badge={c.qty > 1 ? <span className="grid h-6 min-w-6 place-items-center rounded-full bg-black/75 px-1.5 text-xs font-bold text-gold-2 ring-1 ring-gold/40">{c.qty}×</span> : undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function GroupHeader({ title, count }: { title: string; count: number }) {
  return (
    <div className="mb-2 flex items-baseline gap-2 border-b border-line pb-1.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      <span className="text-xs text-muted">{count}</span>
    </div>
  )
}

/** Cards-per-row slider (persisted per key). */
export function usePerRow(key: string, initial: number) {
  const [v, setV] = useState(() => {
    try {
      const n = Number(localStorage.getItem(`mf-perrow-${key}`))
      return n >= 2 && n <= 14 ? n : initial
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(`mf-perrow-${key}`, String(v))
    } catch {
      /* ignore */
    }
  }, [key, v])
  return [v, setV] as const
}

export function PerRowSlider({ value, onChange, min = 3, max = 12, label = 'Karten pro Reihe' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label?: string }) {
  return (
    <label className="flex h-10 items-center gap-2 rounded-xl bg-surface-2 px-3 text-xs text-muted ring-1 ring-line" title={label}>
      <span className="hidden sm:inline">{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20 accent-[var(--color-gold)] md:w-28" aria-label={label} />
      <span className="w-5 text-right font-semibold text-ink">{value}</span>
    </label>
  )
}

/** Render children only once the element is (nearly) visible – for lazy per-row fetches. */
export function InView({ children, placeholder, rootMargin = '400px' }: { children: ReactNode; placeholder: ReactNode; rootMargin?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, rootMargin])
  return <div ref={ref}>{seen ? children : placeholder}</div>
}
