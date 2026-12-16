/**
 * Where the Forge gateway runs. Production uses the Cloud Run service (forge-server/README.md);
 * VITE_FORGE_URL at build time overrides it, and in development a local gateway on
 * ws://127.0.0.1:8787/play is used unless that is set.
 */
const CLOUD_RUN = 'wss://forge-47r4c6egoa-ew.a.run.app/play'
const built = (import.meta.env.VITE_FORGE_URL as string | undefined)?.trim()

export function forgeUrl(): string | null {
  if (typeof localStorage !== 'undefined') {
    const o = localStorage.getItem('mf-forge-url')
    if (o) return o
  }
  if (built) return built
  if (import.meta.env.DEV) return 'ws://127.0.0.1:8787/play'
  return CLOUD_RUN
}

/** Whether games can run on Forge in this build. */
export function forgeAvailable(): boolean {
  return !!forgeUrl()
}
