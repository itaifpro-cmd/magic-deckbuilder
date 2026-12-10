/**
 * Local commander recommender for the KI-Deckberater – works without any API key.
 * Candidates come from EDHREC (theme lists, colour lists, franchise set pages), get scored by
 * play-style match (EDHREC theme rank + rules-text heuristics), colours, priorities, popularity
 * and the user's saved decks, and every pick carries human-readable reasons.
 */
import { getCardsByIds, type Color, type ScryfallCard } from '@/lib/scryfall'
import { getCommanderList, getSetCommanders, type EdhrecBracket, type EdhrecListCard } from '@/lib/edhrec'
import { getFranchise } from '@/lib/franchises'

export interface PlayStyle {
  id: string
  label: string
  desc: string
  /** EDHREC tag slug with a working page */
  tag?: string
  /** rules-text / type-line heuristic */
  match: RegExp
}

export const PLAY_STYLES: PlayStyle[] = [
  { id: 'aggro', label: 'Aggro', desc: 'Schnell angreifen, früh Druck machen', tag: 'aggro', match: /haste|double strike|attacks|combat damage|additional combat/i },
  { id: 'control', label: 'Kontrolle', desc: 'Antworten, Counter, Board im Griff', tag: 'control', match: /counter target|destroy target|exile target|can't cast|return target .* to its owner's hand/i },
  { id: 'combo', label: 'Combo', desc: 'Mit wenigen Karten plötzlich gewinnen', tag: 'combo', match: /untap|copy|whenever you cast|infinite|storm/i },
  { id: 'value', label: 'Value', desc: 'Karten ziehen, Ressourcen anhäufen', tag: 'card-draw', match: /draw (a|two|three|that many|cards?)|card advantage|look at the top/i },
  { id: 'tribal', label: 'Tribal', desc: 'Ein Kreaturentyp im Mittelpunkt', match: /creature type|of the chosen type|other .*s you control get/i },
  { id: 'spellslinger', label: 'Spellslinger', desc: 'Spontanzauber & Hexereien', tag: 'spellslinger', match: /instant or sorcery|noncreature spell|whenever you cast an instant/i },
  { id: 'voltron', label: 'Voltron', desc: 'Commander groß machen, Commander-Schaden', tag: 'voltron', match: /equip|aura|equipped creature|enchanted creature|attach/i },
  { id: 'tokens', label: 'Tokens', desc: 'Breites Board aus Spielsteinen', tag: 'tokens', match: /create .*token|tokens? you control/i },
  { id: 'aristocrats', label: 'Aristocrats', desc: 'Opfern & von Toden profitieren', tag: 'aristocrats', match: /sacrifice|dies|whenever .* creature you control dies/i },
  { id: 'landfall', label: 'Landfall', desc: 'Länder spielen lohnt sich', tag: 'landfall', match: /landfall|land enters|play an additional land|lands you control/i },
  { id: 'counters', label: '+1/+1-Marken', desc: 'Marken verteilen und verdoppeln', tag: 'plus-1-plus-1-counters', match: /\+1\/\+1 counter|proliferate/i },
  { id: 'reanimator', label: 'Reanimator', desc: 'Aus dem Friedhof zurückholen', tag: 'reanimator', match: /from (a|your) graveyard (on)?to the battlefield|return .* from your graveyard|mill/i },
  { id: 'artifacts', label: 'Artefakte', desc: 'Artefakt-Synergien', tag: 'artifacts', match: /artifact/i },
  { id: 'enchantments', label: 'Verzauberungen', desc: 'Enchantress-Motor', tag: 'enchantress', match: /enchantment/i },
  { id: 'lifegain', label: 'Lebenspunkte', desc: 'Leben gewinnen als Waffe', tag: 'lifegain', match: /gain .* life|lifelink|whenever you gain life/i },
  { id: 'blink', label: 'Blink', desc: 'Kreaturen ein- und ausblenden', tag: 'blink', match: /exile .* return .* (to|onto) the battlefield|enters the battlefield|enters,/i },
  { id: 'mill', label: 'Mill', desc: 'Bibliotheken leeren', tag: 'mill', match: /mill|library into .* graveyard/i },
  { id: 'grouphug', label: 'Group Hug & Politik', desc: 'Allen helfen, Deals machen', tag: 'politics', match: /each player|each opponent may|vote|goad|monarch|target opponent draws/i },
  { id: 'stax', label: 'Stax', desc: 'Gegner ausbremsen', tag: 'stax', match: /can't|don't untap|costs? \{?\d\}? more|players can't/i },
  { id: 'bigmana', label: 'Big Mana / Ramp', desc: 'Viel Mana, riesige Zauber', tag: 'ramp', match: /add \{|search your library for .* land|mana value \d or greater/i },
]

export const TRIBES: { id: string; label: string; type: string; tag: string }[] = [
  { id: 'dragons', label: 'Drachen', type: 'Dragon', tag: 'dragons' },
  { id: 'elves', label: 'Elfen', type: 'Elf', tag: 'elves' },
  { id: 'zombies', label: 'Zombies', type: 'Zombie', tag: 'zombies' },
  { id: 'vampires', label: 'Vampire', type: 'Vampire', tag: 'vampires' },
  { id: 'goblins', label: 'Goblins', type: 'Goblin', tag: 'goblins' },
  { id: 'merfolk', label: 'Meervolk', type: 'Merfolk', tag: 'merfolk' },
  { id: 'angels', label: 'Engel', type: 'Angel', tag: 'angels' },
  { id: 'dinosaurs', label: 'Dinosaurier', type: 'Dinosaur', tag: 'dinosaurs' },
  { id: 'cats', label: 'Katzen', type: 'Cat', tag: 'cats' },
  { id: 'rats', label: 'Ratten', type: 'Rat', tag: 'rats' },
  { id: 'wizards', label: 'Zauberer', type: 'Wizard', tag: 'wizards' },
  { id: 'knights', label: 'Ritter', type: 'Knight', tag: 'knights' },
  { id: 'pirates', label: 'Piraten', type: 'Pirate', tag: 'pirates' },
  { id: 'slivers', label: 'Slivers', type: 'Sliver', tag: 'slivers' },
  { id: 'squirrels', label: 'Eichhörnchen', type: 'Squirrel', tag: 'squirrels' },
]

export const PRIORITIES = [
  { id: 'interaction', label: 'Viel Interaktion', desc: 'Gegnern etwas entgegensetzen', match: /destroy|exile|counter target|return target|deals? \d+ damage to (any|target)/i },
  { id: 'draw', label: 'Kartenvorteil', desc: 'Nie ohne Handkarten', match: /draw/i },
  { id: 'fast', label: 'Schnell gewinnen', desc: 'Kurze Partien', match: /haste|double strike|extra combat|infect|commander damage/i },
  { id: 'simple', label: 'Einfach zu spielen', desc: 'Klarer Plan, wenig Rechnen' },
  { id: 'unique', label: 'Ausgefallen', desc: 'Nicht der 100. Atraxa' },
  { id: 'popular', label: 'Bewährt & stark', desc: 'Viele Decks, gute Daten' },
  { id: 'politics', label: 'Politik & Multiplayer', desc: 'Deals, Group Hug, Goad', match: /each player|vote|goad|monarch|each opponent may/i },
] as const

export type Budget = 'low' | 'mid' | 'high' | 'any'
export const BUDGETS: { id: Budget; label: string; desc: string }[] = [
  { id: 'low', label: 'Budget', desc: 'bis ca. 75 €' },
  { id: 'mid', label: 'Mittel', desc: 'ca. 75–300 €' },
  { id: 'high', label: 'Ohne Limit', desc: 'High-End' },
  { id: 'any', label: 'Egal', desc: '' },
]

export interface AdvisorAnswers {
  styles: string[]
  tribe?: string
  priorities: string[]
  franchise: string
  colors: Color[]
  /** 'exact' | 'atMost' | 'any' */
  colorMode: 'exact' | 'atMost' | 'any'
  budget: Budget
  bracket: EdhrecBracket | ''
  notes: Record<string, string>
  useDecks: boolean
}

export function emptyAnswers(): AdvisorAnswers {
  return { styles: [], priorities: [], franchise: '', colors: [], colorMode: 'any', budget: 'any', bracket: '', notes: {}, useDecks: true }
}

export interface Recommendation {
  card: ScryfallCard
  edhrec?: EdhrecListCard
  score: number
  reasons: string[]
  /** EDHREC average-deck variant to show/take over */
  variant?: string
  variantLabel?: string
}

const ORDER = 'WUBRG'
const sortColors = (c: string[]) => ORDER.split('').filter((x) => c.includes(x)).join('')

/** Free text → extra styles/tribes ("ich mag Drachen und Tokens"). */
function stylesFromText(text: string): { styles: string[]; tribe?: string } {
  const t = text.toLowerCase()
  const styles = PLAY_STYLES.filter((s) => t.includes(s.label.toLowerCase()) || (s.tag && t.includes(s.tag.replace(/-/g, ' ')))).map((s) => s.id)
  const tribe = TRIBES.find((x) => t.includes(x.label.toLowerCase()) || t.includes(x.type.toLowerCase()))?.id
  return { styles, tribe }
}

export async function recommendCommanders(a: AdvisorAnswers, ownCommanders: string[] = [], onStep?: (msg: string) => void): Promise<Recommendation[]> {
  const fromText = stylesFromText(Object.values(a.notes).join(' '))
  const styleIds = [...new Set([...a.styles, ...fromText.styles])]
  const tribeId = a.tribe ?? fromText.tribe
  const styles = PLAY_STYLES.filter((s) => styleIds.includes(s.id))
  const tribe = TRIBES.find((t) => t.id === tribeId)
  const exactColors = a.colorMode === 'exact' && a.colors.length ? a.colors : undefined

  // ---- 1. candidate pool
  const pool = new Map<string, { list: EdhrecListCard; styleRanks: Map<string, number> }>()
  const add = (c: EdhrecListCard, styleId?: string, rank?: number) => {
    if (!c.id) return
    const e = pool.get(c.name) ?? { list: c, styleRanks: new Map() }
    if (c.numDecks > e.list.numDecks) e.list = c
    if (styleId && rank) e.styleRanks.set(styleId, Math.min(rank, e.styleRanks.get(styleId) ?? 999))
    pool.set(c.name, e)
  }
  const franchise = a.franchise ? getFranchise(a.franchise) : undefined
  if (franchise) {
    onStep?.(`Lade Commander aus ${franchise.name} …`)
    const lists = await Promise.allSettled(franchise.sets.map((s) => getSetCommanders(s)))
    for (const r of lists) if (r.status === 'fulfilled') r.value.forEach((c) => add(c))
  } else {
    const tags = [...styles.filter((s) => s.tag).map((s) => ({ id: s.id, tag: s.tag! })), ...(tribe ? [{ id: 'tribal', tag: tribe.tag }] : [])]
    if (tags.length) {
      onStep?.('Suche Top-Commander für deinen Spielstil …')
      const lists = await Promise.allSettled(tags.map((t) => getCommanderList({ theme: t.tag, colors: exactColors })))
      lists.forEach((r, i) => r.status === 'fulfilled' && r.value.forEach((c, j) => add(c, tags[i].id, j + 1)))
    }
    if (pool.size < 24) {
      onStep?.('Ergänze beliebte Commander …')
      const base = await getCommanderList(exactColors ? { colors: exactColors, bracket: a.bracket || undefined } : { timeframe: 'year' }).catch(() => [] as EdhrecListCard[])
      base.forEach((c) => add(c))
    }
  }
  if (!pool.size) return []

  // ---- 2. card data (colour identity, rules text)
  onStep?.('Prüfe Farben und Kartentexte …')
  const entries = [...pool.values()]
  const cards = await getCardsByIds(entries.map((e) => e.list.id!))
  const byId = new Map(cards.map((c) => [c.id, c]))
  const want = sortColors(a.colors)
  const own = new Set(ownCommanders)
  const maxDecks = Math.max(...entries.map((e) => e.list.numDecks), 1)

  // ---- 3. scoring
  const out: Recommendation[] = []
  for (const e of entries) {
    const card = byId.get(e.list.id!)
    if (!card) continue
    const id = sortColors(card.color_identity)
    if (a.colorMode === 'exact' && a.colors.length && id !== want) continue
    if (a.colorMode === 'atMost' && a.colors.length && ![...id].every((c) => want.includes(c))) continue
    const text = `${card.type_line}\n${card.oracle_text ?? card.card_faces?.map((f) => `${f.type_line}\n${f.oracle_text}`).join('\n') ?? ''}`
    const reasons: string[] = []
    let score = 0

    for (const s of styles) {
      if (s.id === 'tribal' && tribe) continue // covered by the tribe below
      const rank = e.styleRanks.get(s.id)
      if (rank) {
        score += 30 + Math.max(0, 25 - rank) * 2
        reasons.push(`Top-Commander für ${s.label} (#${rank})`)
      } else if (s.match.test(text)) {
        score += 18
        reasons.push(`Kartentext passt zu ${s.label}`)
      }
    }
    if (tribe) {
      const rank = e.styleRanks.get('tribal')
      if (rank || new RegExp(`\\b${tribe.type}s?\\b`, 'i').test(text)) {
        score += rank ? 30 + Math.max(0, 25 - rank) * 2 : 22
        reasons.push(`${tribe.label}-Commander${rank ? ` (#${rank})` : ''}`)
      }
    }
    if (styles.length && !reasons.length) score -= 15

    for (const pid of a.priorities) {
      const p = PRIORITIES.find((x) => x.id === pid)
      if (!p) continue
      if ('match' in p && p.match && p.match.test(text)) {
        score += 8
        reasons.push(p.label)
      }
      if (pid === 'simple') {
        const len = (card.oracle_text ?? '').length
        if (len < 260 && card.color_identity.length <= 2) {
          score += 10
          reasons.push('Leicht zu spielen')
        } else if (len > 450) score -= 6
      }
      if (pid === 'unique') score += e.list.numDecks < maxDecks * 0.15 ? 12 : -4
      if (pid === 'popular') score += Math.round((e.list.numDecks / maxDecks) * 14)
    }
    if (franchise) reasons.push(`Aus ${franchise.name}`)
    if (a.colors.length && a.colorMode !== 'any') reasons.push(a.colorMode === 'exact' ? 'Genau deine Farben' : 'In deinen Farben')
    // popularity = data quality of the average deck
    score += Math.round(Math.log10(1 + e.list.numDecks) * 4)
    if (own.has(card.name)) {
      score -= 40
      reasons.push('Hast du schon als Deck')
    }
    if (a.budget === 'low' && Number(card.prices?.eur ?? 0) > 15) score -= 6

    if (!reasons.length) reasons.push(`Beliebt: einer der meistgebauten Commander`)
    const firstStyle = styles.find((s) => s.tag && e.styleRanks.has(s.id))
    const variant = a.budget === 'low' ? 'budget' : a.budget === 'high' ? 'expensive' : a.bracket || firstStyle?.tag || undefined
    const variantLabel = a.budget === 'low' ? 'Budget' : a.budget === 'high' ? 'High-End' : a.bracket ? `Bracket ${a.bracket}` : firstStyle?.label
    out.push({ card, edhrec: e.list, score, reasons: [...new Set(reasons)], variant, variantLabel })
  }
  return out.sort((x, y) => y.score - x.score).slice(0, 12)
}

/** Compact text summary of the answers (for prompts and the result header). */
export function describeAnswers(a: AdvisorAnswers): string[] {
  const out: string[] = []
  const styles = PLAY_STYLES.filter((s) => a.styles.includes(s.id)).map((s) => s.label)
  if (styles.length) out.push(`Spielstil: ${styles.join(', ')}${a.tribe ? ` (${TRIBES.find((t) => t.id === a.tribe)?.label})` : ''}`)
  const prios = PRIORITIES.filter((p) => a.priorities.includes(p.id)).map((p) => p.label)
  if (prios.length) out.push(`Prioritäten: ${prios.join(', ')}`)
  if (a.franchise) out.push(`Franchise/Ästhetik: ${getFranchise(a.franchise)?.name ?? a.franchise}`)
  if (a.colors.length && a.colorMode !== 'any') out.push(`Farben: ${a.colorMode === 'exact' ? 'genau' : 'höchstens'} ${a.colors.join('')}`)
  if (a.budget !== 'any') out.push(`Budget: ${BUDGETS.find((b) => b.id === a.budget)?.label} (${BUDGETS.find((b) => b.id === a.budget)?.desc})`)
  if (a.bracket) out.push(`Bracket: ${a.bracket}`)
  for (const [k, v] of Object.entries(a.notes)) if (v.trim()) out.push(`Notiz (${k}): ${v.trim()}`)
  return out
}
