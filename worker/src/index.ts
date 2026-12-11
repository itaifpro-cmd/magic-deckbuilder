/**
 * Command Zone deck proxy (Cloudflare Worker).
 *
 * EDHREC's deck preview (`edhrec.com/api/deckpreview/<hash>`), the card list of one real player deck,
 * cannot be read by other websites (no CORS). This worker fetches it server-side, keeps only what
 * the app needs (commanders + cards per type + link to the original list) and caches it for a day,
 * so every deck is requested from EDHREC at most once a day no matter how many people open it.
 *
 *   GET /edhrec/deck/<hash>   → ProxiedDeck as JSON
 *
 * Only origins listed in ALLOWED_ORIGINS (wrangler.toml) get an answer – the worker is meant for
 * the app, not as an open proxy.
 */

export interface Env {
  /** comma-separated origins; an entry ending in ":*" allows every port (e.g. http://localhost:*) */
  ALLOWED_ORIGINS?: string
}

/** One player deck as the app receives it. */
export interface ProxiedDeck {
  hash: string
  header: string
  commanders: string[]
  /** card type ("Creature", "Land" …) → [name, quantity][] */
  cards: Record<string, [string, number][]>
  /** link to the original list (Moxfield, Archidekt …) if EDHREC names one */
  sourceUrl?: string
  fetchedAt: string
}

const UPSTREAM = 'https://edhrec.com/api/deckpreview/'
// EDHREC answers plain bot user agents with an error page; this one still says who is asking
const USER_AGENT = 'Mozilla/5.0 (compatible; CommandZone-DeckViewer/1.0; +https://commandzone.web.app)'
const HASH_RE = /^[A-Za-z0-9_-]{6,64}$/
const DAY = 86_400
const SOURCE_HOSTS = /^https:\/\/(www\.)?(moxfield\.com|archidekt\.com|tappedout\.net|deckstats\.net|mtggoldfish\.com|aetherhub\.com|scryfall\.com)\//i

// Minimal typing for the Workers cache (keeps this file free of @cloudflare/workers-types)
declare const caches: { default: { match(key: Request): Promise<Response | undefined>; put(key: Request, res: Response): Promise<void> } }
interface Ctx {
  waitUntil(p: Promise<unknown>): void
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')
    const allowed = isAllowedOrigin(origin, env.ALLOWED_ORIGINS)
    const cors = (res: Response) => withCors(res, allowed ? origin : null)

    if (url.pathname === '/' || url.pathname === '/health') return new Response('Command Zone deck proxy\n', { headers: { 'Content-Type': 'text/plain' } })
    if (!allowed) return json({ error: 'origin not allowed' }, 403)
    if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }))
    if (request.method !== 'GET') return cors(json({ error: 'method not allowed' }, 405))

    const m = url.pathname.match(/^\/edhrec\/deck\/([^/]+)\/?$/)
    if (!m || !HASH_RE.test(m[1])) return cors(json({ error: 'not found' }, 404))
    const hash = m[1]

    // the cache key holds no origin: one cached copy serves every allowed site
    const cacheKey = new Request(`https://deck-proxy.cache/edhrec/deck/${hash}`)
    const hit = await caches.default.match(cacheKey)
    if (hit) return cors(new Response(hit.body, hit))

    const res = await loadDeck(hash)
    if (res.status === 200 || res.status === 404) ctx.waitUntil(caches.default.put(cacheKey, res.clone()))
    return cors(res)
  },
}

async function loadDeck(hash: string): Promise<Response> {
  let upstream: Response
  try {
    upstream = await fetch(UPSTREAM + hash, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    return json({ error: 'EDHREC not reachable' }, 502)
  }
  // a hash EDHREC does not know comes back as 403/404
  if (upstream.status === 403 || upstream.status === 404) return json({ error: 'deck not found' }, 404, 300)
  if (!upstream.ok) return json({ error: `EDHREC answered ${upstream.status}` }, 502)
  let data: unknown
  try {
    data = await upstream.json()
  } catch {
    return json({ error: 'EDHREC sent no JSON' }, 502)
  }
  const deck = normalizeDeck(hash, data)
  if (!deck) return json({ error: 'deck not found' }, 404, 300)
  return json(deck, 200, DAY)
}

/** Keeps commanders, cards per type and the original link; null if the payload holds no deck. */
export function normalizeDeck(hash: string, data: unknown): ProxiedDeck | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const deck = d.deck as Record<string, unknown> | undefined
  if (!deck || typeof deck.cards !== 'object' || !deck.cards) return null

  const cards: Record<string, [string, number][]> = {}
  for (const [type, list] of Object.entries(deck.cards as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    const clean: [string, number][] = []
    for (const e of list) {
      if (Array.isArray(e) && typeof e[0] === 'string' && e[0] && typeof e[1] === 'number' && e[1] > 0) clean.push([e[0], Math.min(99, Math.floor(e[1]))])
    }
    if (clean.length) cards[type] = clean
  }
  if (!Object.keys(cards).length) return null

  const v2 = Array.isArray(deck.commander_v2) ? (deck.commander_v2 as unknown[]).map((c) => (Array.isArray(c) ? c[0] : c)) : []
  const v1 = Array.isArray(deck.commander) ? (deck.commander as unknown[]) : []
  const commanders = (v2.length ? v2 : v1).filter((c): c is string => typeof c === 'string' && !!c)

  return {
    hash,
    header: typeof d.header === 'string' ? d.header : '',
    commanders,
    cards,
    sourceUrl: findSourceUrl(d),
    fetchedAt: new Date().toISOString(),
  }
}

/** First link to a deck site in the payload (top level or one object deep). */
function findSourceUrl(d: Record<string, unknown>): string | undefined {
  const values: unknown[] = Object.values(d)
  for (const v of Object.values(d)) if (v && typeof v === 'object' && !Array.isArray(v)) values.push(...Object.values(v as object))
  return values.find((v): v is string => typeof v === 'string' && SOURCE_HOSTS.test(v))
}

export function isAllowedOrigin(origin: string | null, list: string | undefined): boolean {
  if (!origin) return false
  return (list ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((entry) => (entry.endsWith(':*') ? origin.startsWith(entry.slice(0, -1)) && /^\d+$/.test(origin.slice(entry.length - 1)) : origin === entry))
}

function json(body: unknown, status = 200, maxAge = 0): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  })
}

function withCors(res: Response, origin: string | null): Response {
  const out = new Response(res.body, res)
  if (origin) {
    out.headers.set('Access-Control-Allow-Origin', origin)
    out.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
    out.headers.set('Access-Control-Max-Age', '86400')
    out.headers.append('Vary', 'Origin')
  }
  return out
}
