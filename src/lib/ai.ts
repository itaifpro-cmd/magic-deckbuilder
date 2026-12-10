/**
 * Claude (Anthropic Messages API) straight from the browser with the user's OWN API key.
 * The key is stored only in this browser's localStorage and is sent only to api.anthropic.com.
 *
 * Raw fetch instead of @anthropic-ai/sdk because this app ships without that dependency;
 * if it gets added later, `new Anthropic({ apiKey, dangerouslyAllowBrowser: true })` replaces this file.
 */
import { useSyncExternalStore } from 'react'

export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', hint: 'Beste Empfehlungen (Standard)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'Schneller und günstiger' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'Am schnellsten, sehr günstig' },
] as const
export type AiModel = (typeof AI_MODELS)[number]['id']
export const DEFAULT_AI_MODEL: AiModel = 'claude-opus-5-5'

const KEY = 'mf-ai-key'
const MODEL = 'mf-ai-model'
const API = 'https://api.anthropic.com/v1/messages'
const VERSION = '2026-10-21'

// ------------------------------------------------------------------ settings (localStorage + subscription)
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
function read(k: string) {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
export function getAiKey() {
  return read(KEY)
}
export function setAiKey(key: string) {
  try {
    if (key.trim()) localStorage.setItem(KEY, key.trim())
    else localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
  emit()
}
export function getAiModel(): AiModel {
  const m = read(MODEL)
  return (AI_MODELS.some((x) => x.id === m) ? m : DEFAULT_AI_MODEL) as AiModel
}
export function setAiModel(m: AiModel) {
  try {
    localStorage.setItem(MODEL, m)
  } catch {
    /* ignore */
  }
  emit()
}
function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => (e.key === KEY || e.key === MODEL) && l()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}
/** Reactive { hasKey, model } – never exposes the key itself to components. */
export function useAiSettings() {
  const hasKey = useSyncExternalStore(subscribe, () => !!getAiKey(), () => false)
  const model = useSyncExternalStore(subscribe, getAiModel, () => DEFAULT_AI_MODEL)
  return { hasKey, model }
}
export function maskKey(k: string) {
  return k.length > 12 ? `${k.slice(0, 7)}…${k.slice(-4)}` : '••••'
}

// ------------------------------------------------------------------ request
export class AiError extends Error {
  constructor(
    message: string,
    public kind: 'auth' | 'rate' | 'overloaded' | 'refusal' | 'network' | 'bad' | 'other',
  ) {
    super(message)
  }
}

export interface AskOptions {
  system: string
  prompt: string
  /** JSON schema → structured output (output_config.format) */
  schema?: Record<string, unknown>
  model?: AiModel
  maxTokens?: number
  signal?: AbortSignal
  /** streamed text so far (raw JSON when a schema is used) */
  onText?: (soFar: string) => void
}

export interface AskResult {
  text: string
  stopReason?: string
  /** model that actually answered (differs if the server-side fallback ran) */
  model?: string
}

/** Models with server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5'])

/**
 * Streams one Messages request. Adaptive thinking stays at the model default; effort "medium".
 * Refusal fallback ("default" routing) is enabled for Opus/Sonnet; if the browser preflight rejects the beta
 * header, the request is retried once without it.
 */
export async function askClaude(opts: AskOptions): Promise<AskResult> {
  const key = getAiKey()
  if (!key) throw new AiError('Kein API-Key hinterlegt.', 'auth')
  const model = opts.model ?? getAiModel()
  const withFallback = FALLBACK_MODELS.has(model)
  try {
    return await send(key, model, opts, withFallback)
  } catch (e) {
    if (withFallback && e instanceof AiError && e.kind === 'network' && !opts.signal?.aborted) return send(key, model, opts, false)
    throw e
  }
}

async function send(key: string, model: string, opts: AskOptions, withFallback: boolean): Promise<AskResult> {
  const body: Record<string, unknown> = {
    model,
    max_tokens: opts.maxTokens ?? 16000,
    stream: true,
    system: opts.system,
    messages: [{ role: 'user', content: opts.prompt }],
    output_config: { effort: 'medium', ...(opts.schema ? { format: { type: 'json_schema', schema: opts.schema } } : {}) },
  }
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': VERSION,
    // required for CORS requests straight from a web page (the key is the user's own)
    'anthropic-dangerous-direct-browser-access': 'true',
  }
  if (withFallback) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'
    body.fallbacks = 'default'
  }

  let res: Response
  try {
    res = await fetch(API, { method: 'POST', headers, body: JSON.stringify(body), signal: opts.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new AiError('Keine Verbindung zur Claude-API.', 'network')
  }
  if (!res.ok) throw await httpError(res)
  if (!res.body) throw new AiError('Leere Antwort.', 'other')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let text = ''
  let stopReason: string | undefined
  let served: string | undefined
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      const data = chunk
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n')
      if (!data) continue
      let ev: { type: string; [k: string]: unknown }
      try {
        ev = JSON.parse(data)
      } catch {
        continue
      }
      if (ev.type === 'message_start') served = (ev.message as { model?: string })?.model
      else if (ev.type === 'content_block_delta') {
        const d = ev.delta as { type: string; text?: string }
        if (d.type === 'text_delta' && d.text) {
          text += d.text
          opts.onText?.(text)
        }
      } else if (ev.type === 'message_delta') stopReason = (ev.delta as { stop_reason?: string })?.stop_reason ?? stopReason
      else if (ev.type === 'error') {
        const err = ev.error as { type?: string; message?: string }
        throw new AiError(err?.type === 'overloaded_error' ? 'Claude ist gerade überlastet – bitte gleich nochmal versuchen.' : err?.message ?? 'Fehler im Stream.', err?.type === 'overloaded_error' ? 'overloaded' : 'other')
      }
    }
  }
  if (stopReason === 'refusal') throw new AiError('Claude hat diese Anfrage abgelehnt. Formuliere sie etwas anders.', 'refusal')
  if (stopReason === 'max_tokens') throw new AiError('Die Antwort war zu lang und wurde abgeschnitten.', 'other')
  return { text, stopReason, model: served }
}

async function httpError(res: Response): Promise<AiError> {
  let msg = ''
  try {
    msg = ((await res.json()) as { error?: { message?: string } })?.error?.message ?? ''
  } catch {
    /* ignore */
  }
  if (res.status === 401 || res.status === 403) return new AiError('API-Key ungültig oder ohne Berechtigung. Prüfe ihn in den Einstellungen.', 'auth')
  if (res.status === 429) return new AiError('Zu viele Anfragen oder Guthaben aufgebraucht – kurz warten oder Guthaben in der Claude Console prüfen.', 'rate')
  if (res.status === 529 || res.status === 503) return new AiError('Claude ist gerade überlastet – bitte gleich nochmal versuchen.', 'overloaded')
  if (res.status === 400) return new AiError(`Anfrage abgelehnt: ${msg || 'ungültige Parameter'}`, 'bad')
  return new AiError(`Claude-API-Fehler ${res.status}${msg ? `: ${msg}` : ''}`, 'other')
}

/** JSON out of a structured-output answer (tolerates a stray code fence). */
export function parseJsonAnswer<T>(text: string): T {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  return JSON.parse(t) as T
}

/** Fallback without key: open claude.ai with the prompt pre-filled. */
export function claudeAiUrl(prompt: string) {
  return `https://claude.ai/new?q=${encodeURIComponent(prompt)}`
}
