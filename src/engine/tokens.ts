/**
 * Token definitions from Forge token scripts (res/tokenscripts/<name>.txt) or synthesised from the
 * script name (e.g. `r_1_1_goblin`, `c_a_treasure_sac`, `b_1_1_vampire_lifelink`).
 */
import type { CardDef, CardImages, ParsedScript } from './types'
import type { Color } from '@/lib/scryfall'
import { parseScript } from './forge/parse'

const COLOR_LETTER: Record<string, Color> = { w: 'W', u: 'U', b: 'B', r: 'R', g: 'G' }
const COLOR_WORD: Record<string, Color> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }
const KEYWORDS: Record<string, string> = {
  flying: 'Flying', haste: 'Haste', lifelink: 'Lifelink', deathtouch: 'Deathtouch', vigilance: 'Vigilance', trample: 'Trample',
  reach: 'Reach', menace: 'Menace', firststrike: 'First Strike', defender: 'Defender', indestructible: 'Indestructible', hexproof: 'Hexproof',
}

const SPECIAL: Record<string, string> = {
  treasure: 'Name:Treasure Token\nManaCost:no cost\nTypes:Artifact Treasure\nA:AB$ Mana | Cost$ T Sac<1/CARDNAME/this token> | Produced$ Any | Amount$ 1 | SpellDescription$ Add one mana of any color.',
  clue: 'Name:Clue Token\nManaCost:no cost\nTypes:Artifact Clue\nA:AB$ Draw | Cost$ 2 Sac<1/CARDNAME> | NumCards$ 1 | SpellDescription$ Draw a card.',
  food: 'Name:Food Token\nManaCost:no cost\nTypes:Artifact Food\nA:AB$ GainLife | Cost$ 2 T Sac<1/CARDNAME> | LifeAmount$ 3 | SpellDescription$ You gain 3 life.',
  blood: 'Name:Blood Token\nManaCost:no cost\nTypes:Artifact Blood\nA:AB$ Draw | Cost$ 1 T Discard<1/Card> Sac<1/CARDNAME> | NumCards$ 1 | SpellDescription$ Discard a card, then draw a card.',
  gold: 'Name:Gold Token\nManaCost:no cost\nTypes:Artifact Gold\nA:AB$ Mana | Cost$ Sac<1/CARDNAME> | Produced$ Any | SpellDescription$ Add one mana of any color.',
}

/** Forge token scripts of the well-known tokens, by name (also German). */
const NAMED_SCRIPTS: Record<string, string> = {
  treasure: 'c_a_treasure_sac',
  schatz: 'c_a_treasure_sac',
  clue: 'c_a_clue_draw',
  hinweis: 'c_a_clue_draw',
  food: 'c_a_food_sac',
  nahrung: 'c_a_food_sac',
  blood: 'c_a_blood_draw',
  blut: 'c_a_blood_draw',
  gold: 'c_a_gold_sac',
}

/** The Forge token script for a token name such as "Treasure" or "Clue Token" (only the well-known ones). */
export function tokenScriptFor(name: string): string | undefined {
  return NAMED_SCRIPTS[name.trim().toLowerCase().replace(/\s+token$/, '')]
}

/** Build a token script text from a Forge token script name. */
export function synthTokenScriptText(name: string): string {
  const parts = name.toLowerCase().split('_').filter(Boolean)
  for (const [k, text] of Object.entries(SPECIAL)) if (parts.includes(k)) return text
  const colorPart = parts.shift() ?? 'c'
  const colors = [...colorPart].map((ch) => COLOR_LETTER[ch]).filter(Boolean)
  let power: string | undefined
  let toughness: string | undefined
  if (parts.length >= 2 && /^(\d+|x)$/.test(parts[0]) && /^(\d+|x)$/.test(parts[1])) {
    power = parts.shift()!.replace('x', '0')
    toughness = parts.shift()!.replace('x', '0')
  }
  const types: string[] = []
  const kws: string[] = []
  const subtypes: string[] = []
  for (const p of parts) {
    if (p === 'a') types.push('Artifact')
    else if (p === 'e') types.push('Enchantment')
    else if (p === 'l') types.push('Legendary')
    else if (KEYWORDS[p]) kws.push(KEYWORDS[p])
    else if (/^[a-z]+$/.test(p) && !/^(sac|draw|noability|ammo|nosac|tapped)$/.test(p)) subtypes.push(p[0].toUpperCase() + p.slice(1))
  }
  if (power !== undefined) types.push('Creature')
  const displayName = subtypes.join(' ') || 'Token'
  const lines = [
    `Name:${displayName} Token`,
    'ManaCost:no cost',
    colors.length ? `Colors:${colors.map((c) => Object.keys(COLOR_WORD).find((w) => COLOR_WORD[w] === c)).join(',')}` : 'Colors:colorless',
    `Types:${[...types.filter((t) => t === 'Legendary'), ...types.filter((t) => t !== 'Legendary')].join(' ')} ${subtypes.join(' ')}`.trim(),
  ]
  if (power !== undefined) lines.push(`PT:${power}/${toughness}`)
  for (const k of kws) lines.push(`K:${k}`)
  return lines.join('\n')
}

function colorsFromScriptText(text: string): Color[] {
  const m = text.match(/^Colors:(.+)$/m)
  if (!m) return []
  return m[1].split(',').map((w) => COLOR_WORD[w.trim().toLowerCase()]).filter(Boolean)
}

const PLACEHOLDER_IMG: CardImages = { small: '', normal: '', artCrop: '' }

/** CardDef for a token script (parsed text or synthesised). */
export function tokenDefFromText(scriptName: string, text: string | null, image?: CardImages): CardDef {
  const t = text ?? synthTokenScriptText(scriptName)
  const parsed: ParsedScript | null = parseScript(t) ?? parseScript(synthTokenScriptText(scriptName))
  const name = (parsed?.name ?? 'Token').replace(/ Token$/, '')
  const typesRaw = parsed?.types ?? 'Creature'
  // Forge "Types:" has no dash – split card types from subtypes ourselves
  const words = typesRaw.split(/\s+/)
  const cardTypes = new Set(['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Battle'])
  const supers: string[] = words.filter((w) => w === "Legendary" || w === "Snow")
  const types = words.filter((w) => cardTypes.has(w))
  const subs = words.filter((w) => !cardTypes.has(w) && !supers.includes(w))
  const [p, tough] = (parsed?.pt ?? '').split('/')
  const typeLine = `Token ${[...supers, ...types].join(' ')}${subs.length ? ` — ${subs.join(' ')}` : ''}`
  return {
    key: `token:${scriptName}`,
    name,
    scryfallId: '',
    manaCost: '',
    cmc: 0,
    typeLine,
    supertypes: supers,
    types,
    subtypes: subs,
    oracleText: parsed?.abilities.map((a) => a.params.SpellDescription ?? '').filter(Boolean).join('\n') ?? '',
    power: p || undefined,
    toughness: tough || undefined,
    colors: colorsFromScriptText(t),
    colorIdentity: colorsFromScriptText(t),
    keywords: parsed?.keywords.filter((k) => !k.includes(':')) ?? [],
    image: image ?? PLACEHOLDER_IMG,
    layout: 'token',
    set: '',
    rarity: 'common',
    script: parsed,
    isToken: true,
  }
}

/** Token copy of an existing card definition. */
export function copyTokenDef(def: CardDef): CardDef {
  return { ...def, key: `copy:${def.key}`, isToken: true }
}
