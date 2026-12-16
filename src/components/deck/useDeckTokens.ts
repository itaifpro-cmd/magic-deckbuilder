/**
 * Keeps a deck's automatic tokens in line with its cards: whenever the commanders or the main deck
 * change, the tokens they make are looked up (Scryfall `all_parts`) and the tokens board is updated –
 * new tokens come in, tokens no card makes any more go, chosen printings and own artworks stay.
 */
import { useEffect, useMemo, useState } from 'react'
import { useDecks, type Deck, type DeckCard } from '@/store/decks'
import { tokenSourceKey, tokensForCards, type NeededToken } from '@/lib/tokens'

export interface DeckTokensState {
  /** one entry per token the cards make (undefined while loading) */
  needed?: DeckCard[]
  /** token oracle id → names of the cards that make it (undefined while loading) */
  sources?: Map<string, string[]>
  loading: boolean
  error?: boolean
}

/** `sync`: write the result into the deck (only for decks the player edits). */
export function useDeckTokens(deck: Pick<Deck, 'id' | 'commanders' | 'cards' | 'hiddenTokens'>, sync: boolean): DeckTokensState {
  const key = useMemo(() => tokenSourceKey(deck), [deck.commanders, deck.cards])
  const [state, setState] = useState<{ key: string; needed?: NeededToken[]; error?: boolean }>({ key: '' })

  useEffect(() => {
    let alive = true
    // small delay: adding several cards in a row only looks up once
    const t = window.setTimeout(async () => {
      try {
        const ids = key ? key.split(',') : []
        const needed = await tokensForCards(ids)
        if (!alive) return
        setState({ key, needed })
      } catch {
        if (alive) setState({ key, error: true })
      }
    }, 500)
    return () => {
      alive = false
      window.clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, deck.id, sync])

  // write into the deck once the lookup is done – and again when hidden tokens are shown again
  const hiddenKey = (deck.hiddenTokens ?? []).join(',')
  useEffect(() => {
    if (sync && state.needed && state.key === key) useDecks.getState().syncTokens(deck.id, state.needed.map((n) => n.token))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, hiddenKey, sync, deck.id])

  const sources = useMemo(() => (state.needed ? new Map(state.needed.map((n) => [n.token.oracleId ?? n.token.id, n.from])) : undefined), [state.needed])
  const needed = useMemo(() => state.needed?.map((n) => n.token), [state.needed])
  return { needed, sources, loading: state.key !== key, error: state.error }
}

/** Renders nothing – keeps the tokens of a deck up to date on pages that don't show them (print). */
export function TokenSync({ deck }: { deck: Deck }) {
  useDeckTokens(deck, true)
  return null
}
