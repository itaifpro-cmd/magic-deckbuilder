import type { GameState, PlayerState } from '@/engine/types'
import type { MatchRecord, SavedGameMeta } from '@/store/games'
import { defOf, imagesOf } from './engineSafe'

export function commanderOf(state: GameState, p: PlayerState) {
  const id = p.commanderIds[0]
  const def = id ? defOf(state, id) : undefined
  const img = id ? imagesOf(state, id).front : undefined
  return def ? { name: def.name, art: img?.artCrop, image: img?.normal } : undefined
}

export function buildMeta(state: GameState): SavedGameMeta {
  const winner = state.winnerId ? state.players.find((p) => p.id === state.winnerId) : undefined
  return {
    id: state.id,
    title: state.title,
    createdAt: state.createdAt,
    updatedAt: Date.now(),
    turn: state.turn,
    status: state.finished ? 'finished' : 'active',
    winnerName: winner?.name,
    players: state.players.map((p) => {
      const c = commanderOf(state, p)
      return {
        profileId: p.id,
        name: p.name,
        isHuman: p.isHuman,
        color: p.color,
        avatar: p.avatar,
        commander: c?.name,
        commanderArt: c?.art,
        life: p.life,
        eliminated: p.eliminated,
      }
    }),
  }
}

/** Final placements: winner first, then by elimination turn (later = better). */
export function placements(state: GameState): PlayerState[] {
  return [...state.players].sort((a, b) => {
    if (a.id === state.winnerId) return -1
    if (b.id === state.winnerId) return 1
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1
    return (b.eliminatedTurn ?? 0) - (a.eliminatedTurn ?? 0) || b.life - a.life
  })
}

export function buildMatchRecord(state: GameState): MatchRecord {
  const order = placements(state)
  return {
    id: state.id,
    date: Date.now(),
    turns: state.turn,
    durationMs: Date.now() - state.createdAt,
    winnerProfileId: state.winnerId,
    players: order.map((p, i) => ({
      profileId: p.id,
      name: p.name,
      deckName: p.deckName ?? '',
      commander: commanderOf(state, p)?.name,
      placement: i + 1,
    })),
  }
}
