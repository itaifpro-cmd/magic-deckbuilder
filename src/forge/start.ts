/**
 * Starting a game on Forge: decks as decklists to the gateway, a ForgeSession that the game page
 * then takes over.
 */
import type { DeckSpec } from '@/engine/types'
import { deckToSpec } from '@/lib/deckOps'
import { firebase, firebaseConfigured } from '@/lib/cloud/firebase'
import { useDecks } from '@/store/decks'
import { usePlayers } from '@/store/players'
import { useSetups, type LobbySetup } from '@/game/setups'
import type { StartProgress } from '@/game/startGame'
import type { ForgeGameMeta } from './adapter'
import { ForgeSession, registerSession } from './session'
import { saveForgeMeta } from './store'

/** Firebase ID token of the signed-in user (the gateway checks it), or null when signed out / not configured. */
export async function idToken(): Promise<string | null> {
  if (!firebaseConfigured) return null
  try {
    const fb = await firebase()
    // right after a reload Firebase is still restoring the sign-in: wait for it, or a resumed game
    // would knock on the server without a token and be turned away as signed out
    await fb.auth.authStateReady()
    return (await fb.auth.currentUser?.getIdToken()) ?? null
  } catch {
    return null
  }
}

/** Forge's decklist format: sections "Commander" and "Deck". */
export function forgeDeckText(spec: DeckSpec): string {
  const lines = ['Commander', ...spec.commanders.map((n) => `1 ${n}`), 'Deck']
  for (const c of spec.cards) lines.push(`${c.qty} ${c.name}`)
  return lines.join('\n') + '\n'
}

export async function startForgeGame(setup: LobbySetup, onProgress?: (p: StartProgress) => void): Promise<string> {
  const decks = useDecks.getState().decks
  const { me, players: roster } = usePlayers.getState()
  const profiles = [me, ...roster]
  const seats = setup.seats.map((seat) => {
    const profile = profiles.find((p) => p.id === seat.profileId)
    const deck = decks.find((d) => d.id === seat.deckId)
    if (!profile) throw new Error('Spieler nicht gefunden')
    if (!deck) throw new Error(`${profile.name} hat kein Deck`)
    return { profile, deck, spec: deckToSpec(deck) }
  })
  // Forge's seat 0 is the human at our table
  const humanIdx = seats.findIndex((s) => s.profile.kind === 'human')
  if (humanIdx < 0) throw new Error('Für eine Forge-Partie brauchst du einen eigenen Platz am Tisch.')
  if (seats.filter((s) => s.profile.kind === 'human').length > 1) throw new Error('Forge-Partien haben einen menschlichen Platz – die anderen spielt die KI.')
  const ordered = [seats[humanIdx], ...seats.filter((_, i) => i !== humanIdx)]

  const session = new ForgeSession()
  session.tokenSource = idToken
  const step = (label: string, done: number) => onProgress?.({ done, total: 10, label })
  step('Verbinde mit dem Forge-Server …', 0)
  await session.connect(await idToken())
  const unsub = session.subscribe(() => {
    if (session.progress) step(session.progress, Math.min(9, 1 + Math.round(session.version / 4)))
  })
  try {
    session.send({
      t: 'gw.create',
      seats: ordered.map((s) => ({
        name: (s.profile.kind === 'human' ? s.profile.name || 'Du' : s.profile.name).slice(0, 24),
        ai: s.profile.kind !== 'human',
        deck: forgeDeckText(s.spec),
      })),
    })
    const created = await session.waitFor((m) => m.t === 'gw.created' || m.t === 'gw.error', 180_000)
    if (created.t === 'gw.error') throw new Error(String(created.message ?? 'Forge konnte die Partie nicht starten.'))
  } catch (e) {
    session.close(false)
    throw e
  } finally {
    unsub()
  }
  const id = `forge-${session.gameId}`
  const shortNames = ordered.map((s) => (s.spec.commanders[0] ?? s.spec.name).split(',')[0])
  const meta: ForgeGameMeta = {
    id,
    gameId: session.gameId!,
    title: shortNames.join(' vs. '),
    createdAt: Date.now(),
    players: ordered.map((s) => ({
      id: s.profile.id,
      name: s.profile.kind === 'human' ? s.profile.name || 'Du' : s.profile.name,
      isHuman: s.profile.kind === 'human',
      ai: s.profile.kind === 'ai' ? { personality: s.profile.personality, difficulty: s.profile.difficulty } : undefined,
      color: s.profile.color,
      avatar: s.profile.avatar ?? s.deck.commanders[0]?.art,
      deckName: s.deck.name,
    })),
    autoPass: setup.autoPass,
    names: [...new Set(ordered.flatMap((s) => [...s.spec.commanders, ...s.spec.cards.map((c) => c.name)]))],
  }
  saveForgeMeta(meta)
  registerSession(id, session)
  useSetups.getState().remember(id, setup)
  step('Los geht’s!', 10)
  return id
}
