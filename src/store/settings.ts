import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_ACCENT, type AccentId } from '@/lib/accent'
import { DEFAULT_SEARCH_FIELDS, type SearchField } from '@/lib/searchQuery'

export interface Settings {
  /** Speed of AI turns / animations in the game */
  gameSpeed: 'fast' | 'normal' | 'slow'
  /** Human only gets priority when they can respond */
  autoPass: boolean
  /** Go through every step by hand: nothing is passed automatically, Forge stops at every phase */
  stepByStep: boolean
  /** Forge games: pay mana costs on their own (Forge picks the lands); "Mana neu wählen" takes it back */
  autoPayMana: boolean
  /** Return commanders to the command zone automatically */
  autoCommanderReturn: boolean
  /** Show coaching hints on the board */
  showHints: boolean
  haptics: boolean
  currency: 'eur' | 'usd'
  /** Card preview on hover (desktop) */
  hoverPreview: boolean
  sound: boolean
  /** Centre-screen announcements for casts, resolutions, attacks … in the game */
  eventSpotlight: 'full' | 'compact' | 'off'
  /** UI accent colour */
  accent: AccentId
  /** Outline Game Changers and banned cards everywhere */
  markCards: boolean
  /** Deck editor: badge with the number of different artworks */
  showAltArts: boolean
  /** Show the favourite print (Lieblingsdruck) wherever a card appears by name – lists, search, recommendations … */
  favArtEverywhere: boolean
  /** Which print to show where no favourite print applies: the default one or the best version (full art, borderless, extended art – no showcase / Secret Lair looks) */
  artStyle: 'standard' | 'special'
  /** Cycle through a card's artworks (only cards without a favourite print) */
  artSlideshow: boolean
  /** Seconds per artwork in the slideshow */
  slideshowSeconds: number
  /** Card search: which parts of a card the free text looks at (name, rules text, type …) */
  searchFields: SearchField[]
  /** Who runs the rules in a game: Forge's full rules engine (server) or the built-in engine (offline) */
  rulesEngine: 'forge' | 'local'
  /** Game: manual mode – menus, drag & drop and shortcuts work on the AI players' cards too */
  manualMode: boolean
  /** Game: own key bindings (action id → key, e.g. "U" or "Shift+U"); missing ids use the defaults */
  hotkeys: Record<string, string>
}

interface SettingsState extends Settings {
  set: (patch: Partial<Settings>) => void
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      gameSpeed: 'normal',
      autoPass: true,
      stepByStep: false,
      autoPayMana: true,
      autoCommanderReturn: true,
      showHints: true,
      haptics: true,
      currency: 'eur',
      hoverPreview: true,
      sound: false,
      eventSpotlight: 'full',
      accent: DEFAULT_ACCENT,
      markCards: true,
      showAltArts: true,
      favArtEverywhere: true,
      searchFields: DEFAULT_SEARCH_FIELDS,
      artStyle: 'standard',
      artSlideshow: false,
      slideshowSeconds: 6,
      rulesEngine: 'forge',
      manualMode: true,
      hotkeys: {},
      set: (patch) => set(patch),
    }),
    { name: 'mf-settings', version: 1 },
  ),
)

export const SPEED_FACTOR: Record<Settings['gameSpeed'], number> = { fast: 0.45, normal: 1, slow: 1.8 }
