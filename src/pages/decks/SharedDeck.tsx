/**
 * /s/:id – a deck someone shared by link, in the read-only deck view. Readable without an account;
 * "In meine Decks" copies it (with the exact printings) into the local deck list.
 */
import { Link, useNavigate, useParams } from 'react-router'
import { Copy, Layers, Printer } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { EmptyState, Spinner } from '@/components/ui/controls'
import { DeckView } from '@/components/deck/DeckView'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { useDecks, type Deck } from '@/store/decks'
import { uid } from '@/lib/id'
import { firebaseConfigured } from '@/lib/cloud/firebase'
import { getSharedDeck } from '@/lib/cloud/sync'

export default function SharedDeckPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const shared = useAsync(() => getSharedDeck(id), [id], firebaseConfigured)
  const createDeck = useDecks((s) => s.createDeck)
  const d = shared.data?.deck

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
      <DeckView
        deck={d}
        kicker="Geteiltes Deck"
        chips={
          <span className="flex items-center gap-1.5 px-1 text-xs text-muted">
            {s.ownerPhoto && <img src={s.ownerPhoto} alt="" referrerPolicy="no-referrer" className="h-5 w-5 rounded-full" />}
            von {s.ownerName} · aktualisiert {new Date(s.updatedAt).toLocaleDateString('de-DE')}
          </span>
        }
        actions={
          <>
            <Button variant="primary" icon={<Copy size={16} />} onClick={() => copy('open')}>
              In meine Decks
            </Button>
            <Button icon={<Printer size={16} />} onClick={() => copy('print')}>
              Kopieren & drucken
            </Button>
          </>
        }
      />
    </Page>
  )
}
