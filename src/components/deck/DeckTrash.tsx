/**
 * Recycle bin under "Meine Decks": decks deleted on this device or on another one, plus decks that
 * can be recovered from the cloud (deleted decks whose content is still there, shared snapshots).
 */
import { useState } from 'react'
import { ArchiveRestore, ChevronDown, CloudDownload, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/toast'
import { confirmDialog } from '@/components/ui/confirm'
import { useDecks, type Deck } from '@/store/decks'
import { useHasAccount } from '@/lib/account/gate'
import type { RecoverableDeck } from '@/lib/cloud/sync'

const when = (ts: number) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '')
const cardCount = (d: Deck) => d.commanders.length + d.cards.reduce((s, c) => s + c.qty, 0)

function Row({ deck, note, onRestore, onPurge }: { deck: Deck; note: string; onRestore: () => void; onPurge?: () => void }) {
  const art = deck.coverArt ?? deck.commanders[0]?.art
  return (
    <li className="flex items-center gap-3 rounded-xl bg-surface-2 p-2 ring-1 ring-line">
      {art ? <img src={art} alt="" className="h-10 w-14 shrink-0 rounded-lg object-cover" /> : <div className="h-10 w-14 shrink-0 rounded-lg bg-surface-3" />}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-ink">{deck.name}</div>
        <div className="truncate text-xs text-muted">
          {deck.commanders.map((c) => c.name).join(' & ') || 'Ohne Commander'} · {cardCount(deck)} Karten · {note}
        </div>
      </div>
      <Button size="sm" variant="primary" icon={<ArchiveRestore size={14} />} onClick={onRestore}>
        Wiederherstellen
      </Button>
      {onPurge && (
        <button type="button" onClick={onPurge} className="rounded-lg p-2 text-muted transition hover:bg-white/5 hover:text-ink" aria-label="Endgültig entfernen" title="Endgültig entfernen">
          <Trash2 size={15} />
        </button>
      )}
    </li>
  )
}

export function DeckTrash() {
  const trash = useDecks((s) => s.trash)
  const signedIn = useHasAccount()
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<RecoverableDeck[] | null>(null)
  const [busy, setBusy] = useState(false)
  const { restoreDeck, purgeTrash } = useDecks.getState()

  const restore = (deck: Deck) => {
    restoreDeck(deck)
    setFound((l) => l?.filter((r) => r.deck.id !== deck.id) ?? null)
    toast.success(`„${deck.name}“ ist wieder da`)
  }

  const search = async () => {
    setBusy(true)
    try {
      const { listRecoverableDecks } = await import('@/lib/cloud/sync')
      const inTrash = new Set(useDecks.getState().trash.map((t) => t.deck.id))
      setFound((await listRecoverableDecks()).filter((r) => !inTrash.has(r.deck.id)))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!signedIn && !trash.length) return null

  return (
    <section className="mt-8 rounded-2xl bg-surface p-3 ring-1 ring-line md:p-4">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left">
        <Trash2 size={16} className="text-muted" />
        <span className="flex-1 font-medium">
          Papierkorb <span className="text-muted">· {trash.length}</span>
        </span>
        <ChevronDown size={16} className={`text-muted transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          {trash.length ? (
            <ul className="space-y-2">
              {trash.map((t) => (
                <Row
                  key={t.deck.id}
                  deck={t.deck}
                  note={`${t.where === 'here' ? 'gelöscht' : 'auf anderem Gerät gelöscht'} ${when(t.deletedAt)}`}
                  onRestore={() => restore(t.deck)}
                  onPurge={() => purgeTrash(t.deck.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Gelöschte Decks landen hier und lassen sich 30 Tage lang zurückholen.</p>
          )}
          {trash.length > 1 && (
            <button
              type="button"
              className="text-xs text-muted hover:text-ink hover:underline"
              onClick={async () => {
                if (await confirmDialog({ title: 'Papierkorb leeren?', text: 'Die Decks im Papierkorb lassen sich danach nicht mehr zurückholen.' })) purgeTrash()
              }}
            >
              Papierkorb leeren
            </button>
          )}
          {signedIn && (
            <div className="border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" icon={<CloudDownload size={14} />} loading={busy} onClick={search}>
                  In der Cloud nach gelöschten Decks suchen
                </Button>
                <span className="text-xs text-muted">Findet gelöschte Decks, deren Inhalt noch gespeichert ist, und geteilte Decks, die in deinem Konto fehlen.</span>
              </div>
              {found && (
                <ul className="mt-3 space-y-2">
                  {found.length ? (
                    found.map((r) => (
                      <Row key={r.deck.id} deck={r.deck} note={r.source === 'shared' ? `geteilte Fassung vom ${when(r.at)}` : `in der Cloud gelöscht ${when(r.at)}`} onRestore={() => restore(r.deck)} />
                    ))
                  ) : (
                    <li className="text-sm text-muted">Nichts gefunden, was sich wiederherstellen lässt.</li>
                  )}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
