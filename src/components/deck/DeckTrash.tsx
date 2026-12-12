/**
 * Papierkorb under "Meine Decks": decks deleted in the last 30 days. They stay in the account
 * (deleted documents keep the deck) and can be restored on any device.
 */
import { useState } from 'react'
import { ArchiveRestore, ChevronDown, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/toast'
import { confirmDialog } from '@/components/ui/confirm'
import { useDecks, type Deck } from '@/store/decks'

const when = (ts: number) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '')
const cardCount = (d: Deck) => d.commanders.length + d.cards.reduce((s, c) => s + c.qty, 0)

async function purge(ids: string[]) {
  try {
    const { purgeDecks } = await import('@/lib/cloud/sync')
    await purgeDecks(ids)
  } catch (e) {
    toast.error(e instanceof Error ? e.message : String(e))
  }
}

export function DeckTrash() {
  const trash = useDecks((s) => s.trash)
  const [open, setOpen] = useState(false)
  if (!trash.length) return null

  const restore = (deck: Deck) => {
    useDecks.getState().restoreDeck(deck)
    toast.success(`„${deck.name}“ ist wieder da`)
  }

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
          <ul className="space-y-2">
            {trash.map(({ deck, deletedAt }) => {
              const art = deck.coverArt ?? deck.commanders[0]?.art
              return (
                <li key={deck.id} className="flex items-center gap-3 rounded-xl bg-surface-2 p-2 ring-1 ring-line">
                  {art ? <img src={art} alt="" className="h-10 w-14 shrink-0 rounded-lg object-cover" /> : <div className="h-10 w-14 shrink-0 rounded-lg bg-surface-3" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-ink">{deck.name}</div>
                    <div className="truncate text-xs text-muted">
                      {deck.commanders.map((c) => c.name).join(' & ') || 'Ohne Commander'} · {cardCount(deck)} Karten · gelöscht {when(deletedAt)}
                    </div>
                  </div>
                  <Button size="sm" variant="primary" icon={<ArchiveRestore size={14} />} onClick={() => restore(deck)}>
                    Wiederherstellen
                  </Button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirmDialog({ title: `„${deck.name}“ endgültig löschen?`, text: 'Das Deck lässt sich danach nicht mehr zurückholen.' })) purge([deck.id])
                    }}
                    className="rounded-lg p-2 text-muted transition hover:bg-white/5 hover:text-ink"
                    aria-label="Endgültig löschen"
                    title="Endgültig löschen"
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-muted">
            Gelöschte Decks bleiben 30 Tage hier.{' '}
            {trash.length > 1 && (
              <button
                type="button"
                className="text-muted underline-offset-2 hover:text-ink hover:underline"
                onClick={async () => {
                  if (await confirmDialog({ title: 'Papierkorb leeren?', text: 'Die Decks im Papierkorb lassen sich danach nicht mehr zurückholen.' })) purge(trash.map((t) => t.deck.id))
                }}
              >
                Papierkorb leeren
              </button>
            )}
          </p>
        </div>
      )}
    </section>
  )
}
