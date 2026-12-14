/** Forge games of this device: what Forge does not know (seat profiles, colours, deck names). */
import type { ForgeGameMeta } from './adapter'

const KEY = 'mf-forge-games'

function all(): ForgeGameMeta[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as ForgeGameMeta[]
  } catch {
    return []
  }
}

export function forgeMeta(id: string): ForgeGameMeta | null {
  return all().find((m) => m.id === id) ?? null
}

export function saveForgeMeta(m: ForgeGameMeta) {
  const list = [...all().filter((x) => x.id !== m.id), m].slice(-20)
  localStorage.setItem(KEY, JSON.stringify(list))
}

export const isForgeGame = (id: string) => id.startsWith('forge-')
