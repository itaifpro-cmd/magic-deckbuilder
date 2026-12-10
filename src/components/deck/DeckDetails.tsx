/**
 * Deck details below the editor grid: tags, notes, description, source + external links.
 */
import { useEffect, useState } from 'react'
import { ExternalLink as ExtIcon, NotebookPen, Tag, X } from 'lucide-react'
import { ExternalLinks } from '@/components/ExternalLinks'
import { deckLinks } from '@/lib/links'
import { useDecks, type Deck } from '@/store/decks'

const SUGGESTED = ['Casual', 'Fokussiert', 'cEDH', 'Budget', 'Precon', 'Upgrade', 'Proxy', 'Thema', 'In Arbeit']

export function DeckDetails({ deck }: { deck: Deck }) {
  const updateDeck = useDecks((s) => s.updateDeck)
  const [notes, setNotes] = useState(deck.notes ?? '')
  const [tagInput, setTagInput] = useState('')
  useEffect(() => setNotes(deck.notes ?? ''), [deck.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // debounce notes into the store
  useEffect(() => {
    if (notes === (deck.notes ?? '')) return
    const t = setTimeout(() => updateDeck(deck.id, { notes }), 500)
    return () => clearTimeout(t)
  }, [notes]) // eslint-disable-line react-hooks/exhaustive-deps

  const addTag = (t: string) => {
    const tag = t.trim().replace(/^#/, '')
    if (!tag || deck.tags.includes(tag)) return
    updateDeck(deck.id, { tags: [...deck.tags, tag] })
  }
  const removeTag = (t: string) => updateDeck(deck.id, { tags: deck.tags.filter((x) => x !== t) })

  return (
    <section className="mt-10 grid gap-4 border-t border-line pt-6 lg:grid-cols-2">
      <div className="space-y-4">
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Tag size={15} className="text-gold" /> Tags
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {deck.tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-xs text-gold-2 ring-1 ring-gold/30">
                {t}
                <button type="button" onClick={() => removeTag(t)} aria-label={`${t} entfernen`} className="text-gold-2/70 hover:text-gold-2">
                  <X size={12} />
                </button>
              </span>
            ))}
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault()
                  addTag(tagInput)
                  setTagInput('')
                }
              }}
              onBlur={() => {
                addTag(tagInput)
                setTagInput('')
              }}
              placeholder="Tag hinzufügen …"
              className="h-7 w-36 rounded-full bg-surface-2 px-3 text-xs ring-1 ring-line outline-none focus:ring-gold/50"
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {SUGGESTED.filter((s) => !deck.tags.includes(s)).map((s) => (
              <button key={s} type="button" onClick={() => addTag(s)} className="rounded-full px-2 py-0.5 text-[11px] text-muted ring-1 ring-line hover:text-ink">
                + {s}
              </button>
            ))}
          </div>
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <NotebookPen size={15} className="text-gold" /> Notizen
          </h3>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (deck.notes ?? '') && updateDeck(deck.id, { notes })}
            placeholder="Strategie, Mulligan-Regeln, geplante Upgrades …"
            className="h-32 w-full resize-y rounded-xl bg-surface-2 p-3 text-sm ring-1 ring-line outline-none focus:ring-gold/50"
          />
          {deck.description && <p className="mt-2 text-xs text-muted">{deck.description}</p>}
        </div>
      </div>
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <ExtIcon size={15} className="text-gold" /> Quelle & weiterführende Seiten
        </h3>
        <ExternalLinks links={deckLinks(deck)} />
      </div>
    </section>
  )
}
