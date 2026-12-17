/**
 * Manual changes in a Forge game: the board is read as Forge's game-state text, changed and handed
 * back. Forge rebuilds the board from it, so effects that only last a while ("until end of turn")
 * end with such a change.
 */
import { tokenScriptFor } from '@/engine/tokens'
import type { GameAction, PlayerId } from '@/engine/types'
import { refs, type Built } from './adapter'
import {
  GameDump,
  adjustEntryCounter,
  countersText,
  dumpZone,
  entryName,
  forgeCounter,
  hasMod,
  isTokenEntry,
  offBattlefield,
  parseCounters,
  tokenEntry,
  withMod,
  withoutMod,
  type DumpZone,
} from './dump'
import type { ForgeSession } from './session'

const ZONE_PROPS: [string, DumpZone][] = [
  ['Hand', 'hand'],
  ['Library', 'library'],
  ['Graveyard', 'graveyard'],
  ['Battlefield', 'battlefield'],
  ['Exile', 'exile'],
  ['Command', 'command'],
]

export const MANUAL_ACTIONS = new Set<GameAction['type']>([
  'moveCard', 'setTapped', 'adjustLife', 'adjustCounter', 'draw', 'shuffle', 'untapAll', 'duplicate', 'transform', 'createToken',
])

export class ManualError extends Error {}

interface Place {
  p: number
  zone: DumpZone
  index: number
}

function shuffled<T>(a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

const norm = (s: string) => s.toLowerCase().split(' // ')[0].replace(/\s+token$/, '').trim()

/** Applies one manual action to the dump. Throws ManualError when the card cannot be found. */
export function applyManual(d: GameDump, session: ForgeSession, built: Built, action: GameAction) {
  const root = session.objs.get(session.root) ?? {}
  const playerKeys = refs(root.Players)
  const pIndex = (id: PlayerId | undefined): number => {
    const key = id ? built.keyOfPlayer(id) : undefined
    const i = key == null ? -1 : playerKeys.indexOf(key)
    if (i < 0) throw new ManualError('Spieler nicht gefunden.')
    return i
  }
  const nameOf = (key: number) => {
    const o = session.objs.get(key) ?? {}
    const st = o.CurrentState ? session.objs.get(o.CurrentState.ref) : undefined
    return String(st?.OracleName ?? st?.Name ?? o.OracleName ?? o.Name ?? '')
  }
  const locate = (cardId: string): Place => {
    const key = Number(cardId)
    for (let p = 0; p < playerKeys.length; p++) {
      const po = session.objs.get(playerKeys[p]) ?? {}
      for (const [prop, zone] of ZONE_PROPS) {
        const index = refs(po[prop] as Parameters<typeof refs>[0]).indexOf(key)
        if (index < 0) continue
        const entries = d.zone(p, zone)
        const want = norm(nameOf(key))
        // the dump lists a zone in Forge's order; the name confirms the match
        if (!want || (entries[index] && norm(entryName(entries[index])) === want)) return { p, zone, index }
        const same = entries.map((e, i) => (norm(entryName(e)) === want ? i : -1)).filter((i) => i >= 0)
        if (same.length >= 1) return { p, zone, index: same[0] }
        throw new ManualError(`${nameOf(key)} wurde im Spielstand nicht gefunden.`)
      }
    }
    throw new ManualError('Diese Karte lässt sich gerade nicht ändern (z. B. auf dem Stapel).')
  }
  const editEntry = (cardId: string, fn: (e: string) => string) => {
    const at = locate(cardId)
    const list = d.zone(at.p, at.zone)
    list[at.index] = fn(list[at.index])
    d.setZone(at.p, at.zone, list)
  }

  switch (action.type) {
    case 'setTapped':
      editEntry(action.cardId, (e) => (action.tapped ? withMod(e, 'Tapped') : withoutMod(e, 'Tapped')))
      return
    case 'transform':
      editEntry(action.cardId, (e) => (hasMod(e, 'Transformed') ? withoutMod(e, 'Transformed') : withMod(e, 'Transformed')))
      return
    case 'adjustLife': {
      const p = pIndex(action.target)
      d.set(`p${p}life`, String(Number(d.get(`p${p}life`) ?? 0) + action.delta))
      return
    }
    case 'adjustCounter': {
      const counter = forgeCounter(action.counter)
      if (action.cardId) {
        editEntry(action.cardId, (e) => adjustEntryCounter(e, counter, action.delta))
      } else {
        const p = pIndex(action.target)
        const m = parseCounters(d.get(`p${p}counters`))
        m.set(counter, Math.max(0, (m.get(counter) ?? 0) + action.delta))
        d.set(`p${p}counters`, countersText(m))
      }
      return
    }
    case 'untapAll': {
      const p = pIndex(action.target ?? action.playerId)
      d.setZone(p, 'battlefield', d.zone(p, 'battlefield').map((e) => withoutMod(e, 'Tapped')))
      return
    }
    case 'shuffle': {
      const p = pIndex(action.target ?? action.playerId)
      d.setZone(p, 'library', shuffled(d.zone(p, 'library')))
      return
    }
    case 'draw': {
      const p = pIndex(action.target ?? action.playerId)
      const lib = d.zone(p, 'library')
      const drawn = lib.splice(0, Math.max(0, action.count))
      d.setZone(p, 'library', lib)
      d.setZone(p, 'hand', [...d.zone(p, 'hand'), ...drawn])
      return
    }
    case 'duplicate': {
      const at = locate(action.cardId)
      if (at.zone !== 'battlefield') throw new ManualError('Nur Karten auf dem Spielfeld lassen sich duplizieren.')
      const list = d.zone(at.p, 'battlefield')
      const copy = withMod(withoutMod(withoutMod(offBattlefield(list[at.index]), 'Id'), 'IsCommander'), 'IsToken')
      for (let i = 0; i < (action.count ?? 1); i++) list.push(withMod(copy, 'SummonSick'))
      d.setZone(at.p, 'battlefield', list)
      return
    }
    case 'createToken': {
      const p = pIndex(action.controller ?? action.playerId)
      const entry = withMod(tokenEntry({ ...action, script: action.script ?? tokenScriptFor(action.name) }), 'SummonSick')
      d.setZone(p, 'battlefield', [...d.zone(p, 'battlefield'), ...Array.from({ length: action.count ?? 1 }, () => entry)])
      return
    }
    case 'moveCard': {
      const to = dumpZone(action.to)
      if (!to) throw new ManualError('Karten lassen sich nicht von Hand auf den Stapel legen.')
      const at = locate(action.cardId)
      const from = d.zone(at.p, at.zone)
      let [entry] = from.splice(at.index, 1)
      d.setZone(at.p, at.zone, from)
      // the owner: battlefield entries name a different owner with Owner:pN
      const ownerMod = entryName(entry) && /\|Owner:p(\d+)/.exec(entry)
      const owner = ownerMod ? Number(ownerMod[1]) : at.p
      const target = to === 'battlefield' ? (action.toPlayer ? pIndex(action.toPlayer) : at.zone === 'battlefield' ? at.p : owner) : owner
      if (at.zone === 'battlefield' && to !== 'battlefield') {
        if (isTokenEntry(entry)) return // tokens cease to exist outside the battlefield
        entry = offBattlefield(entry)
      }
      if (to === 'battlefield') {
        if (at.zone !== 'battlefield') entry = withMod(offBattlefield(entry), 'SummonSick')
        entry = target !== owner ? withMod(entry, 'Owner', `p${owner}`) : withoutMod(entry, 'Owner')
        if (action.tapped) entry = withMod(entry, 'Tapped')
      }
      const list = d.zone(target, to)
      if (to === 'library') {
        if (action.position === 'bottom') list.push(entry)
        else if (action.position === 'random') list.splice(Math.floor(Math.random() * (list.length + 1)), 0, entry)
        else list.unshift(entry)
      } else list.push(entry)
      d.setZone(target, to, list)
      return
    }
    default:
      throw new ManualError('Diese Aktion gibt es in Forge-Partien nicht.')
  }
}
