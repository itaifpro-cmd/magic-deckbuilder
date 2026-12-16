/**
 * Spielstil aller Precons vorberechnen → src/data/preconPlaystyles.json
 * (die Precon-Übersicht zeigt daraus Chips und filtert danach, ohne ~180 Decklisten live zu laden).
 *
 *   npm run precon-playstyles
 *
 * Quellen: json.edhrec.com (Index + Decklisten), api.scryfall.com (Kartentexte). Neue Precons, die
 * hier noch fehlen, ermittelt die App selbst im Hintergrund (src/lib/preconPlaystyles.ts).
 */
import { writeFileSync } from 'node:fs'
import { analyzePlaystyle, playstyleCard, summarizePlaystyle, PLAYSTYLE_VERSION, type PlaystyleSummary } from '../../src/lib/playstyle.ts'

const OUT = new URL('../../src/data/preconPlaystyles.json', import.meta.url)
const UA = { 'User-Agent': 'CommandZone-precon-playstyles/1.0', Accept: 'application/json' }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any
const parse = (v: unknown): Raw =>
  typeof v === 'string' ? JSON.parse(v.replace(/'/g, '"').replace(/\bNone\b/g, 'null').replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')) : v

async function json(url: string, init?: RequestInit): Promise<Raw> {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...init, headers: { ...UA, ...(init?.headers ?? {}) } })
    if (r.ok) return r.json()
    if (attempt >= 3 || r.status === 404) throw new Error(`${r.status} ${url}`)
    await sleep(1000 * (attempt + 1))
  }
}

const index = parse((await json('https://json.edhrec.com/pages/precon.json')).container.json_dict.cardlists) as Raw[]
const slugs = [...new Set(index.flatMap((g) => (g.cardviews ?? []).map((cv: Raw) => String(cv.url ?? '').replace(/^\/precon\//, '').replace(/\/.*$/, ''))).filter(Boolean))] as string[]
console.log(`${slugs.length} Precons`)

interface Deck {
  commanders: string[]
  cards: [string, number][]
}
const decks = new Map<string, Deck>()
for (const [i, slug] of slugs.entries()) {
  try {
    const deck = parse((await json(`https://json.edhrec.com/pages/precon/${slug}.json`)).deck)
    const v2: Raw[] = parse(deck.commander_v2) ?? []
    const commanders: string[] = v2.length ? v2.map((l) => l[0]) : parse(deck.commander) ?? []
    const cards = Object.values(parse(deck.cards) as Record<string, Raw[]>).flat().map((l): [string, number] => [l[0], Number(l[1]) || 1])
    decks.set(slug, { commanders, cards })
  } catch (e) {
    console.warn(`  ${slug}: ${(e as Error).message}`)
  }
  if (i % 20 === 19) console.log(`  Decklisten ${i + 1}/${slugs.length}`)
  await sleep(60)
}

const front = (n: string) => n.split(' // ')[0].toLowerCase()
const names = [...new Set([...decks.values()].flatMap((d) => [...d.commanders, ...d.cards.map((c) => c[0])]).map(front))]
const byName = new Map<string, Raw>()
for (let i = 0; i < names.length; i += 75) {
  const res = await json('https://api.scryfall.com/cards/collection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifiers: names.slice(i, i + 75).map((name) => ({ name })) }),
  })
  for (const c of res.data as Raw[]) {
    byName.set(c.name.toLowerCase(), c)
    byName.set(front(c.name), c)
    for (const f of c.card_faces ?? []) byName.set(f.name.toLowerCase(), c)
  }
  if ((i / 75) % 10 === 9) console.log(`  Karten ${Math.min(names.length, i + 75)}/${names.length}`)
  await sleep(110)
}

const out: Record<string, PlaystyleSummary> = {}
for (const [slug, d] of decks) {
  const input = [...d.commanders.map((n) => [n, 1, true] as const), ...d.cards.map(([n, q]) => [n, q, false] as const)].flatMap(([n, q, cmd]) => {
    const c = byName.get(n.toLowerCase()) ?? byName.get(front(n))
    return c ? [playstyleCard(c, q, cmd)] : []
  })
  if (input.filter((c) => !c.commander).reduce((s, c) => s + c.qty, 0) < 25) continue
  out[slug] = summarizePlaystyle(analyzePlaystyle(input))
}

writeFileSync(OUT, JSON.stringify({ version: PLAYSTYLE_VERSION, generated: new Date().toISOString().slice(0, 10), decks: out }) + '\n')
const count = (k: string) => Object.values(out).filter((p) => p.a === k).length
console.log(`${Object.keys(out).length} Spielstile → src/data/preconPlaystyles.json`, ['aggro', 'midrange', 'control', 'ramp', 'combo'].map((k) => `${k} ${count(k)}`).join(', '))
