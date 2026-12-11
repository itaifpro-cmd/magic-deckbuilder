/**
 * Address of the deck proxy (Cloudflare Worker in worker/), which reads the card list of single
 * EDHREC player decks. Paste the worker URL here after the first deploy
 * (e.g. https://commandzone-decks.<name>.workers.dev) or set VITE_DECK_PROXY_URL at build time.
 * Empty = player decks open on EDHREC as before.
 */
const BUILT_IN = ''

export const deckProxyUrl = (import.meta.env.VITE_DECK_PROXY_URL || BUILT_IN).replace(/\/+$/, '')
