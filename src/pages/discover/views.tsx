/**
 * Views for commander lists on the discover pages:
 *  - "Nur Commander":     grid of commander cards
 *  - "Mit Top-Karten":    big commander card + a row of its signature cards (spotlight)
 *  - "Ganzes Deck":       commander + its complete EDHREC average deck
 */
import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { Crown, Download, GalleryHorizontalEnd, LayoutGrid, ListTree, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { useAsync } from '@/hooks/useAsync'
import { commanderCardLists, edhrecSlug, getAverageDeckDetailed, getCommanderPage, type EdhrecListCard } from '@/lib/edhrec'
import { imageById } from '@/lib/scryfall'
import { useUi } from '@/store/ui'
import { InView, formatDecks, useEdhrecDeckCreate } from './shared'

export type DiscoverView = 'img' | 'spot' | 'deck'

export function parseView(v: string | null, fallback: DiscoverView = 'img'): DiscoverView {
  return v === 'img' || v === 'spot' || v === 'deck' ? v : fallback
}

export function ViewToggle({ value, onChange, layoutId, className }: { value: DiscoverView; onChange: (v: DiscoverView) => void; layoutId: string; className?: string }) {
  return (
    <Segmented<DiscoverView>
      size="sm"
      className={className}
      value={value}
      onChange={onChange}
      layoutId={layoutId}
      options={[
        {
          value: 'img',
          label: 'Nur Commander',
          icon: <LayoutGrid size={14} className="shrink-0" />,
        },
        {
          value: 'spot',
          label: 'Mit Top-Karten',
          icon: <GalleryHorizontalEnd size={14} className="shrink-0" />,
        },
        {
          value: 'deck',
          label: 'Ganzes Deck',
          icon: <ListTree size={14} className="shrink-0" />,
        },
      ]}
    />
  )
}

/** Grid for spotlight cards (2–3 per row on wide screens). */
export function SpotlightGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">{children}</div>
}

/**
 * A commander in the spotlight: big card on the left, name and numbers, its signature cards
 * (EDHREC high synergy, else top cards) as a row below – loaded when scrolled into view.
 */
export function CommanderSpotlight({
  c,
  variant,
  variantLabel,
  index = 0,
  badge,
  extra,
  cards = 6,
}: {
  c: Pick<EdhrecListCard, 'name' | 'id' | 'slug' | 'numDecks'> & {
    rank?: number
    trend?: number
  }
  variant?: string
  /** label of the variant (deck name when taken over) */
  variantLabel?: string
  index?: number
  /** round badge on the card (rank or match %) */
  badge?: ReactNode
  /** additional content under the numbers (reasons, tags, …) */
  extra?: ReactNode
  cards?: number
}) {
  const navigate = useNavigate()
  const { create, isBusy } = useEdhrecDeckCreate()
  const slug = c.slug || edhrecSlug(c.name)
  const href = `/commander/${slug}${variant ? `?v=${variant}` : ''}`
  const shownBadge = badge ?? (c.rank ? `#${c.rank}` : null)
  return (
    <motion.article initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 10) * 0.04 }} className="panel flex flex-col gap-3 p-3 md:p-4">
      <div className="flex gap-3 md:gap-4">
        <div className="relative w-28 shrink-0 md:w-36">
          <CardImage
            card={{
              name: c.name,
              id: c.id,
              image: c.id ? imageById(c.id) : undefined,
            }}
            onClick={() => navigate(href)}
          />
          {shownBadge && (
            <span
              className={clsx(
                'absolute -left-1.5 -top-1.5 grid h-10 min-w-10 place-items-center rounded-full bg-bg px-1 text-xs font-bold shadow-lg ring-2',
                c.rank && c.rank <= 3 && !badge ? 'text-gold ring-gold' : 'text-gold-2 ring-gold/60',
              )}
            >
              {shownBadge}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <Link to={href} className="line-clamp-2 font-semibold leading-snug hover:text-gold-2" title={c.name}>
            {c.name}
          </Link>
          <div className="mt-0.5 text-xs text-muted">
            {c.numDecks ? formatDecks(c.numDecks) : null}
            {c.trend != null && c.trend > 1.5 && <span className="ml-1.5 text-success">▲ im Trend</span>}
          </div>
          {extra && <div className="mt-2">{extra}</div>}
          <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
            <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(c.name, variant, 'open')} onClick={() => create(c.name, variant, variantLabel, 'open')}>
              Übernehmen
            </Button>
            <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={isBusy(c.name, variant, 'print')} onClick={() => create(c.name, variant, variantLabel, 'print')}>
              Drucken
            </Button>
            <Link to={href} className="inline-flex h-8 items-center gap-1 px-1.5 text-xs text-gold hover:underline">
              <Crown size={12} /> Seite
            </Link>
          </div>
        </div>
      </div>
      <InView placeholder={<SignatureSkeleton n={cards} />} rootMargin="300px">
        <SignatureCards name={c.name} variant={variant} n={cards} />
      </InView>
    </motion.article>
  )
}

function SignatureSkeleton({ n }: { n: number }) {
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
      ))}
    </div>
  )
}

export function SignatureCards({ name, variant, n, cols = n, title = 'Signaturkarten' }: { name: string; variant?: string; n: number; cols?: number; title?: string }) {
  const openCard = useUi((s) => s.openCard)
  const page = useAsync(() => getCommanderPage(name, variant).catch(() => getCommanderPage(name)), [name, variant])
  const list = useMemo(() => {
    if (!page.data) return []
    const lists = commanderCardLists(page.data)
    const pick = lists.find((l) => l.tag === 'highsynergycards') ?? lists.find((l) => l.tag === 'topcards') ?? lists[0]
    return (pick?.cards ?? []).filter((c) => c.name !== name).slice(0, n)
  }, [page.data, name, n])
  if (page.error) return null
  if (!page.data) return <SignatureSkeleton n={cols} />
  if (!list.length) return null
  return (
    <div>
      <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">{title}</div>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
        {list.map((card) => (
          <button
            key={card.name}
            type="button"
            title={card.synergy != null ? `${card.name} · Synergie ${Math.round(card.synergy * 100)} %` : card.name}
            onClick={() => openCard({ name: card.name, id: card.id })}
            className="transition hover:-translate-y-0.5"
          >
            {card.id ? (
              <img src={imageById(card.id, cols <= 6 && n > 6 ? 'normal' : 'small')} alt={card.name} loading="lazy" className="card-frame w-full rounded-[4.75%/3.5%] ring-1 ring-white/10" />
            ) : (
              <span className="card-frame block w-full rounded bg-surface-3" />
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

/** One commander with its full average deck (loaded when scrolled into view). */
export function CommanderDeckRow({
  c,
  perRow,
  variant,
  variantLabel,
  badge,
  extra,
}: {
  c: Pick<EdhrecListCard, 'name' | 'id' | 'slug' | 'numDecks'> & {
    rank?: number
  }
  perRow: number
  variant?: string
  variantLabel?: string
  badge?: ReactNode
  extra?: ReactNode
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3 md:p-4">
      <InView placeholder={<div className="skeleton h-56 rounded-xl" />}>
        <DeckRowBody c={c} perRow={perRow} variant={variant} variantLabel={variantLabel} badge={badge} extra={extra} />
      </InView>
    </div>
  )
}

function DeckRowBody({
  c,
  perRow,
  variant,
  variantLabel,
  badge,
  extra,
}: {
  c: Pick<EdhrecListCard, 'name' | 'id' | 'slug' | 'numDecks'> & {
    rank?: number
  }
  perRow: number
  variant?: string
  variantLabel?: string
  badge?: ReactNode
  extra?: ReactNode
}) {
  const navigate = useNavigate()
  const deck = useAsync(() => getAverageDeckDetailed(c.name, variant).catch(() => getAverageDeckDetailed(c.name)), [c.name, variant])
  const { create, isBusy } = useEdhrecDeckCreate()
  const cards = useMemo(() => deck.data?.groups.flatMap((g) => g.cards) ?? [], [deck.data])
  const slug = c.slug || edhrecSlug(c.name)
  return (
    <div className="flex flex-col gap-4 md:flex-row">
      <div className="flex shrink-0 gap-3 md:w-44 md:flex-col">
        <div className="relative w-28 md:w-full">
          <CardImage
            card={{
              name: c.name,
              id: c.id,
              image: c.id ? imageById(c.id) : undefined,
            }}
            onClick={() => navigate(`/commander/${slug}${variant ? `?v=${variant}` : ''}`)}
          />
          {badge && <span className="absolute -left-1.5 -top-1.5 grid h-10 min-w-10 place-items-center rounded-full bg-bg px-1 text-xs font-bold text-gold-2 shadow-lg ring-2 ring-gold/60">{badge}</span>}
        </div>
        <div className="min-w-0 flex-1">
          <Link to={`/commander/${slug}`} className="line-clamp-2 text-sm font-semibold hover:text-gold-2">
            {c.rank ? <span className="mr-1 text-gold">#{c.rank}</span> : null}
            {c.name}
          </Link>
          <div className="mt-0.5 text-xs text-muted">
            {c.numDecks ? formatDecks(c.numDecks) : null}
            {deck.data && ` · ${deck.data.total} Karten`}
          </div>
          {extra && <div className="mt-2">{extra}</div>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(c.name, variant, 'open')} onClick={() => create(c.name, variant, variantLabel, 'open')}>
              Übernehmen
            </Button>
            <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={isBusy(c.name, variant, 'print')} onClick={() => create(c.name, variant, variantLabel, 'print')}>
              Drucken
            </Button>
          </div>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        {deck.error ? (
          <div className="text-sm text-muted">Kein Durchschnittsdeck verfügbar.</div>
        ) : !deck.data ? (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner className="h-4 w-4" /> Lade Deckliste …
          </div>
        ) : (
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0,1fr))` }}>
            {cards.map((card) => (
              <CardImage
                detail
                key={card.name}
                card={{
                  name: card.name,
                  id: card.id,
                  image: card.id ? imageById(card.id, 'small') : undefined,
                }}
                badge={card.qty > 1 ? <span className="rounded-full bg-black/75 px-1 text-[10px] font-bold text-gold-2">{card.qty}×</span> : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
