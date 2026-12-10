import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface Settings {
  /** Speed of AI turns / animations in the game */
  gameSpeed: 'fast' | 'normal' | 'slow'
  /** Human only gets priority when they can respond */
  autoPass: boolean
  /** Return commanders to the command zone automatically */
  autoCommanderReturn: boolean
  /** Show coaching hints on the board */
  showHints: boolean
  haptics: boolean
  currency: 'eur' | 'usd'
  /** Card preview on hover (desktop) */
  hoverPreview: boolean
  sound: boolean
}

interface SettingsState extends Settings {
  set: (patch: Partial<Settings>) => void
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      gameSpeed: 'normal',
      autoPass: true,
      autoCommanderReturn: true,
      showHints: true,
      haptics: true,
      currency: 'eur',
      hoverPreview: true,
      sound: false,
      set: (patch) => set(patch),
    }),
    { name: 'mf-settings', version: 1 },
  ),
)

export const SPEED_FACTOR: Record<Settings['gameSpeed'], number> = { fast: 0.45, normal: 1, slow: 1.8 }
