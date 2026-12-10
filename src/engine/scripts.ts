/**
 * Effective card scripts: the Forge script if available, otherwise a small script synthesised
 * from the oracle text, plus abilities derived from keywords (Equip, Cycling, …).
 */
import type { CardDef, ForgeAbility, ParsedScript } from './types'
import { oracleFallback } from './oracleFallback'

const fallbackCache = new Map<string, ParsedScript | null>()
const tableCache = new WeakMap<ParsedScript, ForgeAbility[]>()

/** Script for a face (0 = front, 1 = back/adventure/right half). */
export function scriptOf(def: CardDef, face: 0 | 1 = 0): ParsedScript | null {
  if (def.script) {
    if (face === 1) return def.script.faces?.[0] ?? null
    return def.script
  }
  const key = `${def.key}#${face}`
  if (fallbackCache.has(key)) return fallbackCache.get(key) ?? null
  const fb = oracleFallback(def, face)
  fallbackCache.set(key, fb)
  return fb
}

/** True if a real Forge script was found for the card. */
export function hasForgeScript(def: CardDef): boolean {
  return !!def.script
}

/**
 * Ability table of a face: all `A:` abilities followed by abilities synthesised from keywords.
 * `abilityIndex` values used in actions refer to this table.
 */
export function abilityTable(script: ParsedScript | null): ForgeAbility[] {
  if (!script) return []
  const hit = tableCache.get(script)
  if (hit) return hit
  const out: ForgeAbility[] = [...script.abilities]
  for (const kw of script.keywords) {
    const [name, arg, ...rest] = kw.split(':')
    if (name === 'Equip') {
      const extra = rest.join(':')
      const valid = /Legendary/.test(extra) ? 'Creature.Legendary+YouCtrl' : 'Creature.YouCtrl'
      out.push({
        kind: 'AB',
        api: 'Attach',
        params: { Cost: arg ?? '0', ValidTgts: valid, SorcerySpeed: 'True', Equip: 'True', SpellDescription: `Ausrüsten {${arg ?? 0}}` },
        raw: `synthetic:equip:${arg}`,
      })
    } else if (name === 'Cycling') {
      out.push({
        kind: 'AB',
        api: 'Draw',
        params: { Cost: `${arg ?? '2'} Discard<1/CARDNAME>`, ActivationZone: 'Hand', NumCards: '1', SpellDescription: `Umwandlung {${arg ?? 2}}` },
        raw: `synthetic:cycling:${arg}`,
      })
    }
  }
  tableCache.set(script, out)
  return out
}

/** The spell ability (first `SP$`) of a face, if any. */
export function spellAbility(script: ParsedScript | null): { ability: ForgeAbility; index: number } | null {
  if (!script) return null
  const idx = script.abilities.findIndex((a) => a.kind === 'SP')
  return idx >= 0 ? { ability: script.abilities[idx], index: idx } : null
}

/** Keyword argument, e.g. `keywordArg(script, 'Flashback')` → "2 R". */
export function keywordArg(script: ParsedScript | null, name: string): string | undefined {
  if (!script) return undefined
  for (const k of script.keywords) {
    const i = k.indexOf(':')
    const head = i >= 0 ? k.slice(0, i) : k
    if (head === name) return i >= 0 ? k.slice(i + 1) : ''
  }
  return undefined
}
