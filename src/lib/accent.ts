/** Accent colour palettes – the whole UI reads its accent from these CSS variables (see index.css). */
export type AccentId = 'tuerkis' | 'violett' | 'smaragd' | 'platin' | 'kupfer' | 'rubin' | 'gold'

interface Palette {
  label: string
  /** main accent, light accent, deep accent as "r g b" triplets */
  acc: string
  acc2: string
  deep: string
  /** highlight + three facet shades (gem illustrations) */
  hi: string
  d0: string
  d1: string
  d2: string
  /** text colour on accent buttons */
  on: string
}

export const ACCENTS: Record<AccentId, Palette> = {
  tuerkis: { label: 'Türkis', acc: '61 214 198', acc2: '154 240 229', deep: '18 138 128', hi: '#d5fbf6', d0: '#1fb3a5', d1: '#128a80', d2: '#0b5c55', on: '#04201d' },
  violett: { label: 'Violett', acc: '157 140 255', acc2: '199 189 255', deep: '91 72 214', hi: '#e4deff', d0: '#7a68f0', d1: '#5b48d6', d2: '#3a2a9e', on: '#120d2e' },
  smaragd: { label: 'Smaragd', acc: '52 211 153', acc2: '142 240 198', deep: '15 138 95', hi: '#d3fbe9', d0: '#1fae79', d1: '#0f8a5f', d2: '#08583c', on: '#03201a' },
  platin: { label: 'Platin', acc: '159 180 224', acc2: '205 217 245', deep: '90 111 160', hi: '#eef3ff', d0: '#8196c8', d1: '#5a6fa0', d2: '#36456b', on: '#0e1424' },
  kupfer: { label: 'Kupfer', acc: '232 135 90', acc2: '245 180 147', deep: '169 71 42', hi: '#fde0cf', d0: '#cf6a42', d1: '#a9472a', d2: '#6e2a17', on: '#2a0f05' },
  rubin: { label: 'Rubin', acc: '240 86 122', acc2: '255 157 180', deep: '163 32 63', hi: '#ffd9e3', d0: '#d63b61', d1: '#a3203f', d2: '#6b1229', on: '#2b0610' },
  gold: { label: 'Gold', acc: '240 181 74', acc2: '255 213 138', deep: '184 97 29', hi: '#ffe7b5', d0: '#c9762a', d1: '#a9561a', d2: '#7a3a10', on: '#1b1206' },
}

export const DEFAULT_ACCENT: AccentId = 'tuerkis'

export function applyAccent(id: AccentId | undefined): void {
  if (typeof document === 'undefined') return
  const p = ACCENTS[id ?? DEFAULT_ACCENT] ?? ACCENTS[DEFAULT_ACCENT]
  const s = document.documentElement.style
  s.setProperty('--acc-rgb', p.acc)
  s.setProperty('--acc2-rgb', p.acc2)
  s.setProperty('--acc-deep-rgb', p.deep)
  s.setProperty('--acc-hi', p.hi)
  s.setProperty('--acc-d0', p.d0)
  s.setProperty('--acc-d1', p.d1)
  s.setProperty('--acc-d2', p.d2)
  s.setProperty('--on-acc', p.on)
}
