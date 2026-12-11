import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { uid } from '@/lib/id'
import type { Difficulty, Personality } from '@/engine/types'
import { accountStorage } from '@/lib/account/accountData'

export interface PlayerProfile {
  id: string
  name: string
  kind: 'human' | 'ai'
  /** art_crop image url used as avatar */
  avatar?: string
  avatarCard?: string
  color: string
  personality: Personality
  difficulty: Difficulty
  /** Preferred deck – any deck can still be chosen per game. */
  deckId?: string
  bio?: string
  createdAt: number
  stats: { games: number; wins: number; lastPlayed?: number }
}

export const PLAYER_COLORS = ['#33d1c6', '#5aa7ff', '#ef5a3c', '#3fb069', '#a68bd6', '#ff7ab6', '#f0b54a', '#e6e1d3']

export const PERSONALITIES: Record<Personality, { label: string; desc: string }> = {
  aggro: { label: 'Berserker', desc: 'Greift früh und oft an, geht auf den schwächsten Gegner.' },
  midrange: { label: 'Allrounder', desc: 'Ausgewogen: baut ein Board und schlägt im richtigen Moment zu.' },
  control: { label: 'Stratege', desc: 'Spielt vorsichtig, hält Antworten bereit und räumt das Board ab.' },
  chaos: { label: 'Chaot', desc: 'Unberechenbar – macht, worauf er gerade Lust hat.' },
}

export const DIFFICULTIES: Record<Difficulty, { label: string; desc: string }> = {
  easy: { label: 'Leicht', desc: 'Macht Fehler und übersieht Dinge.' },
  normal: { label: 'Normal', desc: 'Solide Entscheidungen.' },
  hard: { label: 'Schwer', desc: 'Rechnet Kämpfe durch und spielt effizient.' },
}

interface PlayersState {
  me: PlayerProfile
  players: PlayerProfile[]
  updateMe: (patch: Partial<PlayerProfile>) => void
  createPlayer: (p?: Partial<PlayerProfile>) => PlayerProfile
  updatePlayer: (id: string, patch: Partial<PlayerProfile>) => void
  deletePlayer: (id: string) => void
  recordResult: (playerIds: string[], winnerId: string | null) => void
}

const AI_NAMES = ['Morgana', 'Kael', 'Ysolde', 'Brann', 'Talia', 'Vex', 'Orrin', 'Seraphine', 'Drogan', 'Lyra', 'Tobin', 'Nyx']

export const usePlayers = create<PlayersState>()(
  persist(
    (set, get) => ({
      me: {
        id: 'me',
        name: 'Du',
        kind: 'human',
        color: PLAYER_COLORS[0],
        personality: 'midrange',
        difficulty: 'normal',
        createdAt: Date.now(),
        stats: { games: 0, wins: 0 },
      },
      players: [],
      updateMe: (patch) => set((s) => ({ me: { ...s.me, ...patch } })),
      createPlayer: (p = {}) => {
        const used = new Set(get().players.map((x) => x.name))
        const name = AI_NAMES.find((n) => !used.has(n)) ?? `KI ${get().players.length + 1}`
        const player: PlayerProfile = {
          id: uid('p'),
          name,
          kind: 'ai',
          color: PLAYER_COLORS[(get().players.length + 1) % PLAYER_COLORS.length],
          personality: 'midrange',
          difficulty: 'normal',
          createdAt: Date.now(),
          stats: { games: 0, wins: 0 },
          ...p,
        }
        set((s) => ({ players: [...s.players, player] }))
        return player
      },
      updatePlayer: (id, patch) => {
        if (id === 'me') return get().updateMe(patch)
        set((s) => ({ players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
      },
      deletePlayer: (id) => set((s) => ({ players: s.players.filter((p) => p.id !== id) })),
      recordResult: (ids, winnerId) => {
        const bump = (p: PlayerProfile): PlayerProfile =>
          ids.includes(p.id)
            ? { ...p, stats: { games: p.stats.games + 1, wins: p.stats.wins + (p.id === winnerId ? 1 : 0), lastPlayed: Date.now() } }
            : p
        set((s) => ({ me: bump(s.me), players: s.players.map(bump) }))
      },
    }),
    { name: 'mf-players', storage: accountStorage, version: 1 },
  ),
)
