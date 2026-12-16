/**
 * List of the game's keyboard shortcuts. Click a key to record a new one,
 * reset single bindings or all of them. Used in the game menu and in the settings.
 */
import { useEffect, useState } from 'react'
import { clsx } from 'clsx'
import { RotateCcw, X } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/store/settings'
import { HOTKEYS, RESERVED_KEYS, SCOPE_LABEL, comboFromEvent, formatCombo, hotkeyMap, type HotkeyScope } from './hotkeys'

export function HotkeyEditor({ className }: { className?: string }) {
  const overrides = useSettings((s) => s.hotkeys) ?? {}
  const set = useSettings((s) => s.set)
  const [recording, setRecording] = useState<string | null>(null)
  const map = hotkeyMap(overrides)

  useEffect(() => {
    if (!recording) return
    const on = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') {
        setRecording(null)
        return
      }
      const combo = comboFromEvent(e)
      if (!combo) return
      if (RESERVED_KEYS.has(combo)) {
        toast.info(`${formatCombo(combo)} ist schon belegt (Leertaste = Weiter, A = alle angreifen, Esc = abbrechen).`)
        return
      }
      const next: Record<string, string> = { ...overrides, [recording]: combo }
      // a key belongs to one action only: the previous owner loses it
      const clash = HOTKEYS.find((h) => h.id !== recording && map[h.id]?.toUpperCase() === combo.toUpperCase())
      if (clash) {
        next[clash.id] = ''
        toast.info(`${formatCombo(combo)} war „${clash.label}“ – dort jetzt ohne Taste.`)
      }
      set({ hotkeys: next })
      setRecording(null)
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [recording, overrides, map, set])

  const reset = (id: string) => {
    const next = { ...overrides }
    delete next[id]
    set({ hotkeys: next })
  }
  const changed = Object.keys(overrides).length > 0

  return (
    <div className={clsx('space-y-4', className)} data-hotkey-capture={recording ? '' : undefined}>
      <p className="text-sm text-ink-2">
        Fahre mit der Maus über eine Karte oder einen Spieler und drücke die Taste. Im manuellen Modus geht das auch bei den Karten der KI.
        Klicke auf eine Taste, um sie neu zu belegen (Esc bricht ab).
      </p>
      {(['card', 'player', 'global'] as HotkeyScope[]).map((scope) => (
        <div key={scope}>
          <div className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wide text-muted">{SCOPE_LABEL[scope]}</div>
          <div className="divide-y divide-line overflow-hidden rounded-2xl bg-white/[.03] ring-1 ring-line">
            {HOTKEYS.filter((h) => h.scope === scope).map((h) => {
              const isRec = recording === h.id
              const custom = overrides[h.id] !== undefined && overrides[h.id] !== h.defaultKey
              return (
                <div key={h.id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="flex-1 text-sm">{h.label}</span>
                  {custom && (
                    <button onClick={() => reset(h.id)} className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink" title={`Standard: ${formatCombo(h.defaultKey)}`} aria-label="Auf Standard zurücksetzen">
                      <RotateCcw size={13} />
                    </button>
                  )}
                  {map[h.id] && !isRec && (
                    <button
                      onClick={() => set({ hotkeys: { ...overrides, [h.id]: '' } })}
                      className="grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink"
                      title="Taste entfernen"
                      aria-label="Taste entfernen"
                    >
                      <X size={13} />
                    </button>
                  )}
                  <button
                    onClick={() => setRecording(isRec ? null : h.id)}
                    className={clsx(
                      'min-w-[4.5rem] rounded-lg px-2 py-1 text-center text-xs font-semibold ring-1 transition',
                      isRec ? 'animate-pulse bg-gold/20 text-gold-2 ring-gold/60' : custom ? 'bg-gold/10 text-gold-2 ring-gold/40 hover:bg-gold/20' : 'bg-white/6 text-ink ring-line hover:bg-white/10',
                    )}
                  >
                    {isRec ? 'Taste …' : map[h.id] ? formatCombo(map[h.id]) : '–'}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>Fest: Leertaste = Weiter · A = alle angreifen · Esc = abbrechen · Strg+⇧+Z = Wiederherstellen</span>
        {changed && (
          <button onClick={() => set({ hotkeys: {} })} className="shrink-0 rounded-lg px-2 py-1 text-ink-2 hover:bg-white/8 hover:text-ink">
            Alle zurücksetzen
          </button>
        )}
      </div>
    </div>
  )
}
