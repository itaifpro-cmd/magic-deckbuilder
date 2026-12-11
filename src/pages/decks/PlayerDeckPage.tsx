/**
 * /deck/edhrec/:hash – one real player deck from EDHREC (through the deck proxy) in the read-only
 * deck view. Opened in a new tab from "Echte Decks von Spielern" on the commander page.
 * "In meine Decks", "Drucken" and "Testspiel" save a copy first (once – later clicks reuse it).
 */
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { AlertTriangle, Copy, ExternalLink, Flame, Layers, Printer, Swords } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { EmptyState, Spinner } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { DeckView } from '@/components/deck/DeckView'
import { useAsync } from '@/hooks/useAsync'
import { bracketInfo } from '@/lib/bracket'
import { edhrecPreviewUrl, getPlayerDeckPreview, parsePlayerDeckMeta, playerDecksInApp } from '@/lib/playerDecks'
import { useDecks, type Deck } from '@/store/decks'

export default function PlayerDeckPage() {
  const { hash = '' } = useParams()
  const [params] = useSearchParams()
  const meta = parsePlayerDeckMeta(params)
  const navigate = useNavigate()
  const q = useAsync(() => getPlayerDeckPreview(hash, meta), [hash], playerDecksInApp)
  const [savedId, setSavedId] = useState<string>()
  const edhrec = edhrecPreviewUrl(hash)

  if (!playerDecksInApp)
    return (
      <Page>
        <EmptyState icon={<Layers size={26} />} title="Spieler-Decks sind hier nicht verfügbar" text="Diese Installation hat keinen Deck-Proxy eingerichtet." action={<a href={edhrec} target="_blank" rel="noopener noreferrer"><Button variant="primary" iconRight={<ExternalLink size={15} />}>Auf EDHREC öffnen</Button></a>} className="mt-10" />
      </Page>
    )
  if (q.error)
    return (
      <Page>
        <EmptyState
          icon={<Layers size={26} />}
          title="Deck konnte nicht geladen werden"
          text={q.error.message}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" onClick={q.reload}>
                Nochmal versuchen
              </Button>
              <a href={edhrec} target="_blank" rel="noopener noreferrer">
                <Button iconRight={<ExternalLink size={15} />}>Auf EDHREC öffnen</Button>
              </a>
            </div>
          }
          className="mt-10"
        />
      </Page>
    )
  if (!q.data)
    return (
      <Page>
        <div className="grid min-h-[50dvh] place-items-center">
          <div className="flex flex-col items-center gap-3 text-sm text-muted">
            <Spinner />
            Lade Deck und Kartenbilder …
          </div>
        </div>
      </Page>
    )

  const { deck, notFound, sourceUrl } = q.data

  /** saves a copy once and returns its id */
  const save = (): string => {
    const existing = savedId && useDecks.getState().decks.find((d) => d.id === savedId)
    if (existing) return existing.id
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = deck
    void _id
    void _c
    void _u
    const copy: Deck = useDecks.getState().createDeck(structuredClone(rest))
    setSavedId(copy.id)
    toast.success(`„${copy.name}“ in deinen Decks gespeichert`)
    return copy.id
  }

  return (
    <Page>
      <DeckView
        deck={deck}
        kicker="Spieler-Deck · EDHREC"
        chips={
          <>
            {meta.bracket && (
              <span className="rounded-full bg-white/5 px-3 py-1 text-ink-2 ring-1 ring-line" title="Bracket, das der Spieler selbst angegeben hat">
                Spieler: B{meta.bracket} · {bracketInfo(meta.bracket).name}
              </span>
            )}
            {meta.salt != null && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-3 py-1 text-ink-2 ring-1 ring-line" title="Salt-Summe aller Karten laut EDHREC (wie sehr Gegner sie hassen)">
                <Flame size={13} className="text-[#ff9b5a]" /> Salt {meta.salt}
              </span>
            )}
            {meta.date && <span className="px-1 text-xs text-muted">gespeichert am {new Date(meta.date).toLocaleDateString('de-DE')}</span>}
            {meta.tags.map((t) => (
              <span key={t} className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-ink-2 ring-1 ring-line">
                {t}
              </span>
            ))}
          </>
        }
        actions={
          <>
            <Button variant="primary" icon={<Copy size={16} />} onClick={() => navigate(`/decks/${save()}`)}>
              In meine Decks
            </Button>
            <Button icon={<Printer size={16} />} onClick={() => navigate(`/decks/${save()}/print`)}>
              Drucken
            </Button>
            <Button icon={<Swords size={16} />} onClick={() => navigate(`/play?deck=${save()}`)}>
              Testspiel
            </Button>
            {sourceUrl && (
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm text-muted hover:text-ink" title="Originalliste des Spielers">
                Original <ExternalLink size={13} />
              </a>
            )}
            <a href={edhrec} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm text-muted hover:text-ink">
              EDHREC <ExternalLink size={13} />
            </a>
          </>
        }
        notice={
          notFound.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-gold/5 p-3 text-sm ring-1 ring-gold/25">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-gold" />
              <span>
                {notFound.length} Karte{notFound.length > 1 ? 'n' : ''} nicht gefunden: <span className="text-muted">{notFound.join(', ')}</span>
              </span>
            </div>
          )
        }
      >
        {meta.commanderSlug && (
          <p className="pt-4 text-center text-xs text-muted">
            <Link to={`/commander/${encodeURIComponent(meta.commanderSlug)}`} className="text-gold hover:underline">
              Weitere Decks dieses Commanders
            </Link>
          </p>
        )}
      </DeckView>
    </Page>
  )
}
