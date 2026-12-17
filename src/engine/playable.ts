/**
 * getPlayable: everything a player can do right now, per card (for highlighting, drag & drop
 * and the AI's option list).
 */
import type { CardId, GameState, ManaColor, PlayableMap, PlayerId, PlayOption } from './types'
import { defOf, player } from './util'
import { abilityTable, keywordArg, scriptOf } from './scripts'
import { activationInfo, canCastTiming, canPlayLandNow, castInfo, castRequirements, landFaces } from './play'
import { chainRequirements } from './targets'
import { costToString, manaSources, planPayment } from './mana'
import { faceData } from './views'

const MANA_ORDER: ManaColor[] = ['W', 'U', 'B', 'R', 'G', 'C']
const MANA_LABEL: Record<ManaColor, string> = { W: 'Weißes', U: 'Blaues', B: 'Schwarzes', R: 'Rotes', G: 'Grünes', C: 'Farbloses' }

function push(map: PlayableMap, cid: CardId, o: PlayOption) {
  ;(map[cid] ??= []).push(o)
}

export function getPlayable(s: GameState, pid: PlayerId): PlayableMap {
  const out: PlayableMap = {}
  if (s.finished || s.pending || s.resolving) return out
  const p = s.players.find((x) => x.id === pid)
  if (!p || p.eliminated) return out
  const hasPriority = s.priorityPlayerId === pid

  if (hasPriority) {
    // lands
    if (canPlayLandNow(s, pid)) {
      for (const cid of p.hand) {
        for (const face of landFaces(s, cid)) {
          const def = defOf(s, cid)
          push(out, cid, { kind: 'land', label: face === 1 ? `${def.back?.name ?? 'Rückseite'} spielen` : 'Land spielen', face })
        }
      }
    }
    // spells
    const castCands: { cid: CardId; alts: (string | undefined)[] }[] = []
    for (const cid of p.hand) castCands.push({ cid, alts: [undefined, 'kicker', 'overload'] })
    for (const cid of p.command) castCands.push({ cid, alts: [undefined] })
    for (const cid of p.exile) if (s.cards[cid]?.onAdventure) castCands.push({ cid, alts: [undefined] })
    for (const cid of p.graveyard) {
      const def = defOf(s, cid)
      if (keywordArg(scriptOf(def, 0), 'Flashback') !== undefined) castCands.push({ cid, alts: ['flashback'] })
    }
    for (const { cid, alts } of castCands) {
      const def = defOf(s, cid)
      const faces: (0 | 1)[] = [0]
      if (def.back && ['modal_dfc', 'adventure', 'split'].includes(def.layout) && s.cards[cid].zone !== 'exile') faces.push(1)
      for (const face of faces) {
        for (const alt of alts) {
          if (alt === 'kicker' && keywordArg(scriptOf(def, face), 'Kicker') === undefined) continue
          if (alt === 'overload' && keywordArg(scriptOf(def, face), 'Overload') === undefined) continue
          const info = castInfo(s, pid, cid, face, alt)
          if ('error' in info) continue
          if (!canCastTiming(s, pid, info)) continue
          if (!planPayment(s, pid, info.cost, 0)) continue
          const reqs = castRequirements(s, pid, cid, info)
          if (reqs.some((r) => r.req.min > 0 && r.req.legal.length === 0)) continue
          const faceName = face === 1 ? def.back?.name : undefined
          let label = info.permanent ? 'Wirken' : 'Wirken'
          if (alt === 'kicker') label = 'Mit Kicker wirken'
          else if (alt === 'overload') label = 'Überladen wirken'
          else if (alt === 'flashback') label = 'Rückblende'
          else if (info.fromZone === 'command') label = 'Kommandeur wirken'
          else if (face === 1) label = def.layout === 'adventure' ? `Abenteuer: ${faceName}` : `${faceName} wirken`
          push(out, cid, {
            kind: 'cast',
            label,
            cost: costToString(info.cost),
            requirements: reqs.length ? reqs.map((r) => r.req) : undefined,
            alternative: alt,
            face: face === 1 ? 1 : undefined,
          })
        }
      }
    }
    // activated abilities (battlefield, hand, graveyard)
    const abilityCards: CardId[] = [...s.battlefield.filter((id) => s.cards[id].controller === pid), ...p.hand, ...p.graveyard]
    for (const cid of abilityCards) {
      const script = faceData(s, cid).script
      const table = abilityTable(script)
      table.forEach((ab, idx) => {
        if (ab.kind !== 'AB') return
        if ((ab.api === 'Mana' || ab.api === 'ManaReflected') && !ab.params.ValidTgts) return
        const info = activationInfo(s, pid, cid, idx)
        if ('error' in info || info.isMana) return
        if (!planPayment(s, pid, info.cost.mana, 0, { exclude: info.cost.tap ? [cid] : [] })) return
        const reqs = chainRequirements(s, script, info.key, pid, cid)
        if (reqs.some((r) => r.req.min > 0 && r.req.legal.length === 0)) return
        const label = (ab.params.SpellDescription ?? ab.params.PrecostDesc ?? 'Fähigkeit aktivieren').replace(/CARDNAME/g, defOf(s, cid).name).slice(0, 120)
        push(out, cid, { kind: 'activate', abilityIndex: idx, label, cost: ab.params.Cost, requirements: reqs.length ? reqs.map((r) => r.req) : undefined })
      })
    }
  }
  // mana sources can always be tapped by their controller
  // sources with a colour choice (Treasure, Command Tower, dual lands …): one option per colour
  for (const src of manaSources(s, pid)) {
    const choice = new Set<ManaColor>()
    for (const ab of src.abilities) for (const u of ab.units) if (u.length > 1) u.forEach((c) => choice.add(c))
    if (choice.size < 2) {
      push(out, src.cardId, { kind: 'mana', label: 'Mana erzeugen' })
      continue
    }
    for (const c of MANA_ORDER) if (choice.has(c)) push(out, src.cardId, { kind: 'mana', label: `${MANA_LABEL[c]} Mana erzeugen`, cost: `{${c}}`, color: c })
  }
  void player
  return out
}
