/**
 * Local statistics over all your decks for the "Dein Commander-Profil" panel – no network:
 * creature types, play style (mana value, card type mix), printings you chose (eras, sets, own
 * artworks), and colour combinations / themes you have not tried yet.
 */
import { COLORS, colorComboName, type Color } from './scryfall'
import { isBasicLand, type BracketLevel, type Deck, type DeckCard } from '@/store/decks'
import { isChosenPrint } from '@/store/prints'

export interface ProfileStats {
  decks: number
  partnerDecks: number
  creatureTypes: { type: string; cards: number; decks: number }[]
  /** average mana value of the non-land main deck cards */
  avgMv: number
  typeMix: { key: TypeKey; label: string; share: number }[]
  brackets: Record<BracketLevel, number>
  eras: { key: string; label: string; share: number }[]
  topSets: { code: string; name: string; cards: number }[]
  /** eras / sets are based on printings you picked yourself (true) or on all printings (too few picked) */
  fromChosen: boolean
  chosenPrints: number
  ownArtworks: number
  secretLair: number
  foils: number
  /** two- and three-colour identities none of your commanders has */
  untriedColors: { key: string; colors: Color[]; name: string }[]
}

type TypeKey = 'creature' | 'spell' | 'artifact' | 'enchantment' | 'planeswalker' | 'land'
const TYPE_LABELS: Record<TypeKey, string> = {
  creature: 'Kreaturen',
  spell: 'Spontanzauber & Hexereien',
  artifact: 'Artefakte',
  enchantment: 'Verzauberungen',
  planeswalker: 'Planeswalker & Schlachten',
  land: 'Länder',
}

function typeOf(typeLine: string): TypeKey {
  const t = typeLine.split(' // ')[0]
  if (/\bLand\b/.test(t)) return 'land'
  if (/\bCreature\b/.test(t)) return 'creature'
  if (/\b(Planeswalker|Battle)\b/.test(t)) return 'planeswalker'
  if (/\b(Instant|Sorcery)\b/.test(t)) return 'spell'
  if (/\bArtifact\b/.test(t)) return 'artifact'
  if (/\bEnchantment\b/.test(t)) return 'enchantment'
  return 'spell'
}

/** "Legendary Creature — Elf Druid" → ["Elf", "Druid"] (front face only). */
export function creatureTypesOf(typeLine: string): string[] {
  const front = typeLine.split(' // ')[0]
  if (!/\bCreature\b/.test(front)) return []
  const sub = front.split(/\s+[—-]\s+/)[1]
  return sub ? sub.split(/\s+/).filter(Boolean) : []
}

const ERAS: { key: string; label: string; to: number }[] = [
  { key: 'retro', label: 'bis 2003 (alter Rahmen)', to: 2003 },
  { key: 'classic', label: '2003–2014', to: 2015 },
  { key: 'modern', label: '2015–2019', to: 2020 },
  { key: 'new', label: 'ab 2020', to: 9999 },
]

const COMBOS: Color[][] = (() => {
  const out: Color[][] = []
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) out.push([COLORS[i], COLORS[j]])
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) out.push([COLORS[i], COLORS[j], COLORS[k]])
  return out
})()

const identityKey = (cs: Color[]) => COLORS.filter((c) => cs.includes(c)).join('')

export function profileStats(allDecks: Deck[], bracketOf: (d: Deck) => BracketLevel | undefined, favIds: Set<string> = new Set()): ProfileStats {
  const decks = allDecks.filter((d) => d.commanders.length)
  const creature = new Map<string, { cards: number; decks: Set<string> }>()
  const types = new Map<TypeKey, number>()
  type PrintAgg = { eras: Map<string, number>; sets: Map<string, { name: string; cards: number }>; n: number }
  const allPrints: PrintAgg = { eras: new Map(), sets: new Map(), n: 0 }
  const chosen: PrintAgg = { eras: new Map(), sets: new Map(), n: 0 }
  const brackets: Record<BracketLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  const played = new Set<string>()
  let mvSum = 0
  let mvN = 0
  let ownArtworks = 0
  let secretLair = 0
  let foils = 0
  let partnerDecks = 0

  const countPrint = (c: DeckCard, d: Deck) => {
    if (c.custom) ownArtworks += c.qty
    if (c.set === 'sld' || c.set === 'slc' || c.set === 'slu') secretLair += c.qty
    if (c.foil) foils += c.qty
    for (const agg of isChosenPrint(c, d.source, favIds) ? [allPrints, chosen] : [allPrints]) {
      agg.n += c.qty
      const y = parseInt(c.releasedAt ?? '', 10)
      if (!Number.isNaN(y)) {
        const era = ERAS.find((e) => y < e.to)!
        agg.eras.set(era.key, (agg.eras.get(era.key) ?? 0) + c.qty)
      }
      if (!isBasicLand(c.name)) {
        const s = agg.sets.get(c.set) ?? { name: c.setName ?? c.set.toUpperCase(), cards: 0 }
        s.cards += c.qty
        agg.sets.set(c.set, s)
      }
    }
  }

  for (const d of decks) {
    if (d.commanders.length > 1) partnerDecks++
    played.add(identityKey([...new Set(d.commanders.flatMap((c) => c.colorIdentity))]))
    const b = bracketOf(d)
    if (b) brackets[b]++
    for (const c of [...d.commanders, ...d.cards]) {
      countPrint(c, d)
      for (const t of creatureTypesOf(c.typeLine)) {
        const e = creature.get(t) ?? { cards: 0, decks: new Set<string>() }
        e.cards += c.qty
        e.decks.add(d.id)
        creature.set(t, e)
      }
    }
    for (const c of d.cards) {
      const k = typeOf(c.typeLine)
      types.set(k, (types.get(k) ?? 0) + c.qty)
      if (k !== 'land') {
        mvSum += c.cmc * c.qty
        mvN += c.qty
      }
    }
  }

  const typeTotal = [...types.values()].reduce((s, n) => s + n, 0) || 1
  // your own picks say more than automatic default prints – use them once there are enough
  const fromChosen = chosen.n >= 10
  const { eras, sets } = fromChosen ? chosen : allPrints
  const eraTotal = [...eras.values()].reduce((s, n) => s + n, 0) || 1
  return {
    decks: decks.length,
    partnerDecks,
    creatureTypes: [...creature.entries()]
      .map(([type, e]) => ({ type, cards: e.cards, decks: e.decks.size }))
      // types that run through several decks first, then sheer numbers
      .sort((a, b) => b.decks * 8 + b.cards - (a.decks * 8 + a.cards))
      .slice(0, 10),
    avgMv: mvN ? mvSum / mvN : 0,
    typeMix: (Object.keys(TYPE_LABELS) as TypeKey[]).map((key) => ({ key, label: TYPE_LABELS[key], share: (types.get(key) ?? 0) / typeTotal })),
    brackets,
    eras: ERAS.map((e) => ({ key: e.key, label: e.label, share: (eras.get(e.key) ?? 0) / eraTotal })),
    topSets: [...sets.entries()].map(([code, s]) => ({ code, ...s })).sort((a, b) => b.cards - a.cards).slice(0, 6),
    fromChosen,
    chosenPrints: chosen.n,
    ownArtworks,
    secretLair,
    foils,
    untriedColors: COMBOS.filter((cs) => !played.has(identityKey(cs))).map((cs) => ({ key: identityKey(cs), colors: cs, name: colorComboName(cs) })),
  }
}
