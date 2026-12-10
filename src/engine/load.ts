/**
 * loadDefinitions: Scryfall card data + Forge scripts (+ token scripts) → CardDef records.
 */
import type { CardDef, CardFaceDef, CardImages } from './types'
import { cardImage, getCardsByNames, imageById, type ScryfallCard } from '@/lib/scryfall'
import { fetchCardScript, fetchTokenScript, pool } from './forge/fetch'
import { parseScript } from './forge/parse'
import { parseTypeLine } from './views'
import { tokenDefFromText } from './tokens'

const MULTI_FACE = new Set(['transform', 'modal_dfc', 'adventure', 'split', 'flip', 'meld', 'reversible_card', 'prepare'])

function images(c: ScryfallCard, face = 0): CardImages {
  return {
    small: cardImage(c, 'small', face) ?? '',
    normal: cardImage(c, 'normal', face) ?? '',
    large: cardImage(c, 'large', face) ?? undefined,
    artCrop: cardImage(c, 'art_crop', face) ?? '',
  }
}

export function scryfallToDef(c: ScryfallCard): CardDef {
  const faces = c.card_faces ?? []
  const multi = faces.length > 1 && MULTI_FACE.has(c.layout)
  const f0 = multi ? faces[0] : undefined
  const typeLine = f0?.type_line ?? c.type_line ?? ''
  const tl = parseTypeLine(typeLine)
  let back: CardFaceDef | undefined
  if (multi) {
    const f1 = faces[1]
    back = {
      name: f1.name,
      manaCost: f1.mana_cost ?? '',
      typeLine: f1.type_line ?? '',
      oracleText: f1.oracle_text ?? '',
      power: f1.power,
      toughness: f1.toughness,
      loyalty: f1.loyalty,
      defense: f1.defense,
      colors: f1.colors ?? c.colors ?? [],
      image: f1.image_uris ? images(c, 1) : undefined,
    }
  }
  const displayName = multi && c.layout !== 'split' ? faces[0].name : c.name
  return {
    key: c.name,
    name: displayName,
    scryfallId: c.id,
    oracleId: c.oracle_id,
    manaCost: (f0?.mana_cost ?? c.mana_cost ?? '').split(' // ')[0],
    cmc: c.cmc ?? 0,
    typeLine,
    supertypes: tl.supertypes,
    types: tl.types,
    subtypes: tl.subtypes,
    oracleText: f0?.oracle_text ?? c.oracle_text ?? '',
    power: f0?.power ?? c.power,
    toughness: f0?.toughness ?? c.toughness,
    loyalty: f0?.loyalty ?? c.loyalty,
    defense: f0?.defense ?? c.defense,
    colors: c.colors ?? f0?.colors ?? [],
    colorIdentity: c.color_identity ?? [],
    keywords: c.keywords ?? [],
    producedMana: c.produced_mana,
    image: images(c, 0),
    layout: c.layout,
    set: c.set,
    rarity: c.rarity,
    back,
  }
}

function tokenScriptsOf(def: CardDef): string[] {
  const out = new Set<string>()
  const scan = (txt: string) => {
    for (const m of txt.matchAll(/TokenScript\$\s*([^|]+)/g)) for (const n of m[1].split(',')) if (n.trim()) out.add(n.trim())
  }
  const sc = def.script
  if (!sc) return []
  const all = [sc, ...(sc.faces ?? [])]
  for (const s of all) {
    for (const a of s.abilities) scan(a.raw)
    for (const v of Object.values(s.svars)) scan(v)
  }
  return [...out]
}

/** Fetch Scryfall data + Forge scripts for all names (cached in IndexedDB). */
export async function loadDefinitions(
  names: string[],
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<{ defs: Record<string, CardDef>; missing: string[] }> {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))]
  const total = unique.length * 2 + 1
  let done = 0
  const tick = (label: string) => onProgress?.(Math.min(done, total), total, label)
  tick('Kartendaten von Scryfall laden …')
  const { found, notFound } = await getCardsByNames(unique)
  done += unique.length
  tick('Kartendaten geladen')
  const byName = new Map<string, ScryfallCard>()
  for (const c of found) {
    byName.set(c.name.toLowerCase(), c)
    if (c.card_faces?.length) byName.set(c.card_faces[0].name.toLowerCase(), c)
  }
  const defs: Record<string, CardDef> = {}
  const missing = new Set<string>(notFound)
  const tokenImages = new Map<string, CardImages>()
  for (const n of unique) {
    const c = byName.get(n.toLowerCase()) ?? byName.get(n.split(' // ')[0].toLowerCase())
    if (!c) {
      missing.add(n)
      continue
    }
    missing.delete(n)
    if (!defs[c.name]) defs[c.name] = scryfallToDef(c)
    for (const part of c.all_parts ?? []) {
      if (part.component !== 'token') continue
      const key = part.name.toLowerCase()
      if (!tokenImages.has(key)) tokenImages.set(key, { small: imageById(part.id, 'small'), normal: imageById(part.id, 'normal'), large: imageById(part.id, 'large'), artCrop: imageById(part.id, 'art_crop') })
    }
  }
  const list = Object.values(defs)
  await pool(list, 8, async (def) => {
    try {
      const faces = def.back ? [def.key.split(' // ')[0], def.back.name] : undefined
      const text = await fetchCardScript(def.key, faces)
      def.script = text ? parseScript(text) : null
    } catch {
      def.script = null
    }
    done++
    tick(`Regeln laden: ${def.name}`)
  })
  // tokens
  const tokenNames = new Set<string>()
  for (const def of list) for (const t of tokenScriptsOf(def)) tokenNames.add(t)
  tokenNames.add('c_a_treasure_sac')
  tokenNames.add('c_a_clue_draw')
  await pool([...tokenNames], 8, async (name) => {
    let text: string | null = null
    try {
      text = await fetchTokenScript(name)
    } catch {
      text = null
    }
    const probe = tokenDefFromText(name, text)
    const img = tokenImages.get(probe.name.toLowerCase())
    defs[`token:${name}`] = img ? { ...probe, image: img } : probe
  })
  done = total
  tick('Fertig')
  return { defs, missing: [...missing] }
}
