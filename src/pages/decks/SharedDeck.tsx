/**
 * /s/:id – a deck someone shared by link. Readable without an account; "In meine Decks" copies it
 * (with the exact printings) into the local deck list.
 */
import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Copy, Layers, Printer } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { EmptyState, Spinner } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { ColorPips } from '@/components/cards/ColorPips'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { useDecks, type Deck } from '@/store/decks'
import { uid } from '@/lib/id'
import { firebaseConfigured } from '@/lib/cloud/firebase'
import { getSharedDeck } from '@/lib/cloud/sync'
import { groupCards } from '@/components/deck/grouping'

export default function SharedDeckPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const shared = useAsync(() => getSharedDeck(id), [id], firebaseConfigured)
  const createDeck = useDecks((s) => s.createDeck)
  const d = shared.data?.deck
  const groups = useMemo(() => (d ? groupCards(d.cards, 'type') : []), [d])

  const copy = (then: 'open' | 'print') => {
    if (!d) return
    const { id: _old, shareId: _s, createdAt: _c, updatedAt: _u, ...rest } = d
    void _old
    void _s
    void _c
    void _u
    const deck: Deck = createDeck({ ...rest, name: d.name, source: d.source, sourceUrl: location.href, tags: [...new Set([...(d.tags ?? []), 'Geteilt'])], id: uid('d') } as Partial<Deck>)
    toast.success(`„${deck.name}“ gespeichert`)
    navigate(then === 'print' ? `/decks/${deck.id}/print` : `/decks/${deck.id}`)
  }

  if (!firebaseConfigured) return <Page><EmptyState icon={<Layers size={26} />} title="Geteilte Decks sind hier nicht verfügbar" text="Diese Installation ist nicht mit der Cloud verbunden." className="mt-10" /></Page>
  if (shared.loading)
    return (
      <Page>
        <div className="grid min-h-[40dvh] place-items-center">
          <Spinner />
        </div>
      </Page>
    )
  if (!shared.data || !d)
    return (
      <Page>
        <EmptyState
          icon={<Layers size={26} />}
          title="Deck nicht gefunden"
          text={shared.error ? `Fehler: ${shared.error.message}` : 'Der Link ist ungültig oder das Deck wird nicht mehr geteilt.'}
          action={<Link to="/decks"><Button variant="primary">Zu meinen Decks</Button></Link>}
          className="mt-10"
        />
      </Page>
    )

  const s = shared.data
  return (
    <Page>
      <header className="relative -mx-4 mb-6 overflow-hidden px-4 pb-6 pt-4 md:-mx-6 md:px-6">
        {s.coverArt && <img src={s.coverArt} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-2xl" />}
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end">
          <div className="flex gap-2">
            {d.commanders.map((c) => (
              <div key={c.id} className="w-36 md:w-44">
                <CardImage detail favArt={false} card={{ name: c.name, id: c.id, image: c.image, backImage: c.backImage, typeLine: c.typeLine }} />
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-wider text-gold">Geteiltes Deck</div>
            <h1 className="mt-1 text-2xl font-bold md:text-3xl">{s.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
              <span className="flex items-center gap-1.5">
                {s.ownerPhoto && <img src={s.ownerPhoto} alt="" referrerPolicy="no-referrer" className="h-5 w-5 rounded-full" />}
                von {s.ownerName}
              </span>
              <ColorPips colors={s.colors} size={15} />
              <span>{s.cardCount} Karten</span>
              <span className="text-muted">aktualisiert {new Date(s.updatedAt).toLocaleDateString('de-DE')}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="primary" icon={<Copy size={16} />} onClick={() => copy('open')}>
                In meine Decks
              </Button>
              <Button icon={<Printer size={16} />} onClick={() => copy('print')}>
                Kopieren & drucken
              </Button>
            </div>
          </div>
        </div>
      </header>

      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.key}>
            <h2 className="mb-2 text-sm font-semibold text-ink-2">
              {g.label} <span className="text-muted">({g.count})</span>
            </h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
              {g.cards.map((c) => (
                <div key={c.id} className="relative">
                  <CardImage detail favArt={false} card={{ name: c.name, id: c.id, image: c.image, backImage: c.backImage, typeLine: c.typeLine }} />
                  {c.qty > 1 && <span className="absolute left-1.5 top-1.5 rounded-full bg-black/80 px-1.5 text-xs font-bold text-ink ring-1 ring-white/15">×{c.qty}</span>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Page>
  )
}
