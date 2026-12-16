import { createGame, loadDefinitions } from '@/engine'
import type { GameSetup, PlayerSetup } from '@/engine/types'
import { deckToSpec } from '@/lib/deckOps'
import { useDecks } from '@/store/decks'
import { usePlayers } from '@/store/players'
import { useSettings } from '@/store/settings'
import { saveGameState, useGames } from '@/store/games'
import { buildMeta } from './meta'
import { forgeAvailable } from '@/forge/config'
import { toast } from '@/components/ui/toast'
import { useSetups, type LobbySetup } from './setups'

export interface StartProgress {
  done: number
  total: number
  label: string
}

/** Load all card data, create the game, persist it. Returns the new game id. */
export async function startGame(setup: LobbySetup, onProgress?: (p: StartProgress) => void): Promise<string> {
  if (useSettings.getState().rulesEngine !== 'local' && forgeAvailable()) {
    const { startForgeGame } = await import('@/forge/start')
    try {
      return await startForgeGame(setup, onProgress)
    } catch (e) {
      // Forge server down → the built-in engine still works
      if (!(e instanceof Error && /nicht erreichbar|getrennt/.test(e.message))) throw e
      toast.info('Der Forge-Server ist nicht erreichbar – die Partie läuft mit der eingebauten Regel-Engine.')
    }
  }
  return startLocalGame(setup, onProgress)
}

async function startLocalGame(setup: LobbySetup, onProgress?: (p: StartProgress) => void): Promise<string> {
  const decks = useDecks.getState().decks
  const { me, players: roster } = usePlayers.getState()
  const settings = useSettings.getState()
  const profiles = [me, ...roster]

  const players: PlayerSetup[] = setup.seats.map((seat) => {
    const profile = profiles.find((p) => p.id === seat.profileId)
    const deck = decks.find((d) => d.id === seat.deckId)
    if (!profile) throw new Error('Spieler nicht gefunden')
    if (!deck) throw new Error(`${profile.name} hat kein Deck`)
    return {
      id: profile.id,
      name: profile.kind === 'human' ? (profile.name || 'Du') : profile.name,
      isHuman: profile.kind === 'human',
      ai: profile.kind === 'ai' ? { personality: profile.personality, difficulty: profile.difficulty } : undefined,
      color: profile.color,
      avatar: profile.avatar ?? deck.commanders[0]?.art,
      deck: deckToSpec(deck),
    }
  })

  const names = [...new Set(players.flatMap((p) => [...p.deck.commanders, ...p.deck.cards.map((c) => c.name)]))]
  onProgress?.({ done: 0, total: names.length, label: 'Lade Kartendaten…' })
  const { defs } = await loadDefinitions(names, (done, total, label) => onProgress?.({ done, total, label }))

  const shortNames = players.map((p) => (p.deck.commanders[0] ?? p.deck.name).split(',')[0])
  const gameSetup: GameSetup = {
    title: shortNames.join(' vs. '),
    players,
    startingPlayer: setup.startingSeat >= 0 ? setup.startingSeat : undefined,
    rules: { autoPass: setup.autoPass, autoCommanderReturn: settings.autoCommanderReturn },
  }
  onProgress?.({ done: names.length, total: names.length, label: 'Mische die Bibliotheken…' })
  const state = createGame(gameSetup, defs)
  await saveGameState(state)
  useGames.getState().upsertMeta(buildMeta(state))
  useSetups.getState().remember(state.id, setup)
  return state.id
}
