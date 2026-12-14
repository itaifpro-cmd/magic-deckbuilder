/**
 * Where the Forge gateway runs. Set VITE_FORGE_URL at build time (wss://forge.example.org/play);
 * in development a local gateway on ws://127.0.0.1:8787/play is used unless that is set.
 */
const built = (import.meta.env.VITE_FORGE_URL as string | undefined)?.trim()

export function forgeUrl(): string | null {
  if (typeof localStorage !== 'undefined') {
    const o = localStorage.getItem('mf-forge-url')
    if (o) return o
  }
  if (built) return built
  if (import.meta.env.DEV) return 'ws://127.0.0.1:8787/play'
  return null
}

/** Whether games can run on Forge in this build. */
export function forgeAvailable(): boolean {
  return !!forgeUrl()
}
