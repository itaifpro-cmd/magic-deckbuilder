/**
 * Manual (sandbox) actions on cards and players – shared by the card menu, drag & drop
 * and the keyboard shortcuts. In manual mode they work on the AI players' objects too.
 */
import { useCallback } from 'react'
import type { CardId, GameAction, GameState, PlayerId, ZoneName } from '@/engine/types'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/store/settings'
import { cardName, defOf } from '../engineSafe'
import { useBoard } from './context'

/** May the human change this card by hand? Own cards always, AI cards in manual mode. */
export function canEditCard(state: GameState, meId: PlayerId, cardId: CardId, manualMode: boolean): boolean {
  const c = state.cards[cardId]
  if (!c) return false
  if (c.owner === meId || c.controller === meId) return true
  if (!manualMode) return false
  const isAI = (pid: PlayerId) => !state.players.find((p) => p.id === pid)?.isHuman
  return isAI(c.owner) || isAI(c.controller)
}

/** May the human act for this player (draw, life …)? */
export function canEditPlayer(state: GameState, meId: PlayerId, playerId: PlayerId, manualMode: boolean): boolean {
  if (playerId === meId) return true
  return manualMode && !state.players.find((p) => p.id === playerId)?.isHuman
}

/** Parse "charge", "charge 2", "time -1" → counter name + delta. */
function parseCounterInput(text: string): { name: string; delta: number } | null {
  const t = text.trim()
  if (!t) return null
  const m = t.match(/^(.*?)\s+([+-]?\d+)$/)
  if (m && m[1].trim()) return { name: m[1].trim(), delta: parseInt(m[2], 10) || 1 }
  return { name: t, delta: 1 }
}

export function useManualActions() {
  const b = useBoard()
  const manualMode = useSettings((s) => s.manualMode)
  const { state, meId, dispatch } = b

  const canEdit = useCallback((cardId: CardId) => canEditCard(state, meId, cardId, manualMode), [state, meId, manualMode])
  const canEditP = useCallback((pid: PlayerId) => canEditPlayer(state, meId, pid, manualMode), [state, meId, manualMode])

  const move = useCallback(
    (cardId: CardId, to: ZoneName, position?: 'top' | 'bottom') => dispatch({ type: 'moveCard', playerId: meId, cardId, to, position }),
    [dispatch, meId],
  )

  /** Run a card action by id (menu entries and shortcuts use the same ids). Returns false if it does not apply. */
  const runCard = useCallback(
    (action: string, cardId: CardId): boolean => {
      const card = state.cards[cardId]
      const def = defOf(state, cardId)
      if (!card || !def) return false
      if (!canEditCard(state, meId, cardId, manualMode)) {
        toast.info(manualMode ? 'Diese Karte gehört einem anderen Menschen.' : 'Fremde Karten nur im manuellen Modus (Spielmenü).')
        return false
      }
      const counter = (key: string, delta: number): GameAction => ({ type: 'adjustCounter', playerId: meId, cardId, counter: key, delta })
      const onField = card.zone === 'battlefield'
      switch (action) {
        case 'tap':
          if (!onField) return false
          return dispatch({ type: 'setTapped', playerId: meId, cardId, tapped: !card.tapped })
        case 'plusCounter':
          return dispatch(counter('+1/+1', 1))
        case 'plusCounterRemove':
          if (!(card.counters['+1/+1'] ?? 0)) return false
          return dispatch(counter('+1/+1', -1))
        case 'minusCounter':
          return dispatch(counter('-1/-1', 1))
        case 'minusCounterRemove':
          if (!(card.counters['-1/-1'] ?? 0)) return false
          return dispatch(counter('-1/-1', -1))
        case 'loyaltyUp':
          return dispatch(counter('loyalty', 1))
        case 'loyaltyDown':
          return dispatch(counter('loyalty', -1))
        case 'otherCounter': {
          const known = Object.keys(card.counters).filter((k) => !['+1/+1', '-1/-1', 'loyalty'].includes(k))
          const input = window.prompt(
            `Marke für ${cardName(state, cardId)} – Name und optional Anzahl, z. B. „charge“, „time 3“ oder „oil -1“`,
            known[0] ?? '',
          )
          const parsed = input != null ? parseCounterInput(input) : null
          if (!parsed) return false
          return dispatch(counter(parsed.name, parsed.delta))
        }
        case 'duplicate':
          return dispatch({ type: 'duplicate', playerId: meId, cardId })
        case 'transform':
          if (!def.back) return false
          return dispatch({ type: 'transform', playerId: meId, cardId })
        case 'control': {
          if (!onField) return false
          if (card.controller !== meId) return dispatch({ type: 'moveCard', playerId: meId, cardId, to: 'battlefield', toPlayer: meId })
          if (card.owner !== meId) return dispatch({ type: 'moveCard', playerId: meId, cardId, to: 'battlefield', toPlayer: card.owner })
          return false
        }
        case 'toBattlefield':
          return card.zone !== 'battlefield' && move(cardId, 'battlefield')
        case 'toHand':
          return card.zone !== 'hand' && move(cardId, 'hand')
        case 'toGraveyard':
          return card.zone !== 'graveyard' && move(cardId, 'graveyard')
        case 'toExile':
          return card.zone !== 'exile' && move(cardId, 'exile')
        case 'toLibraryTop':
          return move(cardId, 'library', 'top')
        case 'toLibraryBottom':
          return move(cardId, 'library', 'bottom')
        case 'toCommand':
          return !!card.isCommander && card.zone !== 'command' && move(cardId, 'command')
        case 'note': {
          const note = window.prompt('Notiz für diese Karte', card.note ?? '')
          if (note == null) return false
          return dispatch({ type: 'setNote', playerId: meId, cardId, note })
        }
      }
      return false
    },
    [state, meId, manualMode, dispatch, move],
  )

  /** Player actions (life, poison, draw, untap all). */
  const runPlayer = useCallback(
    (action: string, playerId: PlayerId): boolean => {
      const p = state.players.find((x) => x.id === playerId)
      if (!p || p.eliminated) return false
      switch (action) {
        case 'lifeUp':
          return dispatch({ type: 'adjustLife', playerId: meId, target: playerId, delta: 1 })
        case 'lifeDown':
          return dispatch({ type: 'adjustLife', playerId: meId, target: playerId, delta: -1 })
        case 'poison':
          return dispatch({ type: 'adjustCounter', playerId: meId, target: playerId, counter: 'poison', delta: 1 })
      }
      if (!canEditPlayer(state, meId, playerId, manualMode)) {
        toast.info('Für andere Spieler nur im manuellen Modus (Spielmenü).')
        return false
      }
      switch (action) {
        case 'draw':
          return dispatch({ type: 'draw', playerId: meId, target: playerId === meId ? undefined : playerId, count: 1 })
        case 'untapAll':
          return dispatch({ type: 'untapAll', playerId: meId, target: playerId === meId ? undefined : playerId })
        case 'shuffle':
          return dispatch({ type: 'shuffle', playerId: meId, target: playerId === meId ? undefined : playerId })
      }
      return false
    },
    [state, meId, manualMode, dispatch],
  )

  return { manualMode, canEdit, canEditPlayer: canEditP, runCard, runPlayer }
}
