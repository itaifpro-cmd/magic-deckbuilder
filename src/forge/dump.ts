/**
 * Forge's game state as text (its developer tools' "dump game state"): one `key=value` line each,
 * players as p0, p1 … in Forge's player order, a zone as `;`-separated card entries such as
 * `Grizzly Bears|Set:M10|Art:1|Tapped|Counters:P1P1=2`. Manual changes and undo edit this text and
 * hand it back to Forge, which rebuilds the board from it.
 */
import type { ZoneName } from '@/engine/types'
import type { Color } from '@/lib/scryfall'

export type DumpZone = 'hand' | 'library' | 'graveyard' | 'battlefield' | 'exile' | 'command'

export class GameDump {
  private keys: string[] = []
  private values = new Map<string, string>()

  constructor(text: string) {
    for (const line of text.split(/\r?\n/)) {
      const i = line.indexOf('=')
      if (i <= 0 || line.startsWith('[')) continue
      const k = line.slice(0, i)
      if (!this.values.has(k)) this.keys.push(k)
      this.values.set(k, line.slice(i + 1))
    }
  }

  get(key: string): string | undefined {
    return this.values.get(key)
  }

  set(key: string, value: string) {
    if (!this.values.has(key)) this.keys.push(key)
    this.values.set(key, value)
  }

  zone(p: number, zone: DumpZone): string[] {
    return (this.get(`p${p}${zone}`) ?? '').split(';').filter((e) => e.trim())
  }

  setZone(p: number, zone: DumpZone, entries: string[]) {
    this.set(`p${p}${zone}`, entries.join(';'))
  }

  toString(): string {
    return this.keys.map((k) => `${k}=${this.values.get(k)}`).join('\n') + '\n'
  }
}

// ------------------------------------------------------------------ card entries

export function entryParts(entry: string): string[] {
  return entry.split('|')
}

/** The card's name as the entry spells it (tokens: the name inside the token description). */
export function entryName(entry: string): string {
  const head = entryParts(entry)[0]
  if (head.startsWith('t:')) return head.slice(2).split(',')[0]
  if (head.startsWith('T:')) return head.slice(2)
  return head
}

export function hasMod(entry: string, mod: string): boolean {
  return entryParts(entry).some((p) => p === mod || p.startsWith(`${mod}:`))
}

export function withoutMod(entry: string, mod: string): string {
  const [head, ...mods] = entryParts(entry)
  return [head, ...mods.filter((p) => p !== mod && !p.startsWith(`${mod}:`))].join('|')
}

export function withMod(entry: string, mod: string, value?: string): string {
  return `${withoutMod(entry, mod)}|${value == null ? mod : `${mod}:${value}`}`
}

function modValue(entry: string, mod: string): string | undefined {
  return entryParts(entry).find((p) => p.startsWith(`${mod}:`))?.slice(mod.length + 1)
}

export function isTokenEntry(entry: string): boolean {
  const head = entryParts(entry)[0]
  return head.startsWith('t:') || head.startsWith('T:') || hasMod(entry, 'IsToken')
}

/** What a card keeps when it leaves the battlefield: its printing and whether it is a commander. */
export function offBattlefield(entry: string): string {
  const keep = ['Set', 'Art', 'IsCommander', 'Id', 'Modal']
  const [head, ...mods] = entryParts(entry)
  return [head, ...mods.filter((p) => keep.some((k) => p === k || p.startsWith(`${k}:`)))].join('|')
}

// ------------------------------------------------------------------ counters

/** our counter names → Forge's counter types */
const FORGE_COUNTER: Record<string, string> = {
  '+1/+1': 'P1P1',
  '-1/-1': 'M1M1',
  loyalty: 'LOYALTY',
  poison: 'POISON',
  energy: 'ENERGY',
  experience: 'EXPERIENCE',
}

export function forgeCounter(name: string): string {
  return FORGE_COUNTER[name] ?? name.toUpperCase().replace(/[^A-Z0-9]/g, '_')
}

export function parseCounters(s: string | undefined): Map<string, number> {
  const m = new Map<string, number>()
  for (const part of (s ?? '').split(',')) {
    const [k, v] = part.split('=')
    if (k && v && Number(v) > 0) m.set(k, Number(v))
  }
  return m
}

export function countersText(m: Map<string, number>): string {
  return [...m].filter(([, v]) => v > 0).map(([k, v]) => `${k}=${v}`).join(',')
}

export function adjustEntryCounter(entry: string, counter: string, delta: number): string {
  const m = parseCounters(modValue(entry, 'Counters'))
  m.set(counter, Math.max(0, (m.get(counter) ?? 0) + delta))
  const text = countersText(m)
  return text ? withMod(entry, 'Counters', text) : withoutMod(entry, 'Counters')
}

// ------------------------------------------------------------------ tokens

const COLOR_LETTER: Record<Color, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }

export function tokenEntry(t: { name: string; power?: number; toughness?: number; types?: string; colors?: Color[]; keywords?: string[]; script?: string }): string {
  // a Forge token script (c_a_treasure_sac …) brings the token's abilities along
  if (t.script && /^[a-z0-9_]+$/.test(t.script)) return `T:${t.script}`
  const colors = t.colors ?? []
  const color = colors.length === 0 ? 'colorless' : colors.length === 1 ? COLOR_LETTER[colors[0]] : colors.length === 2 ? colors.join('') : 'all'
  // "Creature — Soldier" → Creature-Soldier
  const types = (t.types || 'Creature').replace(/[—–-]/g, ' ').split(/\s+/).filter(Boolean).join('-')
  const clean = (s: string) => s.replace(/[,|;=]/g, ' ').trim()
  const parts = [
    clean(t.name) || 'Token',
    `P:${t.power ?? 0}`,
    `T:${t.toughness ?? 0}`,
    'Cost:no cost',
    `Color:${color}`,
    `Types:${types}`,
    // Forge writes the keyword list even when it is empty and reads it back that way
    `Keywords:${(t.keywords ?? []).map(clean).join('-')}`,
  ]
  return `t:${parts.join(',').replace(/\|/g, '%7C')}`
}

/**
 * Forge writes tokens into its game state as `t:Name,P:…,Types:…,Keywords:…,Image:<script>%7CSET%7C…`, and reads
 * them back with name, type, P/T and keywords only: every other ability is gone (a Treasure can no longer be
 * sacrificed for mana, a Clue no longer draws). The image names the token's script, so tokens made from a script
 * go back as `T:<script>|Set:<SET>`, which Forge builds from the script itself. Tokens with X in their P/T keep
 * the description, so they keep their size.
 */
export function scriptedTokenEntry(entry: string): string {
  const [head, ...mods] = entryParts(entry)
  if (!head.startsWith('t:')) return entry
  const image = head.split(',').find((p) => p.startsWith('Image:'))?.slice(6)
  if (!image) return entry
  const [script, set] = image.split(/%7C|\|/i)
  if (!/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(script) || /(^|_)x(_|$)/.test(script)) return entry
  // an unescaped image key (NAME|SET|number|art) would leave bare parts behind: modifiers are words like Tapped
  const keep = mods.filter((m) => !m.startsWith('Set:') && !m.startsWith('Art:') && !/^[A-Z0-9]+$/.test(m))
  return [`T:${script}`, ...(set && /^[A-Za-z0-9]{2,6}$/.test(set) ? [`Set:${set}`] : []), ...keep].join('|')
}

/** {@link scriptedTokenEntry} for every zone of a whole game state text. */
export function withScriptedTokens(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(p\d+(?:hand|library|graveyard|battlefield|exile|command)=)(.*)$/.exec(line)
      if (!m || !m[2].includes('t:')) return line
      return m[1] + m[2].split(';').map((e) => (e.trim() ? scriptedTokenEntry(e) : e)).join(';')
    })
    .join('\n')
}

export function dumpZone(z: ZoneName): DumpZone | null {
  return z === 'stack' ? null : z
}
