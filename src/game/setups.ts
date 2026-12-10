/**
 * Remembers the lobby configuration of each started game (for "Revanche") and the
 * last used lobby (pre-filled next time).
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface SeatSetup {
  profileId: string
  deckId: string
}

export interface LobbySetup {
  seats: SeatSetup[]
  /** -1 = random, otherwise seat index */
  startingSeat: number
  autoPass: boolean
}

interface SetupState {
  byGame: Record<string, LobbySetup>
  last: LobbySetup | null
  remember: (gameId: string, s: LobbySetup) => void
  /** Keep the lobby draft (pre-filled next time) */
  setLast: (s: LobbySetup) => void
}

export const useSetups = create<SetupState>()(
  persist(
    (set) => ({
      byGame: {},
      last: null,
      remember: (gameId, s) =>
        set((st) => {
          const entries = Object.entries({ ...st.byGame, [gameId]: s }).slice(-40)
          return { byGame: Object.fromEntries(entries), last: s }
        }),
      setLast: (s) => set({ last: s }),
    }),
    { name: 'mf-lobby', version: 1 },
  ),
)
