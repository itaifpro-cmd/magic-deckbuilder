/**
 * EDHREC data for one card (card detail modal): in how many decks it is played and how often it
 * fits, salt, the commanders that play it, cards played alongside it, similar cards, combos
 * with it and prices at the big stores.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { clsx } from 'clsx'
import { BarChart3, Crown, ExternalLink, Flame, Infinity as InfinityIcon, Newspaper, Shapes, Store, Users } from 'lucide-react'
import { Carousel } from '@/components/ui/Carousel'
import { Chip, Spinner } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { useAsync } from '@/hooks/useAsync'
import { combosWithCard, edhrecSlug, getCardPage, type EdhrecCardPage } from '@/lib/edhrec'
import { getCardsByNames, imageById, type ScryfallCard } from '@/lib/scryfall'
import { useUi } from '@/store/ui'
import { InView, ListCardTile, formatDecks } from '@/pages/discover/shared'

const pct = (n: number) => `${n.toLocaleString('de-DE', { maximumFractionDigits: n < 10 ? 1 : 0 })} %`
const big = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 2 })} Mio.` : n >= 10_000 ? `${Math.round(n / 1000).toLocaleString('de-DE')} Tsd.` : n.toLocaleString('de-DE')

export function CardInsights({ card, onClose }: { card: ScryfallCard; onClose: () => void }) {
  return (
    <InView placeholder={<div className="skeleton h-40 rounded-2xl" />} rootMargin="200px">
      <Body card={card} onClose={onClose} />
    </InView>
  )
}

function Body({ card, onClose }: { card: ScryfallCard; onClose: () => void }) {
  const q = useAsync(() => getCardPage(card.name), [card.oracle_id ?? card.name])
  if (q.error) return null // no EDHREC page (un-cards, tokens, brand new cards)
  if (!q.data)
    return (
      <div className="flex items-center gap-2 border-t border-line pt-5 text-sm text-muted">
        <Spinner className="h-4 w-4" /> Lade EDHREC-Daten …
      </div>
    )
  const p = q.data
  return (
    <div className="space-y-7 border-t border-line pt-5">
      <Stats p={p} />
      {(p.topCommanders.length > 0 || p.newCommanders.length > 0) && <Commanders p={p} onClose={onClose} />}
      {p.lists.length > 0 && <PlayedWith p={p} />}
      <Combos card={card} />
      {p.similar.length > 0 && <Similar names={p.similar} />}
      {(p.prices.length > 0 || p.articles.length > 0) && <PricesArticles p={p} />}
    </div>
  )
}

function Head({ icon, title, sub, right }: { icon: ReactNode; title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h4 className="flex items-center gap-2 text-sm font-semibold">
          <span className="text-gold">{icon}</span> {title}
        </h4>
        {sub && <p className="text-xs text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

function Stats({ p }: { p: EdhrecCardPage }) {
  const maxColor = Math.max(1, ...p.colors.map((c) => c.count))
  return (
    <section>
      <Head
        icon={<BarChart3 size={15} />}
        title="Auf EDHREC"
        right={
          <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
            Kartenseite <ExternalLink size={11} />
          </a>
        }
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Gespielt in" value={`${big(p.numDecks)} Decks`} />
        <Tile
          label="Inklusion"
          value={p.inclusion != null ? pct(p.inclusion) : '–'}
          hint={p.potentialDecks ? `von ${big(p.potentialDecks)} Decks, in deren Farben sie passt` : undefined}
          bar={p.inclusion}
        />
        <Tile
          label="Salt"
          value={p.salt != null ? p.salt.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : '–'}
          hint="Wie sehr Gegner die Karte hassen (0–4)"
          bar={p.salt != null ? (p.salt / 4) * 100 : undefined}
          icon={<Flame size={12} className="text-[#ff8a5c]" />}
        />
      </div>
      {p.colors.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-[11px] uppercase tracking-wider text-muted">Am meisten gespielt in</div>
          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {p.colors.slice(0, 6).map((c) => (
              <div key={c.slug} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 truncate text-ink-2">{c.label}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-gold/70" style={{ width: `${(100 * c.count) / maxColor}%` }} />
                </span>
                <span className="w-14 text-right tabular-nums text-muted">{big(c.count)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function Tile({ label, value, hint, bar, icon }: { label: string; value: string; hint?: string; bar?: number; icon?: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 p-2.5 ring-1 ring-line" title={hint}>
      <div className="flex items-center gap-1 text-[11px] text-muted">
        {icon}
        {label}
      </div>
      <div className="text-base font-semibold tabular-nums">{value}</div>
      {bar != null && (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-gradient-to-r from-gold-deep to-gold-2" style={{ width: `${Math.min(100, bar)}%` }} />
        </div>
      )}
      {hint && <div className="mt-1 line-clamp-2 text-[10.5px] leading-snug text-muted">{hint}</div>}
    </div>
  )
}

function Commanders({ p, onClose }: { p: EdhrecCardPage; onClose: () => void }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState<'top' | 'new'>(p.topCommanders.length ? 'top' : 'new')
  const list = tab === 'top' ? p.topCommanders : p.newCommanders
  return (
    <section>
      <Head
        icon={<Crown size={15} />}
        title="Commander, die sie spielen"
        sub="Anteil der Decks dieses Commanders mit der Karte"
        right={
          p.newCommanders.length > 0 && p.topCommanders.length > 0 ? (
            <div className="flex gap-1">
              <Chip active={tab === 'top'} onClick={() => setTab('top')} className="h-7 text-xs">
                Top
              </Chip>
              <Chip active={tab === 'new'} onClick={() => setTab('new')} className="h-7 text-xs">
                Neu
              </Chip>
            </div>
          ) : undefined
        }
      />
      <Carousel itemClassName="w-[34%] sm:w-[128px]" gap="gap-2.5">
        {list.map((c, i) => (
          <ListCardTile
            key={c.name}
            card={c}
            index={i}
            onClick={() => {
              onClose()
              navigate(`/commander/${c.slug || edhrecSlug(c.name)}`)
            }}
            stat={c.inclusion != null ? <span className="font-medium text-gold-2">{c.inclusion} % ihrer Decks</span> : undefined}
            sub={<span className="text-muted">{formatDecks(c.numDecks)}</span>}
          />
        ))}
      </Carousel>
    </section>
  )
}

function PlayedWith({ p }: { p: EdhrecCardPage }) {
  const [tag, setTag] = useState(p.lists.find((l) => l.tag === 'highliftcards')?.tag ?? p.lists[0].tag)
  const current = p.lists.find((l) => l.tag === tag) ?? p.lists[0]
  return (
    <section>
      <Head icon={<Users size={15} />} title="Oft zusammen gespielt" sub="In Decks mit dieser Karte · „× öfter“ = wie viel häufiger als sonst in diesen Farben" />
      <div className="no-scrollbar -mx-1 mb-2 flex gap-1 overflow-x-auto px-1">
        {p.lists.map((l) => (
          <Chip key={l.tag} active={l.tag === current.tag} onClick={() => setTag(l.tag)} className="h-7 text-xs">
            {l.header}
          </Chip>
        ))}
      </div>
      <Carousel itemClassName="w-[34%] sm:w-[128px]" gap="gap-2.5">
        {current.cards.slice(0, 30).map((c, i) => (
          <ListCardTile
            key={c.name}
            card={c}
            index={i}
            stat={
              <>
                {c.inclusion != null && `${c.inclusion} %`}
                {c.lift != null && c.lift >= 1.15 && <span className="ml-1 text-success">{c.lift.toLocaleString('de-DE', { maximumFractionDigits: 1 })}× öfter</span>}
              </>
            }
          />
        ))}
      </Carousel>
    </section>
  )
}

function Combos({ card }: { card: ScryfallCard }) {
  const openCard = useUi((s) => s.openCard)
  const [all, setAll] = useState(false)
  const q = useAsync(() => combosWithCard(card.name, card.color_identity ?? []), [card.oracle_id ?? card.name])
  if (q.error || (q.data && !q.data.length)) return null
  const list = q.data ?? []
  const shown = all ? list : list.slice(0, 6)
  return (
    <section>
      <Head icon={<InfinityIcon size={15} />} title={q.data ? `Combos (${list.length})` : 'Combos'} sub="Die meistgespielten Combos mit dieser Karte auf EDHREC" />
      {!q.data ? (
        <div className="flex items-center gap-2 text-xs text-muted">
          <Spinner className="h-3.5 w-3.5" /> Suche Combos …
        </div>
      ) : (
        <div className="space-y-1.5">
          {shown.map((c) => (
            <div key={c.url} className="flex items-center gap-2 rounded-xl bg-surface-2/70 p-1.5 pr-2 ring-1 ring-line">
              <div className="flex shrink-0 -space-x-4">
                {c.cards.map((n, i) => (
                  <button key={n} type="button" onClick={() => openCard({ name: n, id: c.ids[i] })} title={n} className="w-9 shrink-0 transition hover:z-10 hover:-translate-y-0.5">
                    {c.ids[i] ? <img src={imageById(c.ids[i]!, 'small')} alt={n} loading="lazy" className="card-frame w-full rounded-[4.75%/3.5%] ring-1 ring-black/50" /> : <span className="card-frame block w-full rounded bg-surface-3" />}
                  </button>
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium">{c.cards.join(' + ')}</div>
                <div className="truncate text-[11px] text-muted">
                  {c.results.slice(0, 2).join(' · ')}
                  {c.bracket && <span> · Bracket {c.bracket === 'any' ? 'alle' : c.bracket}</span>}
                </div>
              </div>
              <span className="hidden shrink-0 text-[11px] tabular-nums text-muted sm:block">{formatDecks(c.count)}</span>
              <a href={c.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted hover:text-ink" title="Combo auf EDHREC">
                <ExternalLink size={13} />
              </a>
            </div>
          ))}
          {list.length > 6 && (
            <button type="button" onClick={() => setAll((v) => !v)} className="text-xs text-gold hover:underline">
              {all ? 'Weniger' : `Alle ${list.length} Combos`}
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function Similar({ names }: { names: string[] }) {
  const q = useAsync(() => getCardsByNames(names.slice(0, 12)), [names.join('|')])
  const cards = useMemo(() => q.data?.found ?? [], [q.data])
  if (!cards.length) return null
  return (
    <section>
      <Head icon={<Shapes size={15} />} title="Ähnliche Karten" sub="Laut EDHREC – gute Alternativen" />
      <Carousel itemClassName="w-[30%] sm:w-[112px]" gap="gap-2.5">
        {cards.map((c) => (
          <CardImage key={c.id} detail card={{ name: c.name, id: c.id, image: imageById(c.id), scryfall: c }} />
        ))}
      </Carousel>
    </section>
  )
}

function PricesArticles({ p }: { p: EdhrecCardPage }) {
  return (
    <section className={clsx('grid gap-5', p.prices.length && p.articles.length && 'sm:grid-cols-2')}>
      {p.prices.length > 0 && (
        <div>
          <Head icon={<Store size={15} />} title="Preise bei Händlern" sub="Günstigster Druck laut EDHREC" />
          <div className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2/60 ring-1 ring-line">
            {p.prices.map((x) => (
              <div key={x.vendor} className="flex items-center justify-between px-3 py-1.5 text-sm">
                <span className="text-ink-2">{x.vendor}</span>
                <span className="tabular-nums">{x.currency === '€' ? `${x.price.toFixed(2).replace('.', ',')} €` : `$${x.price.toFixed(2)}`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {p.articles.length > 0 && (
        <div>
          <Head icon={<Newspaper size={15} />} title="Artikel" />
          <div className="space-y-1.5">
            {p.articles.slice(0, 4).map((a) => (
              <a key={a.url} href={a.url.startsWith('http') ? a.url : `https://edhrec.com${a.url}`} target="_blank" rel="noreferrer" className="block rounded-xl bg-surface-2/60 px-3 py-2 ring-1 ring-line transition hover:ring-line-strong">
                <span className="line-clamp-2 text-sm font-medium">{a.title}</span>
                <span className="text-[11px] text-muted">
                  {a.author}
                  {a.date ? ` · ${a.date}` : ''}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
