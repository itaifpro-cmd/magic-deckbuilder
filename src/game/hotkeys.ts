/**
 * Keyboard shortcuts on the game board. Card shortcuts act on the card under the
 * mouse, player shortcuts on the player badge under the mouse, global ones anywhere.
 * Bindings can be changed by the player (settings.hotkeys overrides the defaults).
 */
import { create } from 'zustand'
import type { CardId, PlayerId } from '@/engine/types'
import { useSettings } from '@/store/settings'

export type HotkeyScope = 'card' | 'player' | 'global'

export interface HotkeyDef {
  id: string
  scope: HotkeyScope
  label: string
  defaultKey: string
}

export const HOTKEYS: HotkeyDef[] = [
  // card under the mouse
  { id: 'tap', scope: 'card', label: 'Tappen / Enttappen', defaultKey: 'T' },
  { id: 'plusCounter', scope: 'card', label: '+1/+1-Marke drauflegen', defaultKey: 'U' },
  { id: 'plusCounterRemove', scope: 'card', label: '+1/+1-Marke entfernen', defaultKey: 'Shift+U' },
  { id: 'minusCounter', scope: 'card', label: '−1/−1-Marke drauflegen', defaultKey: 'M' },
  { id: 'minusCounterRemove', scope: 'card', label: '−1/−1-Marke entfernen', defaultKey: 'Shift+M' },
  { id: 'loyaltyUp', scope: 'card', label: 'Loyalität +1', defaultKey: 'L' },
  { id: 'loyaltyDown', scope: 'card', label: 'Loyalität −1', defaultKey: 'Shift+L' },
  { id: 'otherCounter', scope: 'card', label: 'Andere Marke … (Name eingeben)', defaultKey: 'K' },
  { id: 'duplicate', scope: 'card', label: 'Karte duplizieren (Token-Kopie)', defaultKey: 'D' },
  { id: 'transform', scope: 'card', label: 'Umdrehen / Transformieren', defaultKey: 'F' },
  { id: 'control', scope: 'card', label: 'Kontrolle übernehmen / zurückgeben', defaultKey: 'S' },
  { id: 'toBattlefield', scope: 'card', label: 'Aufs Schlachtfeld', defaultKey: 'B' },
  { id: 'toHand', scope: 'card', label: 'Auf die Hand', defaultKey: 'H' },
  { id: 'toGraveyard', scope: 'card', label: 'Auf den Friedhof', defaultKey: 'G' },
  { id: 'toExile', scope: 'card', label: 'Ins Exil', defaultKey: 'E' },
  { id: 'toLibraryTop', scope: 'card', label: 'Oben auf die Bibliothek', defaultKey: 'O' },
  { id: 'toLibraryBottom', scope: 'card', label: 'Unter die Bibliothek', defaultKey: 'Shift+O' },
  { id: 'toCommand', scope: 'card', label: 'In die Kommandozone', defaultKey: 'C' },
  { id: 'note', scope: 'card', label: 'Notiz', defaultKey: 'N' },
  // player badge under the mouse
  { id: 'lifeUp', scope: 'player', label: '+1 Leben', defaultKey: '+' },
  { id: 'lifeDown', scope: 'player', label: '−1 Leben', defaultKey: '-' },
  { id: 'poison', scope: 'player', label: 'Giftmarke +1', defaultKey: 'Shift+P' },
  // anywhere
  { id: 'draw', scope: 'global', label: 'Karte ziehen (Spieler unter der Maus, sonst du)', defaultKey: 'Shift+D' },
  { id: 'untapAll', scope: 'global', label: 'Alles enttappen (Spieler unter der Maus, sonst du)', defaultKey: 'Shift+T' },
  { id: 'pause', scope: 'global', label: 'KI anhalten / weiterlaufen lassen', defaultKey: 'P' },
  { id: 'undo', scope: 'global', label: 'Rückgängig', defaultKey: 'Ctrl+Z' },
  { id: 'redo', scope: 'global', label: 'Wiederherstellen', defaultKey: 'Ctrl+Y' },
]

/** Keys the board uses itself – not available for bindings. */
export const RESERVED_KEYS = new Set(['Space', 'Escape', 'A', 'Enter', 'Tab'])

export const SCOPE_LABEL: Record<HotkeyScope, string> = {
  card: 'Karte unter der Maus',
  player: 'Spieler unter der Maus',
  global: 'Überall',
}

const isLetterOrDigit = (k: string) => /^[\p{L}\p{N}]$/u.test(k)

/** Normalised combo for a key event, e.g. "U", "Shift+U", "Ctrl+Z", "+". Null for bare modifier keys. */
export function comboFromEvent(e: KeyboardEvent | React.KeyboardEvent): string | null {
  const k = e.key
  if (!k || ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Unidentified'].includes(k)) return null
  let key = k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k
  // German umlauts etc. stay as typed; Shift is part of symbols like "+" already
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey && !e.getModifierState?.('AltGraph')) parts.push('Alt')
  if (e.shiftKey && (key.length > 1 || isLetterOrDigit(key))) parts.push('Shift')
  if (key === 'Add') key = '+'
  if (key === 'Subtract') key = '-'
  parts.push(key)
  return parts.join('+')
}

/** Shown in buttons / menus ("Strg+Z", "⇧U"). */
export function formatCombo(combo: string | undefined): string {
  if (!combo) return '–'
  if (combo === '+' || combo === '-') return combo
  return combo
    .split('+')
    .map((p) => (p === 'Ctrl' ? 'Strg' : p === 'Shift' ? '⇧' : p === 'Alt' ? 'Alt' : p))
    .join(combo.includes('Ctrl') || combo.includes('Alt') ? '+' : '')
}

export function hotkeyMap(overrides: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const h of HOTKEYS) out[h.id] = overrides[h.id] ?? h.defaultKey
  return out
}

/** Current binding of an action (reactive). */
export function useHotkey(id: string): string | undefined {
  return useSettings((s) => s.hotkeys?.[id] ?? HOTKEYS.find((h) => h.id === id)?.defaultKey)
}

/** Action id bound to a combo (first match), or null. */
export function actionForCombo(combo: string, overrides: Record<string, string>): HotkeyDef | null {
  const map = hotkeyMap(overrides)
  if (combo === 'Ctrl+Shift+Z') return HOTKEYS.find((h) => h.id === 'redo')!
  const hit = HOTKEYS.find((h) => map[h.id] && map[h.id].toUpperCase() === combo.toUpperCase())
  return hit ?? null
}

/** What the mouse is over right now (desktop). */
interface HoverStore {
  cardId: CardId | null
  playerId: PlayerId | null
  setCard: (id: CardId | null) => void
  setPlayer: (id: PlayerId | null) => void
}

export const useHoverTarget = create<HoverStore>((set) => ({
  cardId: null,
  playerId: null,
  setCard: (id) => set({ cardId: id }),
  setPlayer: (id) => set({ playerId: id }),
}))

/** Pointer handlers that report the hovered card / player. */
export function hoverHandlers(kind: 'card' | 'player', id: string) {
  return {
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      if (kind === 'card') useHoverTarget.getState().setCard(id)
      else useHoverTarget.getState().setPlayer(id)
    },
    onPointerLeave: () => {
      const st = useHoverTarget.getState()
      if (kind === 'card' && st.cardId === id) st.setCard(null)
      if (kind === 'player' && st.playerId === id) st.setPlayer(null)
    },
  }
}
