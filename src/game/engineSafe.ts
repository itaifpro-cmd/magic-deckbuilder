/**
 * Defensive wrappers around the engine API. The board must never crash because
 * a single card view or helper throws – we fall back to values derived from the
 * card definition instead.
 */
import * as E from '@/engine'
import type { CardDef, CardId, CardImages, CardView, GameAction, GameState, PlayableMap, PlayerId, TargetRef } from '@/engine/types'
import type { CombatPreview } from '@/engine'

export function defOf(state: GameState, id: CardId): CardDef | undefined {
  const c = state.cards[id]
  if (!c) return undefined
  return c.tokenDef ?? state.defs[c.defKey]
}

const num = (v?: string) => {
  if (v == null) return null
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : 0
}

function fallbackView(state: GameState, id: CardId): CardView {
  const c = state.cards[id]
  const def = defOf(state, id)!
  const face = c.transformed && def.back ? def.back : def
  const types = (face.typeLine || def.typeLine || '').split(' — ')[0].split(' ').filter((t) => !['Legendary', 'Basic', 'Snow', 'World'].includes(t))
  const isCreature = types.includes('Creature')
  let p = num(face.power)
  let t = num(face.toughness)
  const plus = (c.counters['+1/+1'] ?? 0) - (c.counters['-1/-1'] ?? 0)
  const keywords = new Set(def.keywords ?? [])
  for (const m of c.modifiers ?? []) {
    if (p != null) p = m.setPower ?? p + (m.power ?? 0)
    if (t != null) t = m.setToughness ?? t + (m.toughness ?? 0)
    m.addKeywords?.forEach((k) => keywords.add(k))
    m.removeKeywords?.forEach((k) => keywords.delete(k))
  }
  const haste = [...keywords].some((k) => /haste/i.test(k))
  return {
    id,
    def,
    name: face.name ?? def.name,
    power: p != null ? p + plus : null,
    toughness: t != null ? t + plus : null,
    basePower: num(face.power),
    baseToughness: num(face.toughness),
    loyalty: c.counters.loyalty ?? num(def.loyalty),
    keywords: [...keywords],
    types,
    subtypes: def.subtypes ?? [],
    isCreature,
    isLand: types.includes('Land'),
    isPlaneswalker: types.includes('Planeswalker'),
    canAttack: isCreature && !c.tapped && (!c.summoningSick || haste),
    canBlock: isCreature && !c.tapped,
    hasSummoningSickness: isCreature && c.summoningSick && !haste,
  }
}

export function viewOf(state: GameState, id: CardId): CardView | null {
  if (!state.cards[id] || !defOf(state, id)) return null
  if (state.remote) return state.remote.views[id] ?? fallbackView(state, id)
  try {
    return E.getCardView(state, id)
  } catch {
    return fallbackView(state, id)
  }
}

export function playableOf(state: GameState, playerId: PlayerId): PlayableMap {
  if (state.remote) return remotePlayable(state)
  try {
    return E.getPlayable(state, playerId) ?? {}
  } catch {
    return {}
  }
}

/** Cards Forge lets the player use now. Forge asks for modes, targets and costs after the click. */
function remotePlayable(state: GameState): PlayableMap {
  const out: PlayableMap = {}
  for (const id of state.remote?.playable ?? []) {
    const c = state.cards[id]
    if (!c) continue
    const isLand = !!defOf(state, id)?.types.includes('Land')
    if (c.zone === 'battlefield') out[id] = [{ kind: 'activate', abilityIndex: 0, label: isLand ? 'Mana erzeugen / Fähigkeit' : 'Fähigkeit aktivieren' }]
    else if (isLand && c.zone === 'hand') out[id] = [{ kind: 'land', label: 'Land spielen' }]
    else out[id] = [{ kind: 'cast', label: c.zone === 'command' ? 'Commander wirken' : 'Wirken' }]
  }
  return out
}

/**
 * Where a card may sensibly be dropped in a Forge game (Forge names the legal targets only after the click):
 * what its Aura enchants, creatures for Equipment, and what "target …" in its text points at.
 */
export function remoteDropTargets(state: GameState, cardId: CardId): string[] {
  const c = state.cards[cardId]
  const def = defOf(state, cardId)
  if (!c || !def) return []
  const text = (def.oracleText ?? '').toLowerCase()
  const typeLine = (def.typeLine ?? '').toLowerCase()
  const typesOf = (id: CardId) => (state.remote?.views[id]?.types ?? defOf(state, id)?.types ?? []).join(' ').toLowerCase()
  const onField = state.battlefield.filter((id) => state.cards[id] && id !== cardId)
  const live = state.players.filter((p) => !p.eliminated)
  const out = new Set<string>()
  const addKind = (k: string) => {
    if (k === 'player' || k === 'opponent') {
      for (const p of live) if (k === 'player' || p.id !== c.controller) out.add(`player:${p.id}`)
      return
    }
    for (const id of onField) if (k === 'permanent' || typesOf(id).includes(k)) out.add(`card:${id}`)
  }
  const KINDS = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'player', 'opponent']
  if (typeLine.includes('aura')) {
    const m = /enchant (creature|artifact|enchantment|land|planeswalker|permanent|player|opponent)/.exec(text)
    addKind(m?.[1] ?? 'creature')
    return [...out]
  }
  if (typeLine.includes('equipment') && c.zone === 'battlefield') {
    for (const id of onField) if (state.cards[id].controller === c.controller && typesOf(id).includes('creature')) out.add(`card:${id}`)
    return [...out]
  }
  if (text.includes('any target')) ['creature', 'planeswalker', 'player'].forEach(addKind)
  for (const m of text.matchAll(/target (?:[a-z]+ )?(creature|artifact|enchantment|land|planeswalker|permanent|player|opponent|spell)/g)) {
    if (m[1] === 'spell') state.stack.forEach((it) => out.add(`stack:${it.id}`))
    else if (KINDS.includes(m[1])) addKind(m[1])
  }
  return [...out]
}

export function attackTargetsOf(state: GameState, attackerId: CardId): TargetRef[] {
  try {
    const r = E.attackTargets(state, attackerId)
    if (r.length) return r
  } catch {
    /* fall through */
  }
  const ctrl = state.cards[attackerId]?.controller
  return state.players.filter((p) => p.id !== ctrl && !p.eliminated).map((p) => ({ kind: 'player' as const, id: p.id }))
}

export function blockOptionsOf(state: GameState, blockerId: CardId): CardId[] {
  try {
    const r = E.blockOptions(state, blockerId)
    if (r.length) return r
  } catch {
    /* fall through */
  }
  const me = state.cards[blockerId]?.controller
  return (state.combat?.attackers ?? [])
    .filter((a) => a.target.kind === 'player' ? a.target.id === me : state.cards[a.target.id]?.controller === me)
    .map((a) => a.cardId)
}

export function applySafe(state: GameState, action: GameAction): { state: GameState; error?: string } {
  try {
    return E.applyAction(state, action)
  } catch (e) {
    console.error('[engine] applyAction failed', action, e)
    return { state, error: 'Diese Aktion hat einen Fehler ausgelöst.' }
  }
}

export function stepSafe(state: GameState): { state: GameState; changed: boolean; delay: number } | null {
  try {
    return E.step(state)
  } catch (e) {
    console.error('[engine] step failed', e)
    return null
  }
}

export function humanToActSafe(state: GameState): PlayerId | null {
  if (state.remote) {
    const me = state.players.find((p) => p.isHuman)?.id ?? null
    return state.pending?.playerId === me || state.remote.prompt ? me : null
  }
  try {
    return E.humanToAct(state)
  } catch {
    return null
  }
}

export function commanderTaxOf(state: GameState, id: CardId): number {
  if (state.remote) {
    const owner = state.players.find((p) => p.id === state.cards[id]?.owner)
    return 2 * (owner?.commanderCasts[id] ?? 0)
  }
  try {
    return E.commanderTax(state, id)
  } catch {
    return 0
  }
}

export const refId = (t: TargetRef) => `${t.kind}:${t.id}`
export const refFromId = (id: string): TargetRef | null => {
  const [kind, ...rest] = id.split(':')
  const rid = rest.join(':')
  if (kind === 'player' || kind === 'card' || kind === 'stack') return { kind, id: rid } as TargetRef
  return null
}

export function playerName(state: GameState, id: PlayerId) {
  return state.players.find((p) => p.id === id)?.name ?? '?'
}

export function cardName(state: GameState, id: CardId) {
  const c = state.cards[id]
  const d = defOf(state, id)
  if (!c || !d) return '?'
  return c.transformed && d.back ? d.back.name : d.name
}

/** Front and back images of a card instance: the deck's printing (chosen / favourite print) before the default one. */
export function imagesOf(state: GameState, id: CardId): { front?: CardImages; back?: CardImages } {
  const c = state.cards[id]
  const d = defOf(state, id)
  if (!c || !d) return {}
  const p = c.print
  return { front: p?.image ?? d.image, back: d.back ? (p?.back ?? d.back.image) : undefined }
}

/** Images of the face that is up (transformed cards show their back). */
export function shownImagesOf(state: GameState, id: CardId): CardImages | undefined {
  const { front, back } = imagesOf(state, id)
  return state.cards[id]?.transformed && back ? back : front
}

export function cardImageOf(state: GameState, id: CardId, size: 'small' | 'normal' | 'large' = 'normal'): string | undefined {
  const img = shownImagesOf(state, id)
  if (!img) return undefined
  return (size === 'large' ? img.large ?? img.normal : img[size]) || img.normal
}

/** A copied spell is a second stack item with the same card id (ctx.copy). */
export function isCopyItem(item: { ctx?: Record<string, unknown> } | undefined): boolean {
  return !!(item?.ctx as { copy?: boolean } | undefined)?.copy
}

/** Strip the engine's "Kopie: " prefix (shown as a badge instead). */
export function stripCopyPrefix(text: string): string {
  return text.replace(/^Kopie:\s*/, '')
}

/** Log lines for effects the engine can't automate – the player has to act by hand. */
export function isManualNote(e: { kind: string; text: string }): boolean {
  return e.kind === 'warn' || /nicht automatisiert|bitte manuell/i.test(e.text)
}

/** Steps in which the board shows what the combat damage will do. */
const PREVIEW_STEPS = new Set(['declareAttackers', 'declareBlockers', 'firstStrikeDamage'])

/**
 * Combat outcome for the board: while I choose attackers (my draft), while blockers are chosen
 * (declared ones + my draft) and until the regular damage is dealt.
 */
export function combatPreviewOf(
  state: GameState,
  meId: PlayerId,
  attackDraft: { cardId: CardId; target: TargetRef }[] | null,
  blockDraft: { blockerId: CardId; attackerId: CardId }[] | null,
): CombatPreview | null {
  try {
    if (state.finished) return null
    if (attackDraft) return attackDraft.length ? E.previewCombat(state, attackDraft, []) : null
    const c = state.combat
    if (!c?.attackers.length || !PREVIEW_STEPS.has(state.step)) return null
    const blockers = blockDraft ? [...c.blockers.filter((b) => state.cards[b.blockerId]?.controller !== meId), ...blockDraft] : c.blockers
    return E.previewCombat(state, c.attackers, blockers, { firstStrikeDone: !!c.firstStrikeDone })
  } catch {
    return null
  }
}
