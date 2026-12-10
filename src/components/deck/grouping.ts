/**
 * Grouping / sorting of deck entries for the editor (Dreamborn/Moxfield-like views).
 */
import { COLORS } from '@/lib/scryfall'
import { franchiseForSet } from '@/lib/franchises'
import { peekSet } from '@/lib/prints'
import type { DeckCard } from '@/store/deckCard'

export type GroupMode = 'type' | 'cmc' | 'color' | 'set' | 'franchise' | 'category' | 'none'
export type SortMode = 'name' | 'cmc' | 'color' | 'price' | 'set'

export const GROUP_LABELS: Record<GroupMode, string> = {
  type: 'Typ',
  cmc: 'Manawert',
  color: 'Farbe',
  set: 'Set',
  franchise: 'Franchise',
  category: 'Kategorie',
  none: 'Keine',
}
export const SORT_LABELS: Record<SortMode, string> = { name: 'Name', cmc: 'Manawert', color: 'Farbe', price: 'Preis', set: 'Set' }

export const TYPE_ORDER = ['Kreaturen', 'Planeswalker', 'Spontanzauber', 'Hexereien', 'Artefakte', 'Verzauberungen', 'Schlachten', 'Länder', 'Sonstige'] as const

export function primaryType(typeLine: string): (typeof TYPE_ORDER)[number] {
  const t = (typeLine || '').split(' // ')[0]
  if (/\bLand\b/.test(t) && !/\bCreature\b/.test(t)) return 'Länder'
  if (/\bCreature\b/.test(t)) return 'Kreaturen'
  if (/\bPlaneswalker\b/.test(t)) return 'Planeswalker'
  if (/\bBattle\b/.test(t)) return 'Schlachten'
  if (/\bInstant\b/.test(t)) return 'Spontanzauber'
  if (/\bSorcery\b/.test(t)) return 'Hexereien'
  if (/\bArtifact\b/.test(t)) return 'Artefakte'
  if (/\bEnchantment\b/.test(t)) return 'Verzauberungen'
  if (/\bLand\b/.test(t)) return 'Länder'
  return 'Sonstige'
}

const COLOR_GROUP: Record<string, string> = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün' }
const COLOR_GROUP_ORDER = ['Weiß', 'Blau', 'Schwarz', 'Rot', 'Grün', 'Mehrfarbig', 'Farblos', 'Länder']

function colorGroup(c: DeckCard): string {
  if (primaryType(c.typeLine) === 'Länder') return 'Länder'
  const cols = c.colors ?? []
  if (cols.length === 0) return 'Farblos'
  if (cols.length > 1) return 'Mehrfarbig'
  return COLOR_GROUP[cols[0]] ?? 'Farblos'
}

function colorRank(c: DeckCard): number {
  const cols = c.colors ?? []
  if (!cols.length) return 10
  if (cols.length > 1) return 6 + cols.length / 10
  return COLORS.indexOf(cols[0] as (typeof COLORS)[number])
}

export function price(c: DeckCard, currency: 'eur' | 'usd') {
  return (currency === 'usd' ? c.priceUsd ?? c.priceEur : c.priceEur ?? c.priceUsd) ?? 0
}

export function sortCards(list: DeckCard[], mode: SortMode, currency: 'eur' | 'usd', dir: 1 | -1 = 1): DeckCard[] {
  const byName = (a: DeckCard, b: DeckCard) => a.name.localeCompare(b.name) || (a.releasedAt ?? '').localeCompare(b.releasedAt ?? '') || a.set.localeCompare(b.set)
  const cmp: Record<SortMode, (a: DeckCard, b: DeckCard) => number> = {
    name: byName,
    cmc: (a, b) => a.cmc - b.cmc || byName(a, b),
    color: (a, b) => colorRank(a) - colorRank(b) || byName(a, b),
    price: (a, b) => price(a, currency) - price(b, currency) || byName(a, b),
    set: (a, b) => (a.releasedAt ?? '').localeCompare(b.releasedAt ?? '') || a.set.localeCompare(b.set) || byName(a, b),
  }
  return [...list].sort((a, b) => dir * cmp[mode](a, b))
}

export interface CardGroup {
  key: string
  label: string
  /** set code for set/franchise groups (icon) */
  icon?: string
  cards: DeckCard[]
  count: number
}

export function groupCards(list: DeckCard[], mode: GroupMode): CardGroup[] {
  if (mode === 'none') return [{ key: 'all', label: 'Alle Karten', cards: list, count: list.reduce((s, c) => s + c.qty, 0) }]
  const map = new Map<string, CardGroup>()
  for (const c of list) {
    let key: string
    let label: string
    let icon: string | undefined
    switch (mode) {
      case 'type':
        key = label = primaryType(c.typeLine)
        break
      case 'cmc':
        if (primaryType(c.typeLine) === 'Länder') {
          key = 'z-land'
          label = 'Länder'
        } else {
          const v = Math.min(7, Math.floor(c.cmc))
          key = `cmc-${v}`
          label = v >= 7 ? 'Manawert 7+' : `Manawert ${v}`
        }
        break
      case 'color':
        key = label = colorGroup(c)
        break
      case 'set':
        key = c.set
        label = c.setName ?? c.set.toUpperCase()
        icon = c.set
        break
      case 'franchise': {
        const f = franchiseForSet(c.set, peekSet(c.set)?.parent_set_code, c.collector)
        key = f?.id ?? 'zz-other'
        label = f?.name ?? 'Ohne Franchise'
        icon = f?.icon
        break
      }
      case 'category':
        key = label = c.category || primaryType(c.typeLine)
        break
    }
    const g = map.get(key) ?? { key, label, icon, cards: [], count: 0 }
    g.cards.push(c)
    g.count += c.qty
    map.set(key, g)
  }
  const groups = [...map.values()]
  if (mode === 'type') groups.sort((a, b) => TYPE_ORDER.indexOf(a.key as never) - TYPE_ORDER.indexOf(b.key as never))
  else if (mode === 'color') groups.sort((a, b) => COLOR_GROUP_ORDER.indexOf(a.key) - COLOR_GROUP_ORDER.indexOf(b.key))
  else if (mode === 'cmc') groups.sort((a, b) => a.key.localeCompare(b.key, 'de', { numeric: true }))
  else if (mode === 'set') groups.sort((a, b) => (b.cards[0].releasedAt ?? '').localeCompare(a.cards[0].releasedAt ?? ''))
  else groups.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return groups
}
