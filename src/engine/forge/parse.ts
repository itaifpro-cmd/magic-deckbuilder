/**
 * Parser for Forge card scripts (https://github.com/Card-Forge/forge, cardsfolder/*.txt).
 *
 *   Name:Lightning Bolt
 *   ManaCost:R
 *   Types:Instant
 *   A:SP$ DealDamage | ValidTgts$ Any | NumDmg$ 3 | SpellDescription$ …
 *   SVar:DBDraw:DB$ Draw | NumCards$ 1
 *   T:Mode$ ChangesZone | Origin$ Any | Destination$ Battlefield | ValidCard$ Card.Self | Execute$ TrigDraw
 *   ALTERNATE            <- separates faces (DFC / adventure / split)
 */
import type { ForgeAbility, ParsedScript } from '../types'

/** Split `Key$ Value | Key$ Value` into a record. */
export function parseParams(line: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of line.split('|')) {
    const seg = part.trim()
    if (!seg) continue
    const i = seg.indexOf('$')
    if (i < 0) {
      out[seg] = 'True'
      continue
    }
    out[seg.slice(0, i).trim()] = seg.slice(i + 1).trim()
  }
  return out
}

const abilityCache = new Map<string, ForgeAbility | null>()

/** Parse an ability line (`SP$ Api | …`, `AB$ Api | …`, `DB$ Api | …`). */
export function parseAbility(raw: string): ForgeAbility | null {
  const hit = abilityCache.get(raw)
  if (hit !== undefined) return hit
  const params = parseParams(raw)
  let kind: ForgeAbility['kind'] | null = null
  let api = ''
  for (const k of ['SP', 'AB', 'DB'] as const) {
    if (params[k] !== undefined) {
      kind = k
      api = params[k]
      delete params[k]
      break
    }
  }
  const res = kind ? { kind, api, params, raw } : null
  abilityCache.set(raw, res)
  return res
}

function parseFace(lines: string[]): ParsedScript {
  const s: ParsedScript = { name: '', keywords: [], abilities: [], triggers: [], statics: [], replacements: [], svars: {} }
  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '')
    if (!line.trim() || line.startsWith('#')) continue
    const i = line.indexOf(':')
    if (i < 0) continue
    const key = line.slice(0, i)
    const val = line.slice(i + 1)
    switch (key) {
      case 'Name':
        s.name = val.trim()
        break
      case 'ManaCost':
        s.manaCost = val.trim()
        break
      case 'Types':
        s.types = val.trim()
        break
      case 'PT':
        s.pt = val.trim()
        break
      case 'Loyalty':
        s.loyalty = val.trim()
        break
      case 'K':
        s.keywords.push(val.trim())
        break
      case 'A': {
        const a = parseAbility(val)
        if (a) s.abilities.push(a)
        break
      }
      case 'T':
        s.triggers.push(parseParams(val))
        break
      case 'S':
        s.statics.push(parseParams(val))
        break
      case 'R':
        s.replacements.push(parseParams(val))
        break
      case 'SVar': {
        const j = val.indexOf(':')
        if (j > 0) s.svars[val.slice(0, j)] = val.slice(j + 1)
        break
      }
      case 'Oracle':
        s.oracle = val.replace(/\\n/g, '\n')
        break
      default:
        break
    }
  }
  return s
}

export function parseScript(text: string): ParsedScript | null {
  if (!text || /^404/.test(text.trim())) return null
  const lines = text.split('\n')
  const faces: string[][] = [[]]
  for (const l of lines) {
    if (l.trim() === 'ALTERNATE') faces.push([])
    else faces[faces.length - 1].push(l)
  }
  const main = parseFace(faces[0])
  if (!main.name) return null
  if (faces.length > 1) main.faces = faces.slice(1).map(parseFace)
  return main
}

/** Look up an SVar ability (e.g. `TrigDraw`) and parse it. */
export function svarAbility(script: ParsedScript | null | undefined, name: string | undefined): ForgeAbility | null {
  if (!script || !name) return null
  const raw = script.svars[name]
  if (!raw) return null
  return parseAbility(raw)
}
