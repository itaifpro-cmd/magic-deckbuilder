/**
 * Lobby helpers: default seat setup, roster top-up, deck generation (EDHREC), quick start.
 */
import { createDeckFromEdhrec } from '@/lib/deckOps'
import { getTopCommanders, type TopCommander } from '@/lib/edhrec'
import { useDecks, type Deck } from '@/store/decks'
import { usePlayers, type PlayerProfile } from '@/store/players'
import type { LobbySetup, SeatSetup } from '@/game/setups'
import { useSetups } from '@/game/setups'
import { namedImage } from './common'

/** Iconic art crops used as default avatars for new AI players. */
const DEFAULT_AVATAR_CARDS = [
  'Liliana of the Veil',
  'Chandra, Torch of Defiance',
  'Jace, the Mind Sculptor',
  'Nissa, Who Shakes the World',
  'Elspeth, Sun\'s Champion',
  'Sorin, Vengeful Bloodlord',
  'Teferi, Hero of Dominaria',
  'Garruk Wildspeaker',
  'Nahiri, the Harbinger',
  'Vraska, Golgari Queen',
  'Ajani Goldmane',
  'Kaya, Ghost Assassin',
]

export function defaultAvatarFor(index: number) {
  const card = DEFAULT_AVATAR_CARDS[index % DEFAULT_AVATAR_CARDS.length]
  return { avatar: namedImage(card, 'art_crop'), avatarCard: card }
}

/** New AI player with an unused default avatar and a rotating personality. */
export function createAiPlayer(patch: Partial<PlayerProfile> = {}): PlayerProfile {
  const store = usePlayers.getState()
  const used = new Set(store.players.map((p) => p.avatarCard))
  const idx = DEFAULT_AVATAR_CARDS.findIndex((c) => !used.has(c))
  const n = store.players.length
  return store.createPlayer({ ...defaultAvatarFor(idx >= 0 ? idx : n), personality: (['aggro', 'midrange', 'control', 'chaos'] as const)[n % 4], ...patch })
}

/** Make sure at least `n` AI players exist; returns the roster. */
export function ensureRoster(n: number): PlayerProfile[] {
  let roster = usePlayers.getState().players.filter((p) => p.kind === 'ai')
  while (roster.length < n) {
    createAiPlayer()
    roster = usePlayers.getState().players.filter((p) => p.kind === 'ai')
  }
  return roster
}

function validDeck(id: string | undefined, decks: Deck[]) {
  return !!id && decks.some((d) => d.id === id)
}

/** Initial lobby: last setup (if still valid) → query params → sensible defaults. */
export function initialLobby(params: URLSearchParams): LobbySetup {
  const decks = useDecks.getState().decks
  const roster = usePlayers.getState().players.filter((p) => p.kind === 'ai')
  const last = useSetups.getState().last
  const byRecent = [...decks].sort((a, b) => b.updatedAt - a.updatedAt)

  let seats: SeatSetup[]
  if (last && last.seats.length >= 2 && last.seats.slice(1).every((s) => roster.some((r) => r.id === s.profileId))) {
    seats = last.seats.map((s) => ({ ...s, deckId: validDeck(s.deckId, decks) ? s.deckId : '' }))
  } else {
    // default: classic 4-player pod; missing roster players are auto-created by fillProfiles()
    const opp = roster.slice(0, 3)
    seats = [
      { profileId: 'me', deckId: byRecent[0]?.id ?? '' },
      ...opp.map((p) => ({ profileId: p.id, deckId: validDeck(p.deckId, decks) ? p.deckId! : '' })),
      ...Array.from({ length: 3 - opp.length }, () => ({ profileId: '', deckId: '' })),
    ]
  }
  if (seats[0]?.profileId !== 'me') seats = [{ profileId: 'me', deckId: byRecent[0]?.id ?? '' }, ...seats.filter((s) => s.profileId !== 'me')]

  const n = Number(params.get('opponents'))
  const deck = params.get('deck')
  const oppDeck = params.get('opponentDeck')
  if (deck && validDeck(deck, decks)) seats[0] = { ...seats[0], deckId: deck }
  if (oppDeck && validDeck(oppDeck, decks)) {
    if (seats.length < 2) seats.push({ profileId: '', deckId: oppDeck })
    else seats[1] = { ...seats[1], deckId: oppDeck }
  }
  if (n >= 1 && n <= 3) seats = resizeSeats(seats, n)
  return { seats, startingSeat: last?.startingSeat ?? -1, autoPass: last?.autoPass ?? true }
}

/** Grow/shrink the opponent seats (seat 0 = human). New seats get unused roster players. */
export function resizeSeats(seats: SeatSetup[], opponents: number): SeatSetup[] {
  const next = seats.slice(0, opponents + 1)
  const decks = useDecks.getState().decks
  while (next.length < opponents + 1) {
    const roster = usePlayers.getState().players.filter((p) => p.kind === 'ai')
    const free = roster.find((p) => !next.some((s) => s.profileId === p.id))
    next.push({ profileId: free?.id ?? '', deckId: free && validDeck(free.deckId, decks) ? free.deckId! : '' })
  }
  return next
}

/** Fill empty profile slots with (auto-created) roster players. */
export function fillProfiles(seats: SeatSetup[]): SeatSetup[] {
  const needed = seats.length - 1
  ensureRoster(needed)
  const roster = usePlayers.getState().players.filter((p) => p.kind === 'ai')
  const decks = useDecks.getState().decks
  const used = new Set(seats.map((s) => s.profileId))
  return seats.map((s, i) => {
    if (i === 0 || (s.profileId && roster.some((r) => r.id === s.profileId))) return s
    const free = roster.find((p) => !used.has(p.id))
    if (!free) return s
    used.add(free.id)
    return { profileId: free.id, deckId: s.deckId || (validDeck(free.deckId, decks) ? free.deckId! : '') }
  })
}

let topCache: Promise<TopCommander[]> | null = null
export function topCommanders(): Promise<TopCommander[]> {
  if (!topCache) topCache = getTopCommanders('week').catch((e) => {
    topCache = null
    throw e
  })
  return topCache
}

/** EDHREC average deck for the given (or a random popular) commander, stored as a new deck. */
export async function generateDeck(commander?: string, avoid: string[] = []): Promise<Deck> {
  let name = commander
  if (!name) {
    const top = (await topCommanders()).slice(0, 60).filter((c) => !avoid.includes(c.name))
    if (!top.length) throw new Error('Keine Commander-Liste von EDHREC erhalten')
    name = top[Math.floor(Math.random() * top.length)].name
  }
  const { deck } = await createDeckFromEdhrec(name)
  return deck
}

/**
 * "Schnelles Spiel": fill every seat with a deck – own most recent deck, opponents' favourite
 * decks, other own decks, or freshly generated EDHREC decks.
 */
export async function quickSetup(base: LobbySetup | null, onStatus?: (label: string) => void): Promise<LobbySetup> {
  const opponents = Math.max(1, Math.min(3, (base?.seats.length ?? 4) - 1))
  let seats = fillProfiles(resizeSeats(base?.seats ?? [{ profileId: 'me', deckId: '' }], opponents))
  const decks = () => useDecks.getState().decks
  const commanderOf = (id: string) => decks().find((d) => d.id === id)?.commanders[0]?.name ?? ''

  if (!validDeck(seats[0].deckId, decks())) {
    const recent = [...decks()].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (recent) seats[0] = { ...seats[0], deckId: recent.id }
    else {
      onStatus?.('Erstelle dein Starterdeck von EDHREC…')
      seats[0] = { ...seats[0], deckId: (await generateDeck()).id }
    }
  }
  for (let i = 1; i < seats.length; i++) {
    if (validDeck(seats[i].deckId, decks())) continue
    const usedIds = seats.map((s) => s.deckId)
    const other = decks().filter((d) => !usedIds.includes(d.id) && d.commanders.length)
    if (other.length) {
      seats[i] = { ...seats[i], deckId: other[Math.floor(Math.random() * other.length)].id }
      continue
    }
    onStatus?.(`Erstelle Deck ${i} von ${seats.length - 1} für die Gegner…`)
    const deck = await generateDeck(undefined, seats.map((s) => commanderOf(s.deckId)))
    seats[i] = { ...seats[i], deckId: deck.id }
  }
  seats = seats.map((s) => ({ ...s }))
  return { seats, startingSeat: base?.startingSeat ?? -1, autoPass: base?.autoPass ?? true }
}

/** Sample card images of the given decks for the loading screen. */
export function sampleImages(deckIds: string[], n = 24): string[] {
  const decks = useDecks.getState().decks.filter((d) => deckIds.includes(d.id))
  const commanders = decks.flatMap((d) => d.commanders.map((c) => c.image)).filter(Boolean) as string[]
  const rest = decks
    .flatMap((d) => d.cards.filter((c) => !/Basic Land/.test(c.typeLine)).map((c) => c.image))
    .filter(Boolean) as string[]
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return [...commanders, ...rest].slice(0, n)
}
