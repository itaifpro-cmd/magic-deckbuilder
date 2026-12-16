/**
 * Tokens board of the deck editor: the tokens the cards make (kept in sync automatically) and the
 * player's own tokens. Every token is a normal deck entry – versions, favourite prints and own
 * artworks work exactly like for cards.
 */
import { clsx } from 'clsx'
import { Eye, Plus, Sparkles, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState, Spinner } from '@/components/ui/controls'
import { DeckCardTile } from './DeckCardTile'
import { useDecks, type Deck, type DeckCard } from '@/store/decks'
import type { DeckTokensState } from './useDeckTokens'

/** Card search scope for adding own tokens (tokens and emblems). */
export const TOKEN_SEARCH_SCOPE = { query: '(t:token or t:emblem)', label: 'Alle Token & Embleme', placeholder: 'Token suchen, z. B. Treasure, Soldier …' }

const byName = (a: DeckCard, b: DeckCard) => a.name.localeCompare(b.name) || a.typeLine.localeCompare(b.typeLine)

export function TokenBoard({ deck, info, size, onSearch }: { deck: Deck; info: DeckTokensState; size: number; onSearch: () => void }) {
  const tokens = deck.tokens ?? []
  const auto = tokens.filter((t) => t.auto).sort(byName)
  const own = tokens.filter((t) => !t.auto).sort(byName)
  const hidden = deck.hiddenTokens?.length ?? 0
  const sourcesOf = (t: DeckCard) => (t.oracleId ? info.sources?.get(t.oracleId) : undefined)

  return (
    <div className="space-y-7" style={{ ['--card-w' as string]: `${size}px` }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white/[.03] px-3.5 py-2.5 text-sm text-ink-2 ring-1 ring-line">
        <Wand2 size={16} className="shrink-0 text-gold" />
        <span className="min-w-0 flex-1">
          Token, die deine Karten erzeugen, kommen und gehen automatisch mit den Karten. Eigene Token bleiben, bis du sie entfernst.
        </span>
        {info.loading && (
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Spinner className="h-3.5 w-3.5" /> Token werden abgeglichen …
          </span>
        )}
        {info.error && !info.loading && <span className="text-xs text-gold-2">Token konnten gerade nicht geladen werden</span>}
        {hidden > 0 && (
          <button
            type="button"
            onClick={() => useDecks.getState().unhideTokens(deck.id)}
            className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1 text-xs ring-1 ring-line hover:bg-white/8"
            title="Automatische Token, die du entfernt hast, wieder hinzufügen"
          >
            <Eye size={13} /> {hidden} ausgeblendet – wieder anzeigen
          </button>
        )}
        <Button size="sm" icon={<Plus size={15} />} onClick={onSearch}>
          Eigene Token
        </Button>
      </div>

      {tokens.length === 0 && !info.loading ? (
        <EmptyState
          icon={<Sparkles size={26} />}
          title="Keine Token"
          text="Keine Karte im Deck erzeugt Token. Eigene Token, Embleme & Co. kannst du über die Suche hinzufügen."
          action={
            <Button variant="primary" icon={<Plus size={16} />} onClick={onSearch}>
              Token suchen
            </Button>
          }
        />
      ) : (
        <>
          <TokenSection title="Von deinen Karten erzeugt" cards={auto} deckId={deck.id} sourcesOf={sourcesOf} />
          <TokenSection title="Eigene Token" cards={own} deckId={deck.id} sourcesOf={sourcesOf} own />
        </>
      )}
    </div>
  )
}

function TokenSection({ title, cards, deckId, sourcesOf, own }: { title: string; cards: DeckCard[]; deckId: string; sourcesOf: (t: DeckCard) => string[] | undefined; own?: boolean }) {
  if (!cards.length) return null
  const count = cards.reduce((s, c) => s + c.qty, 0)
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-2">
        {title}
        <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{count}</span>
      </h3>
      <div className="grid gap-2.5 md:gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(var(--card-w), 42vw), 1fr))' }}>
        {cards.map((c) => {
          const from = sourcesOf(c)
          return (
            <div key={c.id} className="min-w-0">
              <DeckCardTile card={c} deckId={deckId} board="tokens" />
              <div
                className={clsx('mt-1 truncate px-0.5 text-[11px]', own ? 'text-muted' : 'text-ink-2')}
                title={from?.length ? `Erzeugt von: ${from.join(', ')}` : undefined}
              >
                {from?.length ? <>von {from.join(', ')}</> : own ? 'Eigener Token' : ' '}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
