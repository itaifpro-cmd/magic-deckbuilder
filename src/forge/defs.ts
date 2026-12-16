/**
 * Card data for Forge games: Scryfall only (names, images, type lines) – the rules are Forge's.
 * Tokens get their images from the cards that make them (Scryfall's all_parts).
 */
import type { CardDef, CardImages } from '@/engine/types'
import { scryfallToDef } from '@/engine/load'
import { getCardsByNames, imageById } from '@/lib/scryfall'

const cache = new Map<string, Promise<Record<string, CardDef>>>()

export function loadForgeDefs(names: string[]): Promise<Record<string, CardDef>> {
  const key = [...new Set(names)].sort().join('|')
  let p = cache.get(key)
  if (!p) {
    p = load(names).catch((e) => {
      cache.delete(key)
      throw e
    })
    cache.set(key, p)
  }
  return p
}

async function load(names: string[]): Promise<Record<string, CardDef>> {
  const { found } = await getCardsByNames(names)
  const defs: Record<string, CardDef> = {}
  for (const c of found) {
    const def = scryfallToDef(c)
    defs[def.key] = def
    // Forge names a two-faced card by its front face
    if (def.key.includes(' // ')) defs[def.key.split(' // ')[0]] ??= def
    for (const part of c.all_parts ?? []) {
      if (part.component !== 'token') continue
      const k = `token:${part.name.toLowerCase()}`
      if (defs[k]) continue
      const image: CardImages = { small: imageById(part.id, 'small'), normal: imageById(part.id, 'normal'), large: imageById(part.id, 'large'), artCrop: imageById(part.id, 'art_crop') }
      defs[k] = { ...tokenStub(part.name, part.type_line), image }
    }
  }
  return defs
}

function tokenStub(name: string, typeLine: string): CardDef {
  return {
    key: `token:${name.toLowerCase()}`,
    name,
    scryfallId: '',
    manaCost: '',
    cmc: 0,
    typeLine,
    supertypes: [],
    types: [],
    subtypes: [],
    oracleText: '',
    colors: [],
    colorIdentity: [],
    keywords: [],
    image: { small: '', normal: '', artCrop: '' },
    layout: 'token',
    set: '',
    rarity: '',
    isToken: true,
  }
}
