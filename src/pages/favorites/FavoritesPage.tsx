/**
 * /favorites – everything you starred: cards marked with ♥ (card page) and favourite printings (★).
 */
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowLeft, Heart, Star, X } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { EmptyState, SearchInput, Segmented } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { confirmDialog } from '@/components/ui/confirm'
import { FavoritesManager } from '@/components/deck/FavoritesManager'
import { useFavorites } from '@/store/favorites'
import { usePrints } from '@/store/prints'

type Tab = 'cards' | 'prints'

export default function FavoritesPage() {
  const cards = useFavorites((s) => s.cards)
  const printCount = usePrints((s) => Object.values(s.favs).reduce((n, l) => n + l.length, 0))
  const [params, setParams] = useSearchParams()
  const cardList = Object.values(cards)
  const tab = (params.get('tab') as Tab) || (cardList.length || !printCount ? 'cards' : 'prints')

  return (
    <Page>
      <Link to="/decks" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <ArrowLeft size={15} /> Decks
      </Link>
      <PageTitle
        eyebrow="Deckbuilder"
        title="Favoriten"
        subtitle="Karten, die du dir mit ♥ gemerkt hast, und deine Lieblingsversionen (★), die beim Hinzufügen und Importieren automatisch verwendet werden."
        action={tab === 'cards' ? <ArtModeMenu align="right" /> : undefined}
      />
      <Segmented
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        layoutId="fav-tab"
        className="mb-5"
        options={[
          { value: 'cards', label: <span>Gemerkte Karten <span className="text-muted">· {cardList.length}</span></span>, icon: <Heart size={15} /> },
          { value: 'prints', label: <span>Lieblingsversionen <span className="text-muted">· {printCount}</span></span>, icon: <Star size={15} /> },
        ]}
      />
      {tab === 'cards' ? <SavedCards /> : <FavoritesManager />}
    </Page>
  )
}

function SavedCards() {
  const cards = useFavorites((s) => s.cards)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'new' | 'name'>('new')
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase()
    return Object.values(cards)
      .filter((c) => !ql || c.name.toLowerCase().includes(ql))
      .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : b.addedAt - a.addedAt))
  }, [cards, q, sort])

  if (!Object.keys(cards).length)
    return (
      <EmptyState
        icon={<Heart size={28} />}
        title="Noch keine gemerkten Karten"
        text="Öffne eine Karte und tippe auf ♥ – sie landet hier, damit du sie später schnell wiederfindest."
      />
    )

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Karte suchen …" wrapperClassName="w-full sm:w-72" />
        <select value={sort} onChange={(e) => setSort(e.target.value as 'new' | 'name')} className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-line outline-none" aria-label="Sortierung">
          <option value="new">Zuletzt gemerkt</option>
          <option value="name">Name</option>
        </select>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 md:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] md:gap-4">
        {list.map((c) => (
          <div key={c.name} className="relative">
            <CardImage card={{ name: c.name, image: c.image, id: c.id }} detail showName />
            <button
              type="button"
              aria-label={`${c.name} aus den Favoriten entfernen`}
              title="Aus den Favoriten entfernen"
              onClick={async () => {
                if (await confirmDialog({ title: `${c.name} entfernen?`, text: 'Die Karte wird aus deinen gemerkten Karten entfernt.', confirmLabel: 'Entfernen', image: c.image }))
                  useFavorites.getState().toggle(c)
              }}
              className="absolute left-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full bg-black/70 text-[#ff6b8b] ring-1 ring-white/15 backdrop-blur transition hover:bg-black/90"
            >
              <Heart size={15} className="fill-current" />
              <X size={10} className="absolute bottom-1 right-1 text-white/80" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
