/**
 * /sets/:code – set header (icon, dates, counts, franchise, links), related sets,
 * "Commander aus diesem Set" and the full card grid with filters.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { Link, useParams } from 'react-router'
import { ArrowLeft, CalendarDays, Crown, ExternalLink, Layers3, Newspaper, Package, Palette } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Carousel } from '@/components/ui/Carousel'
import { ErrorState } from '@/components/ui/ErrorState'
import { SetIcon } from '@/components/cards/SetIcon'
import { CardTile } from '@/components/cards/CardTile'
import { ExternalLinks } from '@/components/ExternalLinks'
import { CardSearch } from '@/components/search/CardSearch'
import { useAsync } from '@/hooks/useAsync'
import { getSet, getSets, searchCards, type ScryfallSet } from '@/lib/scryfall'
import { franchiseForSet } from '@/lib/franchises'
import { setLinks } from '@/lib/links'
import { useSetArt } from '@/lib/artwork'
import { productImage, useSetProducts, type SetProduct } from '@/lib/setProducts'
import { ProductLayer } from '@/components/illustrations/SetArt'
import { useUi } from '@/store/ui'
import { cardsUrl } from '@/lib/searchQuery'
import { formatDate, isFuture, relativeDays } from '@/lib/dates'
import news from '@/data/news.json'
import { SET_TYPE_LABEL } from './SetsPage'

const CARD_SET_TYPES = new Set(['expansion', 'core', 'commander', 'masters', 'draft_innovation', 'funny', 'eternal', 'box', 'spellbook', 'masterpiece', 'starter'])

export default function SetDetail() {
  const { code = '' } = useParams()
  const lc = code.toLowerCase()
  const setQ = useAsync(() => getSet(lc), [lc])
  const allQ = useAsync(() => getSets(), [])
  const set = setQ.data
  const announced = (news.upcoming as { name: string; code: string; releaseDate: string; description: string; url: string; hasCommanderDecks: boolean }[]).find((u) => u.code === lc)
  const setNews = news.news.filter((n) => (n as { setCode?: string }).setCode?.toLowerCase() === lc)
  const products = useSetProducts(lc) ?? []

  const related = useMemo(() => {
    if (!set || !allQ.data) return { parent: undefined as ScryfallSet | undefined, children: [] as ScryfallSet[], siblings: [] as ScryfallSet[] }
    const parent = set.parent_set_code ? allQ.data.find((s) => s.code === set.parent_set_code) : undefined
    const children = allQ.data.filter((s) => s.parent_set_code === set.code)
    const siblings = parent ? allQ.data.filter((s) => s.parent_set_code === parent.code && s.code !== set.code) : []
    return { parent, children, siblings }
  }, [set, allQ.data])

  // commanders from this set and its card-bearing child/parent sets (e.g. the precon set of an expansion)
  const commanderCodes = useMemo(() => {
    if (!set) return []
    const codes = new Set([set.code])
    for (const s of [...related.children, ...(related.parent ? [related.parent] : []), ...related.siblings]) if (CARD_SET_TYPES.has(s.set_type)) codes.add(s.code)
    return [...codes]
  }, [set, related])
  const commanders = useAsync(
    () => searchCards(`(${commanderCodes.map((c) => `e:${c}`).join(' or ')}) is:commander game:paper`, { order: 'edhrec' }),
    [commanderCodes.join(',')],
    commanderCodes.length > 0,
  )

  if (setQ.error && !set) {
    if (announced)
      return (
        <Page>
          <BackLink />
          <Header
            icon={<Layers3 size={40} className="text-gold" />}
            title={announced.name}
            eyebrow="Angekündigt"
            meta={[
              <Meta key="d" icon={<CalendarDays size={14} />}>
                {formatDate(announced.releaseDate, 'long')} · <span className="text-gold-2">{relativeDays(announced.releaseDate)}</span>
              </Meta>,
            ]}
          >
            <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ink-2">{announced.description}</p>
            <a href={announced.url} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm text-gold hover:underline">
              Offizielle Ankündigung <ExternalLink size={13} />
            </a>
          </Header>
          <p className="text-sm text-muted">Für dieses Set gibt es bei Scryfall noch keine Karten.</p>
        </Page>
      )
    return (
      <Page>
        <BackLink />
        <ErrorState error={setQ.error} onRetry={setQ.reload} />
      </Page>
    )
  }

  if (!set)
    return (
      <Page>
        <BackLink />
        <div className="skeleton mb-8 h-44 rounded-3xl" />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
          ))}
        </div>
      </Page>
    )

  const f = franchiseForSet(set.code, set.parent_set_code)
  const future = isFuture(set.released_at)
  const relatedSets = [...(related.parent ? [related.parent] : []), ...related.children, ...related.siblings].filter((s) => !s.digital)
  // the set's commander precon product (the set itself, or e.g. TLA → TLE/TLC)
  const preconSet = set.set_type === 'commander' ? set : [...related.children, ...related.siblings].find((s) => s.set_type === 'commander')

  return (
    <Page>
      <BackLink />
      <Header
        icon={<SetIcon code={set.code} src={set.icon_svg_uri} rarity={future ? 'rare' : 'mythic'} size={64} title={set.name} />}
        title={set.name}
        artCode={set.card_count > 0 ? set.code : undefined}
        product={products[0]}
        eyebrow={SET_TYPE_LABEL[set.set_type] ?? set.set_type}
        bgIcon={<SetIcon code={set.code} src={set.icon_svg_uri} rarity="common" size={260} />}
        meta={[
          <Meta key="code">
            <span className="font-mono uppercase">{set.code}</span>
          </Meta>,
          <Meta key="d" icon={<CalendarDays size={14} />}>
            {formatDate(set.released_at, 'long')}
            {future && set.released_at && <span className="text-gold-2"> · {relativeDays(set.released_at)}</span>}
          </Meta>,
          <Meta key="n" icon={<Layers3 size={14} />}>
            {set.card_count} Karten{future ? ' bisher gespoilert' : ''}
          </Meta>,
          ...(f
            ? [
                <Link key="f" to={cardsUrl({ franchise: f.id })} className="flex items-center gap-1.5 rounded-full bg-gold/12 px-2.5 py-1 text-xs text-gold-2 ring-1 ring-gold/30 hover:bg-gold/20">
                  <SetIcon code={f.icon} rarity="rare" size={13} /> {f.name}
                </Link>,
              ]
            : []),
        ]}
      >
        {announced?.description && <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ink-2">{announced.description}</p>}
        {preconSet && (
          <Link
            to={`/precons?set=${preconSet.code}`}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-gold/15 px-3.5 text-sm font-medium text-gold-2 ring-1 ring-gold/35 transition hover:bg-gold/25"
          >
            <Package size={16} /> Precons aus diesem Set <span className="text-xs font-normal text-gold-2/70 max-sm:hidden">{preconSet.name}</span>
          </Link>
        )}
        <ExternalLinks links={setLinks(set.code, set.name)} compact className="mt-4" />
      </Header>

      {relatedSets.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-8 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          {relatedSets.map((s) => (
            <Link key={s.code} to={`/sets/${s.code}`} className="flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface-2 px-3 text-sm text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong">
              <SetIcon code={s.code} src={s.icon_svg_uri} rarity="common" size={16} />
              <span className="max-w-[14rem] truncate">{s.name}</span>
              <span className="text-xs text-muted">{s.card_count}</span>
            </Link>
          ))}
        </div>
      )}

      {products.length > 0 && <ProductStrip products={products} />}

      {setNews.length > 0 && (
        <div className="mb-8 grid gap-2 md:grid-cols-2">
          {setNews.slice(0, 4).map((n) => (
            <a key={n.id} href={n.url} target="_blank" rel="noreferrer" className="group flex gap-3 rounded-2xl border border-line bg-surface p-3 transition hover:border-line-strong">
              <Newspaper size={18} className="mt-0.5 shrink-0 text-gold" />
              <div className="min-w-0">
                <div className="text-sm font-medium group-hover:text-gold-2">{n.title}</div>
                <div className="mt-0.5 line-clamp-2 text-xs text-muted">{n.summary}</div>
              </div>
            </a>
          ))}
        </div>
      )}

      {(commanders.data?.data.length ?? 0) > 0 && (
        <section className="mb-10">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <Crown size={18} className="text-gold" /> Commander aus diesem Set
              <span className="text-sm font-normal text-muted">{commanders.data!.total_cards}</span>
            </h2>
            <Link to={cardsUrl({ sets: commanderCodes, isCommander: true })} className="text-sm text-gold hover:underline">
              Alle ansehen
            </Link>
          </div>
          <Carousel itemClassName="w-[38%] sm:w-[180px]">
            {commanders.data!.data.slice(0, 24).map((c, i) => (
              <CardTile
                favArt={false}
                key={c.id}
                card={c}
                index={i}
                sub={
                  <Link to={`/discover?commander=${encodeURIComponent(c.name)}`} className="text-gold hover:underline">
                    Decks ansehen
                  </Link>
                }
              />
            ))}
          </Carousel>
        </section>
      )}

      <h2 className="mb-4 text-lg font-semibold tracking-tight">Alle Karten</h2>
      {set.card_count === 0 ? (
        <p className="text-sm text-muted">Noch keine Karten bei Scryfall.</p>
      ) : (
        <CardSearch key={set.code} initialFilters={{ sets: [set.code], order: 'set', dir: 'asc', unique: 'prints' }} />
      )}
    </Page>
  )
}

function BackLink() {
  return (
    <Link to="/sets" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-ink">
      <ArrowLeft size={15} /> Alle Sets
    </Link>
  )
}

function Header({ icon, bgIcon, title, eyebrow, meta, children, artCode, product }: { icon: ReactNode; bgIcon?: ReactNode; title: string; eyebrow?: string; meta: ReactNode[]; children?: ReactNode; artCode?: string; product?: SetProduct }) {
  const art = useSetArt(artCode, !!artCode)
  const openCard = useUi((s) => s.openCard)
  const [loaded, setLoaded] = useState(false)
  return (
    <header className={clsx('relative mb-6 overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-surface-2 via-surface to-bg p-5 md:p-8', art && 'max-md:pt-36 md:min-h-[300px]')}>
      {art && (
        <>
          <img
            src={art.art}
            alt=""
            onLoad={() => setLoaded(true)}
            className={clsx('absolute inset-0 h-full w-full object-cover object-[center_30%] transition-opacity duration-700 max-md:h-64 md:left-[30%] md:w-[70%]', loaded ? 'opacity-100' : 'opacity-0')}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/90 to-transparent max-md:top-0 max-md:h-64 md:bg-gradient-to-r md:from-surface md:from-[30%] md:via-surface/80 md:via-[50%] md:to-surface/10" />
          <div className="absolute inset-x-0 bottom-0 top-64 bg-surface md:hidden" />
          {product && <ProductLayer product={product} className="right-4 top-12 h-48 max-w-[45%] md:bottom-8 md:right-10 md:top-14 md:h-auto md:max-w-[28%]" />}
          <button
            type="button"
            onClick={() => openCard({ name: art.name, id: art.id })}
            className="absolute right-3 top-3 z-10 flex max-w-[60%] items-center gap-1.5 truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] text-white/80 ring-1 ring-white/10 backdrop-blur transition hover:text-white"
            title={art.artist ? `Illustration: ${art.artist}` : undefined}
          >
            <Palette size={12} className="shrink-0" /> <span className="truncate">{art.name}</span>
          </button>
        </>
      )}
      {bgIcon && !art && <div className="pointer-events-none absolute -right-10 -top-10 opacity-[0.06]">{bgIcon}</div>}
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className={clsx('grid h-24 w-24 shrink-0 place-items-center rounded-2xl ring-1', art ? 'bg-black/45 ring-white/15 backdrop-blur-md' : 'bg-surface-3/70 ring-line')}>{icon}</div>
        <div className="min-w-0">
          {eyebrow && <div className="mb-1 text-sm font-medium text-gold">{eyebrow}</div>}
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight drop-shadow md:text-4xl">{title}</h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">{meta}</div>
        </div>
      </div>
      <div className="relative">{children}</div>
    </header>
  )
}

function Meta({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink-2 ring-1 ring-line">
      {icon}
      {children}
    </span>
  )
}

/** All sealed products of the set – display, collector display, bundle, boosters, commander decks … */
function ProductStrip({ products }: { products: SetProduct[] }) {
  const [broken, setBroken] = useState<Set<number>>(() => new Set())
  const shown = products.filter((p) => !broken.has(p.id))
  if (!shown.length) return null
  return (
    <section className="mb-8">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold tracking-tight">
        <Package size={18} className="text-gold" /> Produkte
        <span className="text-sm font-normal text-muted">{shown.length}</span>
      </h2>
      <Carousel itemClassName="w-[40%] sm:w-[180px]">
        {shown.map((p) => (
          <figure key={p.id} className="m-0 flex h-full flex-col gap-2 rounded-2xl border border-line bg-surface p-3" title={p.name}>
            <div className="grid aspect-square place-items-center rounded-xl bg-[radial-gradient(circle_at_50%_40%,rgb(var(--acc-rgb)/.12),transparent_70%)]">
              <img
                src={productImage(p)}
                alt={p.name}
                loading="lazy"
                decoding="async"
                onError={() => setBroken((b) => new Set(b).add(p.id))}
                className="max-h-full max-w-full object-contain drop-shadow-[0_8px_14px_rgba(0,0,0,.6)]"
              />
            </div>
            <figcaption className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wide text-gold-2/80">{p.kind}</div>
              <div className="line-clamp-2 text-xs leading-snug text-ink-2">{p.name}</div>
            </figcaption>
          </figure>
        ))}
      </Carousel>
    </section>
  )
}
