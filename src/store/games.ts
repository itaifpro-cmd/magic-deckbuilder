/**
 * Saved games: lightweight metadata in localStorage (zustand), full GameState in IndexedDB.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { clear as idbClear, createStore, del, get as idbGet, set as idbSet } from 'idb-keyval'
import type { GameState } from '@/engine/types'
import { accountStorage } from '@/lib/account/accountData'

export interface SavedGamePlayer {
  profileId: string
  name: string
  isHuman: boolean
  color: string
  avatar?: string
  commander?: string
  commanderArt?: string
  life: number
  eliminated: boolean
}

export interface SavedGameMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  turn: number
  status: 'active' | 'finished'
  winnerName?: string
  players: SavedGamePlayer[]
}

export interface MatchRecord {
  id: string
  date: number
  turns: number
  durationMs: number
  winnerProfileId: string | null
  players: { profileId: string; name: string; deckName: string; commander?: string; placement: number }[]
}

const hasIdb = typeof indexedDB !== 'undefined'
const store = hasIdb ? createStore('manaforge-games', 'games') : undefined

/** Deletes every saved game state on this device (sign-out). */
export async function clearGameStates() {
  if (store) await idbClear(store).catch(() => undefined)
}

export async function saveGameState(state: GameState): Promise<void> {
  if (!store) return
  await idbSet(state.id, state, store)
}
export async function loadGameState(id: string): Promise<GameState | undefined> {
  if (!store) return undefined
  return idbGet<GameState>(id, store)
}
export async function deleteGameState(id: string): Promise<void> {
  if (!store) return
  await del(id, store)
}

interface GamesState {
  saves: SavedGameMeta[]
  history: MatchRecord[]
  upsertMeta: (m: SavedGameMeta) => void
  removeSave: (id: string) => void
  addHistory: (r: MatchRecord) => void
}

export const useGames = create<GamesState>()(
  persist(
    (set) => ({
      saves: [],
      history: [],
      upsertMeta: (m) =>
        set((s) => ({ saves: [m, ...s.saves.filter((x) => x.id !== m.id)].sort((a, b) => b.updatedAt - a.updatedAt) })),
      removeSave: (id) => {
        void deleteGameState(id)
        set((s) => ({ saves: s.saves.filter((x) => x.id !== id) }))
      },
      addHistory: (r) => set((s) => ({ history: [r, ...s.history.filter((h) => h.id !== r.id)].slice(0, 200) })),
    }),
    { name: 'mf-games', storage: accountStorage, version: 1 },
  ),
)
