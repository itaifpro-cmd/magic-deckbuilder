/**
 * Oracle-text fallback: synthesises a tiny Forge-style script for cards without a Forge script
 * (e.g. very new cards). Covers the most common simple patterns; everything else stays manual.
 */
import type { CardDef, ForgeAbility, ParsedScript } from './types'

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

function num(w: string | undefined): number | null {
  if (!w) return null
  const l = w.toLowerCase()
  if (/^\d+$/.test(l)) return Number(l)
  return NUM[l] ?? null
}

function ab(kind: ForgeAbility['kind'], api: string, params: Record<string, string>): ForgeAbility {
  return { kind, api, params, raw: `oracle:${api}:${JSON.stringify(params)}` }
}

const TARGET_TYPES: Record<string, string> = {
  creature: 'Creature',
  artifact: 'Artifact',
  enchantment: 'Enchantment',
  planeswalker: 'Planeswalker',
  land: 'Land',
  permanent: 'Permanent',
  'nonland permanent': 'Permanent.nonLand',
  'artifact or enchantment': 'Artifact,Enchantment',
  'creature or planeswalker': 'Creature,Planeswalker',
  'noncreature permanent': 'Permanent.nonCreature',
  'creature an opponent controls': 'Creature.OppCtrl',
  'creature you don\'t control': 'Creature.YouDontCtrl',
  'nonland permanent an opponent controls': 'Permanent.nonLand+OppCtrl',
  'nonland permanent you don\'t control': 'Permanent.nonLand+YouDontCtrl',
}

const COLOR_WORD: Record<string, string> = { white: 'w', blue: 'u', black: 'b', red: 'r', green: 'g', colorless: 'c' }

function manaProduced(text: string): string | null {
  // "{G}{G}" / "{C}" / "one mana of any color" / "{R} or {G}"
  if (/one mana of any color/i.test(text)) return 'Any'
  const syms = [...text.matchAll(/\{([WUBRGC])\}/g)].map((m) => m[1])
  if (!syms.length) return null
  if (/ or /.test(text)) return `Combo ${syms.join(' ')}`
  return syms.join(' ')
}

/** Parse a single effect sentence into a DB-style ability (or null). */
export function parseEffectSentence(sentenceIn: string, selfName: string): ForgeAbility | null {
  const s = sentenceIn
    .replace(new RegExp(selfName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), 'CARDNAME')
    .replace(/\bthis (creature|artifact|enchantment|spell|land|permanent)\b/gi, 'CARDNAME')
    .trim()
    .replace(/\.$/, '')
  let m: RegExpMatchArray | null

  if ((m = s.match(/^(?:you )?draw (a|an|one|two|three|four|five|\d+) cards?$/i))) return ab('DB', 'Draw', { NumCards: String(num(m[1]) ?? 1) })
  if ((m = s.match(/^target player draws (a|one|two|three|four|\d+) cards?$/i))) return ab('DB', 'Draw', { NumCards: String(num(m[1]) ?? 1), ValidTgts: 'Player' })
  if ((m = s.match(/^(?:you )?gain (\d+) life$/i))) return ab('DB', 'GainLife', { LifeAmount: m[1] })
  if ((m = s.match(/^each opponent loses (\d+) life$/i))) return ab('DB', 'LoseLife', { LifeAmount: m[1], Defined: 'Player.Opponent' })
  if ((m = s.match(/^target (player|opponent) loses (\d+) life$/i))) return ab('DB', 'LoseLife', { LifeAmount: m[2], ValidTgts: m[1] === 'player' ? 'Player' : 'Opponent' })
  if ((m = s.match(/^CARDNAME deals (\d+) damage to any target$/i))) return ab('DB', 'DealDamage', { NumDmg: m[1], ValidTgts: 'Any' })
  if ((m = s.match(/^CARDNAME deals (\d+) damage to target (creature|player|opponent|creature or planeswalker|player or planeswalker|planeswalker)$/i))) {
    const map: Record<string, string> = { creature: 'Creature', player: 'Player', opponent: 'Opponent', 'creature or planeswalker': 'Creature,Planeswalker', 'player or planeswalker': 'Player,Planeswalker', planeswalker: 'Planeswalker' }
    return ab('DB', 'DealDamage', { NumDmg: m[1], ValidTgts: map[m[2].toLowerCase()] })
  }
  if ((m = s.match(/^CARDNAME deals (\d+) damage to each opponent$/i))) return ab('DB', 'DealDamage', { NumDmg: m[1], Defined: 'Player.Opponent' })
  if ((m = s.match(/^CARDNAME deals (\d+) damage to each creature$/i))) return ab('DB', 'DamageAll', { NumDmg: m[1], ValidCards: 'Creature' })
  if ((m = s.match(/^destroy target (.+?)$/i)) && TARGET_TYPES[m[1].toLowerCase()]) return ab('DB', 'Destroy', { ValidTgts: TARGET_TYPES[m[1].toLowerCase()] })
  if ((m = s.match(/^exile target (.+?)$/i)) && TARGET_TYPES[m[1].toLowerCase()])
    return ab('DB', 'ChangeZone', { ValidTgts: TARGET_TYPES[m[1].toLowerCase()], Origin: 'Battlefield', Destination: 'Exile' })
  if ((m = s.match(/^return target (.+?) to its owner's hand$/i)) && TARGET_TYPES[m[1].toLowerCase()])
    return ab('DB', 'ChangeZone', { ValidTgts: TARGET_TYPES[m[1].toLowerCase()], Origin: 'Battlefield', Destination: 'Hand' })
  if (/^destroy all creatures$/i.test(s)) return ab('DB', 'DestroyAll', { ValidCards: 'Creature' })
  if (/^destroy all (nonland permanents)$/i.test(s)) return ab('DB', 'DestroyAll', { ValidCards: 'Permanent.nonLand' })
  if (/^counter target spell$/i.test(s)) return ab('DB', 'Counter', { TargetType: 'Spell', ValidTgts: 'Card' })
  if ((m = s.match(/^counter target (creature|noncreature) spell$/i))) return ab('DB', 'Counter', { TargetType: 'Spell', ValidTgts: m[1] === 'creature' ? 'Creature' : 'Card.nonCreature' })
  if ((m = s.match(/^scry (\d+)$/i))) return ab('DB', 'Scry', { ScryNum: m[1] })
  if ((m = s.match(/^surveil (\d+)$/i))) return ab('DB', 'Surveil', { Amount: m[1] })
  if ((m = s.match(/^put (a|one|two|three|\d+) \+1\/\+1 counters? on target creature$/i))) return ab('DB', 'PutCounter', { CounterType: 'P1P1', CounterNum: String(num(m[1]) ?? 1), ValidTgts: 'Creature' })
  if ((m = s.match(/^put (a|one|two|three|\d+) \+1\/\+1 counters? on CARDNAME$/i))) return ab('DB', 'PutCounter', { CounterType: 'P1P1', CounterNum: String(num(m[1]) ?? 1), Defined: 'Self' })
  if ((m = s.match(/^target creature gets ([+-]\d+)\/([+-]\d+) until end of turn$/i))) return ab('DB', 'Pump', { NumAtt: m[1], NumDef: m[2], ValidTgts: 'Creature' })
  if ((m = s.match(/^creatures you control get ([+-]\d+)\/([+-]\d+) until end of turn$/i))) return ab('DB', 'PumpAll', { NumAtt: m[1], NumDef: m[2], ValidCards: 'Creature.YouCtrl' })
  if (/^search your library for a basic land card, put it onto the battlefield tapped, then shuffle$/i.test(s))
    return ab('DB', 'ChangeZone', { Origin: 'Library', Destination: 'Battlefield', ChangeType: 'Land.Basic', ChangeNum: '1', Tapped: 'True' })
  if (/^search your library for a basic land card, reveal it, put it into your hand, then shuffle$/i.test(s))
    return ab('DB', 'ChangeZone', { Origin: 'Library', Destination: 'Hand', ChangeType: 'Land.Basic', ChangeNum: '1' })
  if ((m = s.match(/^create (a|an|one|two|three|four|five|\d+) (tapped )?(treasure|clue|food|blood|map) tokens?$/i))) {
    const map: Record<string, string> = { treasure: 'c_a_treasure_sac', clue: 'c_a_clue_draw', food: 'c_a_food_sac', blood: 'c_a_blood_draw', map: 'c_a_map_sac_explore' }
    return ab('DB', 'Token', { TokenScript: map[m[3].toLowerCase()], TokenAmount: String(num(m[1]) ?? 1), TokenTapped: m[2] ? 'True' : 'False' })
  }
  if ((m = s.match(/^create (a|an|one|two|three|four|five|\d+) (tapped )?(\d+)\/(\d+) ((?:white|blue|black|red|green|colorless)(?:(?:,| and) (?:white|blue|black|red|green))*) (.+?) (?:artifact )?creature tokens?(?: with (\w+(?: \w+)?))?$/i))) {
    const colors = m[5].toLowerCase().split(/,| and /).map((c) => COLOR_WORD[c.trim()] ?? '').join('')
    const name = m[6].toLowerCase().replace(/[^a-z]+/g, '_')
    const kw = m[7] ? `_${m[7].toLowerCase().replace(/[^a-z]+/g, '')}` : ''
    return ab('DB', 'Token', { TokenScript: `${colors || 'c'}_${m[3]}_${m[4]}_${name}${kw}`, TokenAmount: String(num(m[1]) ?? 1), TokenTapped: m[2] ? 'True' : 'False' })
  }
  if ((m = s.match(/^each player draws (a|one|two|three|\d+) cards?$/i))) return ab('DB', 'Draw', { NumCards: String(num(m[1]) ?? 1), Defined: 'Player' })
  if ((m = s.match(/^target opponent discards (a|one|two|\d+) cards?$/i))) return ab('DB', 'Discard', { NumCards: String(num(m[1]) ?? 1), Mode: 'TgtChoose', ValidTgts: 'Opponent' })
  if ((m = s.match(/^mill (a|one|two|three|\d+) cards?$/i))) return ab('DB', 'Mill', { NumCards: String(num(m[1]) ?? 1), Defined: 'You' })
  return null
}

/** Chain several DB abilities via synthetic SVars. Returns the head ability and fills svars. */
function chain(head: ForgeAbility, rest: ForgeAbility[], svars: Record<string, string>, prefix: string): ForgeAbility {
  const all = [head, ...rest]
  for (let i = all.length - 1; i >= 1; i--) {
    const name = `${prefix}${i}`
    svars[name] = rawOf(all[i])
    all[i - 1].params.SubAbility = name
  }
  return head
}

/** Serialise an ability back into Forge line syntax so it can live in svars. */
export function rawOf(a: ForgeAbility): string {
  return [`${a.kind}$ ${a.api}`, ...Object.entries(a.params).map(([k, v]) => `${k}$ ${v}`)].join(' | ')
}

function effectChain(text: string, selfName: string): ForgeAbility[] | null {
  const sentences = text
    .replace(/\([^)]*\)/g, '')
    .split(/\.\s+|\. ?$|, then /)
    .map((x) => x.trim())
    .filter(Boolean)
  const out: ForgeAbility[] = []
  for (const sen of sentences) {
    // "X and Y" compound like "Draw a card and gain 2 life" – try split on " and you "
    const parts = sen.split(/ and you (?=gain|draw)/i)
    for (const p of parts) {
      const a = parseEffectSentence(p, selfName)
      if (!a) return out.length ? out : null
      out.push(a)
    }
  }
  return out.length ? out : null
}

const EVERGREEN = new Set([
  'Flying', 'Reach', 'Trample', 'Deathtouch', 'Lifelink', 'First strike', 'Double strike', 'Vigilance', 'Haste', 'Menace',
  'Indestructible', 'Hexproof', 'Shroud', 'Defender', 'Flash', 'Infect', 'Wither', 'Prowess',
])

export function oracleFallback(def: CardDef, face: 0 | 1): ParsedScript | null {
  const name = face === 1 && def.back ? def.back.name : def.name.split(' // ')[0]
  const text = face === 1 && def.back ? def.back.oracleText : def.oracleText.split('\n//\n')[0]
  const typeLine = face === 1 && def.back ? def.back.typeLine : def.typeLine
  const script: ParsedScript = { name, keywords: [], abilities: [], triggers: [], statics: [], replacements: [], svars: {} }
  for (const k of def.keywords ?? []) {
    const norm = k.charAt(0).toUpperCase() + k.slice(1).toLowerCase()
    if (EVERGREEN.has(norm)) script.keywords.push(norm === 'First strike' ? 'First Strike' : norm === 'Double strike' ? 'Double Strike' : norm)
  }
  let lineNo = 0
  for (const rawLine of (text || '').split('\n')) {
    const line = rawLine.replace(/\([^)]*\)/g, '').trim()
    if (!line) continue
    lineNo++
    let m: RegExpMatchArray | null
    if ((m = line.match(/^\{T\}: (Add .+)$/))) {
      const produced = manaProduced(m[1])
      if (produced) script.abilities.push(ab('AB', 'Mana', { Cost: 'T', Produced: produced }))
      continue
    }
    if (/^(Equip) \{(\d+)\}$/.test(line)) {
      const n = line.match(/\{(\d+)\}/)![1]
      script.keywords.push(`Equip:${n}`)
      continue
    }
    if ((m = line.match(/^Enchant (creature|permanent|artifact|land|player)$/i))) {
      script.keywords.push(`Enchant:${m[1][0].toUpperCase()}${m[1].slice(1)}`)
      continue
    }
    if ((m = line.match(/^(?:When|Whenever) (?:CARDNAME|this creature|this artifact|this enchantment|this permanent|this land|.+?) enters(?: the battlefield)?(?: under your control)?, (.+)$/i)) && (line.includes(name) || /this (creature|artifact|enchantment|permanent|land)/i.test(line))) {
      const eff = effectChain(m[1], name)
      if (eff) {
        const exe = `FBTrig${lineNo}`
        const head = chain(eff[0], eff.slice(1), script.svars, `${exe}_`)
        script.svars[exe] = rawOf(head)
        script.triggers.push({ Mode: 'ChangesZone', Origin: 'Any', Destination: 'Battlefield', ValidCard: 'Card.Self', Execute: exe, TriggerDescription: line })
      }
      continue
    }
    if ((m = line.match(/^At the beginning of your upkeep, (.+)$/i))) {
      const eff = effectChain(m[1], name)
      if (eff) {
        const exe = `FBTrig${lineNo}`
        script.svars[exe] = rawOf(chain(eff[0], eff.slice(1), script.svars, `${exe}_`))
        script.triggers.push({ Mode: 'Phase', Phase: 'Upkeep', ValidPlayer: 'You', TriggerZones: 'Battlefield', Execute: exe, TriggerDescription: line })
      }
      continue
    }
    if ((m = line.match(/^Creatures you control get \+(\d+)\/\+(\d+)\.?$/i))) {
      script.statics.push({ Mode: 'Continuous', Affected: 'Creature.YouCtrl', AddPower: m[1], AddToughness: m[2] })
      continue
    }
    if (/Instant|Sorcery/.test(typeLine)) {
      const eff = effectChain(line, name)
      if (eff && !script.abilities.some((a) => a.kind === 'SP')) {
        const head = chain({ ...eff[0], kind: 'SP' }, eff.slice(1), script.svars, 'FBSpell_')
        script.abilities.push(head)
      }
    }
  }
  if (!script.keywords.length && !script.abilities.length && !script.triggers.length && !script.statics.length) {
    return { ...script, svars: { ...script.svars, __synthetic: 'empty' } }
  }
  script.svars.__synthetic = 'oracle'
  return script
}
