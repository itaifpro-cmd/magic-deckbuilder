/**
 * Game board layout (desktop + mobile) and drag & drop wiring.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { LayoutGroup } from 'motion/react'
import { clsx } from 'clsx'
import { useNavigate } from 'react-router'
import {
  ArrowLeft, BookOpen, Flag, HelpCircle, Keyboard, Layers, ListOrdered, Menu, Pause, Play, Redo2, RotateCcw, Sparkles, Undo2, Shuffle, Hand as HandIcon, Crown, Wrench,
} from 'lucide-react'
import type { GameState, PlayerState } from '@/engine/types'
import { STEP_LABEL } from '@/engine/types'
import { Sheet } from '@/components/ui/Sheet'
import { Segmented, Toggle } from '@/components/ui/controls'
import { Button } from '@/components/ui/Button'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/store/settings'
import { DndProvider, dropClass, useDropState, type DragPayload, type TargetKind } from '../dnd'
import { attackTargetsOf, blockOptionsOf, cardName, refFromId, refId, remoteDropTargets } from '../engineSafe'
import { BoardProvider, useBoard, type BoardMetrics } from './context'
import { Battlefield } from './Battlefield'
import { Hand } from './Hand'
import { PlayerBadge } from './PlayerBadge'
import { CommandZone, Pile } from './Piles'
import { GameLog, PhaseTracker, StackView } from './Rail'
import { ActionBar, ManaPoolView } from './ActionBar'
import { BoardMenu } from './CardMenu'
import { CombatArrows, FloatingNumbers, TurnBanner } from './Overlays'
import { useSettled } from './useSettled'
import { ZoneViewer } from './ZoneViewer'
import { TokenDialog } from './TokenDialog'
import { CardBack } from './GameCard'
import { DecisionLayer } from '../decisions/DecisionLayer'
import type { GameController } from '../useGameController'
import '../game.css'
import { SpotlightLayer } from './Spotlight'
import { CombatPreviewPanel } from './CombatPreviewPanel'
import { canEditCard, canEditPlayer, useManualActions } from './manual'
import { actionForCombo, comboFromEvent, formatCombo, useHotkey, useHoverTarget } from '../hotkeys'
import { HotkeyEditor } from '../HotkeyEditor'

const clamp = (min: number, v: number, max: number) => Math.round(Math.max(min, Math.min(max, v)))

function useMetrics(): BoardMetrics {
  const get = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    return { width: w, height: h, isMobile: w < 768 || h < 520, isCompact: w < 1280 }
  }
  const [m, setM] = useState<BoardMetrics>(get)
  useEffect(() => {
    const on = () => setM(get())
    window.addEventListener('resize', on)
    window.addEventListener('orientationchange', on)
    return () => {
      window.removeEventListener('resize', on)
      window.removeEventListener('orientationchange', on)
    }
  }, [])
  return m
}

function cssVars(m: BoardMetrics, nOpp: number): CSSProperties {
  const { width: w, height: h } = m
  if (m.isMobile) {
    const landscape = w > h
    const hand = landscape ? clamp(52, h * 0.19, 84) : clamp(66, h * 0.1, 88)
    return {
      ['--cw-hand' as string]: `${hand}px`,
      ['--cw-my-c' as string]: `${clamp(40, landscape ? h * 0.11 : w / 6.6, 74)}px`,
      ['--cw-my-l' as string]: `${clamp(30, landscape ? h * 0.08 : w / 9, 54)}px`,
      ['--cw-opp-c' as string]: `${clamp(32, landscape ? h * 0.085 : w / 7.2, 60)}px`,
      ['--cw-opp-l' as string]: `${clamp(24, landscape ? h * 0.06 : w / 10.5, 46)}px`,
      ['--cw-mini' as string]: w < 380 && !landscape ? '26px' : '30px',
      ['--cw-pile' as string]: `${clamp(30, h * 0.05, 40)}px`,
    }
  }
  const rail = w >= 1280 ? 300 : 0
  const avail = w - rail - 24
  const oppH = h * 0.37 - 70
  const oppC = clamp(40, Math.min(oppH / (1.3934 * 1.78), avail / Math.max(1, nOpp) / 6.2), 92)
  const myC = clamp(56, (h * 0.33 - 28) / (1.3934 * 1.78), 116)
  return {
    ['--cw-hand' as string]: `${clamp(86, h * 0.165, 156)}px`,
    ['--cw-my-c' as string]: `${myC}px`,
    ['--cw-my-l' as string]: `${Math.round(myC * 0.78)}px`,
    ['--cw-opp-c' as string]: `${oppC}px`,
    ['--cw-opp-l' as string]: `${Math.round(oppC * 0.78)}px`,
    ['--cw-mini' as string]: `${clamp(30, h * 0.045, 42)}px`,
    ['--cw-pile' as string]: `${clamp(40, h * 0.07, 62)}px`,
  }
}

function HandCount({ player }: { player: PlayerState }) {
  const n = player.hand.length
  const dropId = `zone:hand:${player.id}`
  const dropState = useDropState(dropId)
  return (
    <div data-drop-id={dropId} className={clsx('flex shrink-0 items-center gap-1.5 rounded-lg', dropClass(dropState))} title={`${n} Handkarten`}>
      <div className="relative h-[26px] w-[26px]">
        {Array.from({ length: Math.max(1, Math.min(3, n)) }, (_, i) => (
          <div key={i} className="absolute top-0 h-[26px] w-[18px]" style={{ left: i * 4, rotate: `${(i - 1) * 8}deg`, opacity: n ? 1 : 0.3 }}>
            <CardBack className="h-full w-full" />
          </div>
        ))}
      </div>
      <span className="text-sm font-semibold tabular-nums">{n}</span>
    </div>
  )
}

function LibraryCount({ player }: { player: PlayerState }) {
  return (
    <span title={`Bibliothek: ${player.library.length} Karten`} className="flex shrink-0 items-center gap-1 rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-ink-2 ring-1 ring-line">
      <BookOpen size={11} /> {player.library.length}
    </span>
  )
}

function CommanderDamageChips({ player, from }: { player: PlayerState; from?: string[] }) {
  const { state } = useBoard()
  const entries = Object.entries(player.commanderDamage).filter(([id, v]) => v > 0 && (!from || from.includes(id)))
  if (!entries.length) return null
  return (
    <div className="flex flex-wrap gap-1">
      {entries.map(([id, v]) => {
        const owner = state.players.find((p) => p.commanderIds.includes(id))
        return (
          <span key={id} title={`Commanderschaden von ${cardName(state, id)}`} className={clsx('flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ring-1', v >= 15 ? 'bg-danger/20 text-[#ff8a87] ring-danger/40' : 'bg-white/5 text-ink-2 ring-line')}>
            <Crown size={10} style={{ color: owner?.color }} />
            {v}/{state.rules.commanderDamageLimit}
          </span>
        )
      })}
    </div>
  )
}

function OpponentPanel({ player, compact }: { player: PlayerState; compact?: boolean }) {
  const b = useBoard()
  const myCommanders = b.me.commanderIds
  return (
    <section
      className={clsx('relative flex min-h-0 min-w-0 flex-col rounded-2xl bg-white/[.025] ring-1 ring-line', player.eliminated && 'opacity-50 grayscale')}
      style={{ boxShadow: `inset 0 2px 0 ${player.color}66` }}
    >
      <header className="flex items-center gap-2 px-2 pt-1.5">
        <PlayerBadge player={player} size={compact ? 'sm' : 'md'} className="shrink-0" onClick={() => b.setFocusOpponent(player.id)} />
        <div className="flex min-w-0 flex-col gap-1" title={`Bibliothek: ${player.library.length}`}>
          <div className="flex items-center gap-2">
            <HandCount player={player} />
            {!compact && <LibraryCount player={player} />}
          </div>
          <CommanderDamageChips player={player} from={myCommanders} />
        </div>
        <div className="ml-auto flex shrink-0 items-end gap-1 pb-1">
          <CommandZone player={player} size="sm" />
          <Pile player={player} zone="graveyard" size="sm" />
          <Pile player={player} zone="exile" size="sm" />
        </div>
      </header>
      <Battlefield playerId={player.id} side="opp" className="min-h-0 flex-1" />
    </section>
  )
}

function MyInfo({ vertical }: { vertical?: boolean }) {
  const b = useBoard()
  const opponentsCommanders = b.state.players.filter((p) => p.id !== b.meId).flatMap((p) => p.commanderIds)
  return (
    <div className={clsx('flex gap-2', vertical ? 'flex-col items-start' : 'items-end')}>
      <div className="flex items-center gap-2">
        <PlayerBadge player={b.me} size={b.metrics.isMobile ? 'sm' : 'lg'} showName={!b.metrics.isMobile} onClick={() => b.openMenu({ playerId: b.meId, x: 80, y: window.innerHeight - 260 })} />
        <ManaPoolView />
      </div>
      <CommanderDamageChips player={b.me} from={opponentsCommanders} />
      <div className="flex items-end gap-1.5">
        <CommandZone player={b.me} />
        <Pile player={b.me} zone="library" />
        <Pile player={b.me} zone="graveyard" />
        <Pile player={b.me} zone="exile" />
      </div>
    </div>
  )
}

/** Phones: one slim row – badge, command zone, piles. Mana pool and commander damage float above. */
function MyInfoMobile() {
  const b = useBoard()
  const opponentsCommanders = b.state.players.filter((p) => p.id !== b.meId).flatMap((p) => p.commanderIds)
  return (
    <div className="relative flex min-w-0 items-end gap-1">
      <div className="pointer-events-none absolute bottom-[calc(100%+4px)] left-0 z-20 flex items-center gap-1">
        <ManaPoolView />
        <CommanderDamageChips player={b.me} from={opponentsCommanders} />
      </div>
      <PlayerBadge player={b.me} size="sm" showName={false} className="shrink-0 pr-1.5!" onClick={() => b.openMenu({ playerId: b.meId, x: 80, y: window.innerHeight - 260 })} />
      <CommandZone player={b.me} size="sm" />
      <Pile player={b.me} zone="library" size="sm" />
      <Pile player={b.me} zone="graveyard" size="sm" />
      <Pile player={b.me} zone="exile" size="sm" />
    </div>
  )
}

function TopBar({ onMenu, ctrl }: { onMenu: () => void; ctrl: GameController }) {
  const b = useBoard()
  const nav = useNavigate()
  const active = b.state.players.find((p) => p.id === b.state.activePlayerId)
  return (
    <header className={clsx('safe-top flex shrink-0 items-center gap-2 border-b border-line bg-bg/80 px-2 backdrop-blur md:px-3', b.metrics.isMobile && b.metrics.width > b.metrics.height ? 'h-10' : 'h-12')}>
      <button onClick={() => nav('/play')} className="grid h-9 w-9 place-items-center rounded-xl text-ink-2 hover:bg-white/8 hover:text-ink" aria-label="Zur Übersicht">
        <ArrowLeft size={19} />
      </button>
      <div className="min-w-0 flex-1">
        {!b.metrics.isMobile && <div className="truncate text-sm font-semibold">{b.state.title}</div>}
        <div className={clsx('flex min-w-0 items-center gap-1.5 text-muted', b.metrics.isMobile ? 'text-xs' : 'text-[11px]')}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: active?.color }} />
          <span className="truncate">
            Zug {b.state.turn} · {active?.isHuman ? 'Du' : active?.name}
            {!b.metrics.isMobile && ` · ${STEP_LABEL[b.state.step]}`}
          </span>
        </div>
        {b.metrics.isMobile && <div className="truncate text-sm font-semibold leading-tight">{STEP_LABEL[b.state.step]}</div>}
      </div>
      {b.metrics.isCompact && <PhaseTracker compact />}
      <TopBarButtons ctrl={ctrl} />
      <button onClick={onMenu} className="grid h-9 w-9 place-items-center rounded-xl text-ink-2 hover:bg-white/8 hover:text-ink" aria-label="Menü">
        <Menu size={19} />
      </button>
    </header>
  )
}

function TopBarButtons({ ctrl }: { ctrl: GameController }) {
  const b = useBoard()
  const manualMode = useSettings((s) => s.manualMode)
  const set = useSettings((s) => s.set)
  const kUndo = formatCombo(useHotkey('undo'))
  const kRedo = formatCombo(useHotkey('redo'))
  const kPause = formatCombo(useHotkey('pause'))
  const btn = 'grid h-9 w-9 place-items-center rounded-xl text-ink-2 hover:bg-white/8 hover:text-ink disabled:opacity-30'
  const full = !b.metrics.isMobile // phones: manual mode + pause live in the game menu
  return (
    <>
      {full && <button
        onClick={() => {
          set({ manualMode: !manualMode })
          toast.info(manualMode ? 'Manueller Modus aus – nur eigene Karten' : 'Manueller Modus an – auch KI-Karten änderbar')
        }}
        className={clsx(btn, manualMode && 'bg-gold/15 text-gold-2 ring-1 ring-gold/40 hover:text-gold-2')}
        aria-pressed={manualMode}
        aria-label="Manueller Modus"
        title={manualMode ? 'Manueller Modus an: Menüs, Ziehen und Tastenkürzel auch für KI-Karten' : 'Manueller Modus aus: nur eigene Karten änderbar'}
      >
        <Wrench size={17} />
      </button>}
      {full && !b.state.finished && !ctrl.remote && (
        <button
          onClick={() => ctrl.setPaused(!ctrl.paused)}
          className={clsx(btn, ctrl.paused && 'bg-gold/15 text-gold-2 ring-1 ring-gold/40 hover:text-gold-2')}
          aria-pressed={ctrl.paused}
          aria-label={ctrl.paused ? 'KI weiterlaufen lassen' : 'KI anhalten'}
          title={`${ctrl.paused ? 'KI weiterlaufen lassen' : 'KI anhalten'} (${kPause})`}
        >
          {ctrl.paused ? <Play size={17} /> : <Pause size={17} />}
        </button>
      )}
      <button onClick={ctrl.undo} disabled={!ctrl.canUndo} className={btn} aria-label="Rückgängig" title={`Rückgängig (${kUndo})`}>
        <Undo2 size={18} />
      </button>
      <button onClick={ctrl.redo} disabled={!ctrl.canRedo} className={btn} aria-label="Wiederherstellen" title={`Wiederherstellen (${kRedo})`}>
        <Redo2 size={18} />
      </button>
    </>
  )
}

/** Keyboard shortcuts: card / player under the mouse, global ones anywhere. */
function useBoardHotkeys(ctrl: GameController) {
  const b = useBoard()
  const m = useManualActions()
  const ref = useRef({ b, m, ctrl })
  ref.current = { b, m, ctrl }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (document.querySelector('[data-hotkey-capture]')) return
      if (e.repeat && !['lifeUp', 'lifeDown'].includes(actionForCombo(comboFromEvent(e) ?? '', useSettings.getState().hotkeys ?? {})?.id ?? '')) return
      const combo = comboFromEvent(e)
      if (!combo) return
      const def = actionForCombo(combo, useSettings.getState().hotkeys ?? {})
      if (!def) return
      const { b, m, ctrl } = ref.current
      const hov = useHoverTarget.getState()
      if (def.scope === 'card') {
        if (!hov.cardId || !b.state.cards[hov.cardId]) return
        e.preventDefault()
        m.runCard(def.id, hov.cardId)
        return
      }
      if (def.scope === 'player') {
        if (!hov.playerId) return
        e.preventDefault()
        m.runPlayer(def.id, hov.playerId)
        return
      }
      e.preventDefault()
      const hoveredPlayer = hov.playerId ?? (hov.cardId ? b.state.cards[hov.cardId]?.controller : undefined) ?? b.meId
      switch (def.id) {
        case 'undo':
          ctrl.undo()
          break
        case 'redo':
          ctrl.redo()
          break
        case 'pause':
          if (!b.state.finished) {
            ctrl.setPaused(!ctrl.paused)
            toast.info(ctrl.paused ? 'KI läuft weiter' : 'KI angehalten')
          }
          break
        case 'draw':
        case 'untapAll':
          m.runPlayer(def.id, hoveredPlayer)
          break
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
}

function HelpContent() {
  const rows: [string, string][] = [
    ['Land / Zauber spielen', 'Karte aus der Hand aufs Schlachtfeld ziehen (oder anklicken).'],
    ['Zauber mit Ziel', 'Karte direkt auf das Ziel ziehen – leuchtende Karten/Spieler sind gültig.'],
    ['Commander wirken', 'Commander aus der Kommandozone aufs Schlachtfeld ziehen.'],
    ['Angreifen', 'In der Angriffsphase Kreaturen auf einen Gegner ziehen oder antippen. Taste A = alle.'],
    ['Blocken', 'Eigene Kreatur auf einen Angreifer ziehen.'],
    ['Tappen / Mana', 'Doppelklick auf eine bleibende Karte.'],
    ['Alle Aktionen', 'Rechtsklick (Desktop) oder antippen (Handy) öffnet das Kartenmenü.'],
    ['Karte groß ansehen', 'Maus darüber halten oder lange drücken.'],
    ['Manuell korrigieren', 'Karten auf Friedhof, Exil, Hand oder Bibliothek ziehen; Leben übers Spielermenü. Im manuellen Modus (Schraubenschlüssel oben) geht das auch mit den Karten der KI – z. B. auf ein anderes Schlachtfeld ziehen, um die Kontrolle zu wechseln.'],
    ['Tastenkürzel', 'Maus über eine Karte halten und Taste drücken: U = +1/+1-Marke, D = duplizieren, T = tappen, G = Friedhof … Alle Tasten siehst und änderst du im Spielmenü unter „Tastenkürzel“.'],
    ['Kampfvorschau', 'Beim Angreifen und Blocken zeigen die Karten, wer stirbt (Totenkopf) und wie viel Schaden sie nehmen; neben dem Leben steht, was danach übrig bleibt.'],
    ['Weiter / Passen', 'Großer Knopf unten rechts oder Leertaste.'],
    ['Rückgängig / Wiederherstellen', 'Strg+Z geht eine Entscheidung zurück (auch Passen), Strg+Y wieder vor. P hält die KI an.'],
  ]
  return (
    <div className="space-y-2.5">
      {rows.map(([a, t]) => (
        <div key={a} className="rounded-xl bg-white/[.03] p-3 ring-1 ring-line">
          <div className="text-sm font-medium">{a}</div>
          <div className="text-sm text-ink-2">{t}</div>
        </div>
      ))}
    </div>
  )
}

function GameMenu({ open, onClose, onTokens, onLog, onHelp, onKeys, ctrl }: { open: boolean; onClose: () => void; onTokens: () => void; onLog: () => void; onHelp: () => void; onKeys: () => void; ctrl: GameController }) {
  const b = useBoard()
  const nav = useNavigate()
  const s = useSettings()
  const [confirmConcede, setConfirmConcede] = useState(false)
  const item = (icon: React.ReactNode, label: string, onClick: () => void, tone?: string) => (
    <button
      onClick={() => {
        onClick()
      }}
      className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-white/6', tone ?? 'text-ink-2 hover:text-ink')}
    >
      {icon}
      {label}
    </button>
  )
  return (
    <Sheet open={open} onClose={onClose} title="Spielmenü">
      <div className="space-y-4">
        <div className="space-y-0.5">
          {item(<Sparkles size={17} />, 'Token erstellen', () => { onClose(); onTokens() })}
          {item(<HandIcon size={17} />, 'Karte ziehen', () => { b.dispatch({ type: 'draw', playerId: b.meId, count: 1 }); onClose() })}
          {item(<Shuffle size={17} />, 'Bibliothek mischen', () => { b.dispatch({ type: 'shuffle', playerId: b.meId }); onClose() })}
          {item(<RotateCcw size={17} />, 'Alles enttappen', () => { b.dispatch({ type: 'untapAll', playerId: b.meId }); onClose() })}
          {item(<ListOrdered size={17} />, 'Spielverlauf', () => { onClose(); onLog() })}
          {!b.remote && !b.state.finished && item(ctrl.paused ? <Play size={17} /> : <Pause size={17} />, ctrl.paused ? 'KI weiterlaufen lassen' : 'KI anhalten', () => { ctrl.setPaused(!ctrl.paused); onClose() })}
          {!b.metrics.isMobile && item(<Keyboard size={17} />, 'Tastenkürzel ansehen & ändern', () => { onClose(); onKeys() })}
          {item(<HelpCircle size={17} />, 'Steuerung & Hilfe', () => { onClose(); onHelp() })}
        </div>
        <div className="rounded-2xl bg-white/[.03] px-3 py-1 ring-1 ring-line">
          <Toggle
            checked={s.manualMode}
            onChange={(v) => s.set({ manualMode: v })}
            label="Manueller Modus"
            description="Kartenmenü, Ziehen & Ablegen und Tastenkürzel auch für die Karten und Spieler der KI: Marken, tappen, duplizieren, verschieben, Kontrolle wechseln, ziehen lassen …"
          />
        </div>
        <div className="rounded-2xl bg-white/[.03] p-3 ring-1 ring-line">
          <div className="mb-2 text-sm font-medium">Tempo der KI</div>
          <Segmented
            value={s.gameSpeed}
            onChange={(v) => s.set({ gameSpeed: v })}
            options={[
              { value: 'slow', label: 'Gemütlich' },
              { value: 'normal', label: 'Normal' },
              { value: 'fast', label: 'Schnell' },
            ]}
            className="w-full"
            layoutId="speed-seg"
          />
          <div className="mb-2 mt-4 text-sm font-medium">Ereignisse in der Mitte anzeigen</div>
          <Segmented
            value={s.eventSpotlight ?? 'full'}
            onChange={(v) => s.set({ eventSpotlight: v })}
            options={[
              { value: 'full', label: 'Groß' },
              { value: 'compact', label: 'Kompakt' },
              { value: 'off', label: 'Aus' },
            ]}
            className="w-full"
            layoutId="spot-seg"
          />
          <p className="mt-1.5 text-xs text-muted">Zauber, Auflösungen, Angriffe und Trigger werden kurz groß eingeblendet – tippen überspringt.</p>
          <div className="mt-2 divide-y divide-line">
            <Toggle checked={s.showHints} onChange={(v) => s.set({ showHints: v })} label="Hinweise anzeigen" />
            <Toggle checked={s.hoverPreview} onChange={(v) => s.set({ hoverPreview: v })} label="Karten-Zoom beim Überfahren" />
            <Toggle checked={s.haptics} onChange={(v) => s.set({ haptics: v })} label="Vibration (Handy)" />
          </div>
        </div>
        <div className="space-y-0.5">
          {item(<BookOpen size={17} />, 'Zur Spielübersicht', () => nav('/play'))}
          {!b.me.eliminated && !b.state.finished && (confirmConcede ? (
            <div className="flex items-center gap-2 rounded-xl bg-danger/10 p-2">
              <span className="flex-1 text-sm">Wirklich aufgeben?</span>
              <Button size="sm" variant="ghost" onClick={() => setConfirmConcede(false)}>Nein</Button>
              <Button size="sm" variant="danger" onClick={() => { b.dispatch({ type: 'concede', playerId: b.meId }, { undoable: false }); setConfirmConcede(false); onClose() }}>Aufgeben</Button>
            </div>
          ) : (
            item(<Flag size={17} />, 'Aufgeben', () => setConfirmConcede(true), 'text-[#ff8a87]')
          ))}
        </div>
      </div>
    </Sheet>
  )
}

/** Forge's question, when it is answered on the board (choose attackers, targets, pay costs …). */
function ReconnectBar() {
  const b = useBoard()
  if (!b.remote || b.state.remote?.status !== 'reconnecting') return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+12px)] z-[210] flex justify-center px-3">
      <div data-testid="forge-reconnect" className="glass flex items-center gap-3 rounded-2xl border border-white/15 px-4 py-2.5 text-sm">
        <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-gold border-t-transparent" />
        Verbindung wird wiederhergestellt …
      </div>
    </div>
  )
}

function RemotePromptBar() {
  const b = useBoard()
  const rp = b.remote ? b.state.remote?.prompt : null
  const open = !!rp && !rp.priority && !b.targeting && !b.myDecision && !!rp.message.trim()
  // while passing on our own: only a question that stays (Forge's prompts arrive in pieces)
  const settled = useSettled(open && !!b.state.remote?.skipping)
  if (!rp || !open || (b.state.remote?.skipping && !settled)) return null
  let lines = rp.message.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  // attacking and blocking explain themselves (glowing creatures, arrows, the big button): only say why something did not work
  if (b.state.step === 'declareAttackers' || b.state.step === 'declareBlockers') lines = lines.slice(1)
  if (!lines.length) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+56px)] z-[65] flex justify-center px-3">
      <div data-testid="forge-prompt" className="glass pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl border border-gold/40 px-4 py-2.5 shadow-[0_10px_40px_-10px_rgb(var(--acc-rgb)/.5)]">
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-gold" />
        <div className="min-w-0 text-sm">
          <div className="font-medium">{lines[0]}</div>
          {lines.slice(1).map((l, i) => (
            <div key={i} className="text-xs text-muted">{l}</div>
          ))}
        </div>
        {rp.cancel.enabled && rp.ok.enabled && (
          <button onClick={rp.cancel.endsTurn ? b.remote!.endTurn : b.remote!.cancel} className="shrink-0 rounded-lg px-2 py-1 text-xs text-ink-2 hover:bg-white/10">
            {rp.cancel.label || 'Abbrechen'}
          </button>
        )}
      </div>
    </div>
  )
}

function TargetingBar() {
  const b = useBoard()
  const t = b.targeting
  if (!t) return null
  const req = t.requirements[t.index]
  const src = t.source.type === 'decision' ? t.source.sourceCardId : t.source.cardId
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+56px)] z-[65] flex justify-center px-3">
      <div className="glass pointer-events-auto flex max-w-xl items-center gap-3 rounded-2xl border border-gold/40 px-4 py-2.5 shadow-[0_10px_40px_-10px_rgb(var(--acc-rgb)/.5)]">
        <span className="h-2 w-2 animate-pulse rounded-full bg-gold" />
        <div className="min-w-0 text-sm">
          <div className="font-medium">{req?.prompt || 'Ziel wählen'}</div>
          {src && <div className="truncate text-xs text-muted">für {cardName(b.state, src)} · {t.chosen[t.index]?.length ?? 0}/{req?.max ?? 1}</div>}
        </div>
        {t.source.type !== 'decision' && (
          <button onClick={b.cancelTargeting} className="rounded-lg px-2 py-1 text-xs text-ink-2 hover:bg-white/10">Abbrechen</button>
        )}
      </div>
    </div>
  )
}

/** Decisions shown as a modal dialog (the spotlight must not cover them). */
const DIALOG_DECISIONS = new Set(['mulligan', 'mulliganBottom', 'discard', 'chooseCards', 'scry', 'orderCards', 'orderItems', 'chooseMode', 'chooseOption', 'yesNo', 'chooseNumber', 'chooseColor'])

function MobileStackChip({ onOpen }: { onOpen: () => void }) {
  const { state } = useBoard()
  if (!state.stack.length) return null
  return (
    <button onClick={onOpen} data-spot-anchor="stack" className="glass absolute right-2 top-2 z-30 flex items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1.5 text-xs font-medium text-gold-2 shadow-lg">
      <Layers size={13} /> Stapel ({state.stack.length})
    </button>
  )
}

/**
 * My info, the hand, the action button: both sides get the width of the wider one, so the hand stays in the
 * middle whatever the button or its hint say (long hints wrap instead of pushing the hand aside).
 */
function CenteredHandRow({ left, right, height, className, pad }: { left: ReactNode; right: ReactNode; height: string; className?: string; pad?: string }) {
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState(0)
  useLayoutEffect(() => {
    const els = [leftRef.current, rightRef.current].filter((e): e is HTMLDivElement => !!e)
    const measure = () => setSide(Math.ceil(Math.max(...els.map((e) => e.scrollWidth))))
    measure()
    const ro = new ResizeObserver(measure)
    els.forEach((e) => ro.observe(e))
    return () => ro.disconnect()
  }, [])
  const col = side ? `${side}px` : 'auto'
  return (
    <div className={clsx('grid shrink-0 grid-rows-[minmax(0,1fr)] items-end', className)} style={{ height, gridTemplateColumns: `${col} minmax(0,1fr) ${col}` }}>
      <div className={clsx('relative z-20 min-w-0', pad)}>
        <div ref={leftRef} className="w-max">{left}</div>
      </div>
      <Hand className="self-stretch" />
      <div className={clsx('relative z-20 flex min-w-0 justify-end', pad)}>
        <div ref={rightRef} className="w-max">{right}</div>
      </div>
    </div>
  )
}

function BoardInner({ ctrl }: { ctrl: GameController }) {
  const b = useBoard()
  const { state, meId, metrics } = b
  const [menuOpen, setMenuOpen] = useState(false)
  const [tokens, setTokens] = useState(false)
  const [logOpen, setLogOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [stackOpen, setStackOpen] = useState(false)
  const manualMode = useSettings((x) => x.manualMode)
  const opponents = state.players.filter((p) => p.id !== meId)
  const focused = opponents.find((p) => p.id === b.focusOpponent && !p.eliminated) ?? opponents.find((p) => !p.eliminated) ?? opponents[0]
  const vars = useMemo(() => cssVars(metrics, opponents.length), [metrics, opponents.length])

  useBoardHotkeys(ctrl)

  const getTargets = useCallback(
    (p: DragPayload) => {
      const m = new Map<string, TargetKind>()
      const card = state.cards[p.cardId]
      if (!card) return m
      const opts = b.playable[card.id] ?? []
      const d = b.myDecision
      const rp = b.remote ? state.remote?.prompt : null
      if (rp && !rp.priority && rp.selectable.includes(`card:${card.id}`)) {
        // combat in Forge: drag an attacker onto a player / planeswalker, a blocker onto an attacker
        if (state.step === 'declareAttackers') rp.selectable.filter((x) => !x.startsWith('card:') || state.cards[x.slice(5)]?.controller !== meId).forEach((x) => m.set(x, 'play'))
        if (state.step === 'declareBlockers') (state.combat?.attackers ?? []).forEach((a) => m.set(`card:${a.cardId}`, 'play'))
        return m
      }
      if (d?.kind === 'declareAttackers' && d.candidates.includes(card.id)) {
        attackTargetsOf(state, card.id).forEach((t) => m.set(refId(t), 'play'))
        return m
      }
      if (d?.kind === 'declareBlockers' && d.candidates.includes(card.id)) {
        blockOptionsOf(state, card.id).forEach((a) => m.set(`card:${a}`, 'play'))
        return m
      }
      if (card.zone !== 'battlefield' && opts.some((o) => o.kind === 'land' || o.kind === 'cast')) m.set(`zone:battlefield:${meId}`, 'play')
      // Forge: drop an Aura, Equipment or targeted spell on what it should hit
      if (b.remote && opts.length) remoteDropTargets(state, card.id).forEach((t) => m.set(t, 'play'))
      for (const o of opts) {
        if ((o.kind === 'cast' || o.kind === 'activate') && o.requirements?.[0]) o.requirements[0].legal.forEach((t) => m.set(refId(t), 'play'))
      }
      if (canEditCard(state, meId, card.id, manualMode)) {
        const add = (id: string) => !m.has(id) && m.set(id, 'manual')
        // zones always belong to the card's owner
        for (const z of ['graveyard', 'exile', 'library', 'hand'] as const) if (card.zone !== z) add(`zone:${z}:${card.owner}`)
        if (card.isCommander && card.zone !== 'command') add(`zone:command:${card.owner}`)
        // battlefields: put it into play for / hand control to that player
        for (const p of state.players) {
          if (p.eliminated) continue
          if (card.zone === 'battlefield' && p.id === card.controller) continue
          if (p.id === meId || canEditPlayer(state, meId, p.id, manualMode)) add(`zone:battlefield:${p.id}`)
        }
      }
      return m
    },
    [state, b.playable, b.myDecision, meId, manualMode],
  )

  const onDrop = useCallback(
    (p: DragPayload, target: string | null, at?: { x: number; y: number }) => {
      if (!target) return
      const card = state.cards[p.cardId]
      if (!card) return
      const opts = b.playable[card.id] ?? []
      const d = b.myDecision
      const [kind, zone, zonePlayer] = target.split(':')
      const rp = b.remote ? state.remote?.prompt : null
      if (b.remote && rp && !rp.priority && rp.selectable.includes(`card:${card.id}`) && (kind === 'player' || kind === 'card')) {
        const ref = refFromId(target)
        if (!ref) return
        // Forge's combat prompts: name the defender (attack) or the attacker (block) first, then click the own creature
        b.remote.assign(card.id, ref)
        return
      }
      // zones: playing a card goes to Forge, everything else is a manual move (as in our own games)
      if (b.remote && kind !== 'zone') {
        const ref = refFromId(target)
        // play it; the card or player it was dropped on is chosen as soon as Forge asks for a target
        if (ref && opts.length) b.remote.play(card.id, ref)
        return
      }
      if (d?.kind === 'declareAttackers' && d.candidates.includes(card.id) && (kind === 'player' || kind === 'card')) {
        const ref = refFromId(target)
        if (ref) b.toggleAttack(card.id, ref)
        return
      }
      if (d?.kind === 'declareBlockers' && d.candidates.includes(card.id) && kind === 'card') {
        b.toggleBlock(card.id, target.slice(5))
        return
      }
      if (kind === 'zone') {
        if (zone === 'battlefield' && zonePlayer && zonePlayer !== meId) {
          // manual: into play for another player, or hand over control
          b.dispatch({ type: 'moveCard', playerId: meId, cardId: card.id, to: 'battlefield', toPlayer: zonePlayer })
          return
        }
        if (zone === 'battlefield') {
          if (card.zone === 'battlefield') {
            if (card.controller !== meId) b.dispatch({ type: 'moveCard', playerId: meId, cardId: card.id, to: 'battlefield', toPlayer: meId })
            return
          }
          const plays = opts.filter((o) => o.kind === 'land' || o.kind === 'cast')
          // several ways to play it (two-faced land, modal DFC, alternative costs) → let the player pick
          if (plays.length > 1 && at) {
            b.openMenu({ cardId: card.id, x: at.x, y: at.y })
            return
          }
          if (card.owner !== meId && card.controller !== meId) {
            b.dispatch({ type: 'moveCard', playerId: meId, cardId: card.id, to: 'battlefield', toPlayer: meId })
            return
          }
          const play = plays[0]
          if (play) {
            b.startPlay(card.id, play)
            return
          }
          toast.info(`${cardName(state, card.id)} kann gerade nicht gespielt werden.`, {
            label: 'Trotzdem ablegen',
            onClick: () => b.dispatch({ type: 'moveCard', playerId: meId, cardId: card.id, to: 'battlefield', toPlayer: meId }),
          })
          return
        }
        b.dispatch({ type: 'moveCard', playerId: meId, cardId: card.id, to: zone as 'graveyard', position: zone === 'library' ? 'top' : undefined })
        return
      }
      const ref = refFromId(target)
      if (!ref) return
      const o = opts.find((x) => (x.kind === 'cast' || x.kind === 'activate') && x.requirements?.[0]?.legal.some((l) => refId(l) === target))
      if (o) b.startPlay(card.id, o, ref)
    },
    [state, b, meId],
  )

  const commonOverlays = (
    <>
      <CombatArrows />
      <FloatingNumbers events={ctrl.events} tick={ctrl.eventTick} />
      <TurnBanner />
      <TargetingBar />
      <RemotePromptBar />
      <ReconnectBar />
      <BoardMenu />
      <ZoneViewer />
      <DecisionLayer />
      <SpotlightLayer decisionOpen={!!b.myDecision && DIALOG_DECISIONS.has(b.myDecision.kind)} isMobile={metrics.isMobile} />
      <GameMenu open={menuOpen} onClose={() => setMenuOpen(false)} onTokens={() => setTokens(true)} onLog={() => setLogOpen(true)} onHelp={() => setHelpOpen(true)} onKeys={() => setKeysOpen(true)} ctrl={ctrl} />
      <Sheet open={keysOpen} onClose={() => setKeysOpen(false)} title="Tastenkürzel">
        <HotkeyEditor />
      </Sheet>
      <CombatPreviewPanel />
      {ctrl.paused && !state.finished && (
        <button
          onClick={() => ctrl.setPaused(false)}
          className="glass fixed bottom-[calc(env(safe-area-inset-bottom)+12px)] left-1/2 z-[66] flex -translate-x-1/2 items-center gap-2 rounded-full border border-gold/40 px-4 py-2 text-sm font-medium text-gold-2 shadow-xl"
        >
          <Pause size={15} /> KI angehalten – weiter
        </button>
      )}
      <TokenDialog open={tokens} onClose={() => setTokens(false)} />
      <Sheet open={logOpen} onClose={() => setLogOpen(false)} title="Spielverlauf">
        <GameLog className="max-h-[70dvh]" limit={300} />
      </Sheet>
      <Sheet open={helpOpen} onClose={() => setHelpOpen(false)} title="Steuerung">
        <HelpContent />
      </Sheet>
      <Sheet open={stackOpen && state.stack.length > 0} onClose={() => setStackOpen(false)} title="Stapel">
        <StackView />
      </Sheet>
      {ctrl.error && (
        <div className="fixed inset-x-0 top-14 z-[66] mx-auto w-fit max-w-[92vw] rounded-xl bg-danger/20 px-4 py-2 text-sm text-[#ffb4b1] ring-1 ring-danger/40">{ctrl.error}</div>
      )}
    </>
  )

  if (metrics.isMobile) {
    const landscape = metrics.width > metrics.height
    const oppStrip = (
      <div className={clsx('no-scrollbar flex shrink-0 gap-1', landscape ? 'flex-col overflow-y-auto py-1 pl-1.5' : 'overflow-x-auto px-2 py-1.5')}>
        {opponents.map((p) => (
          <div key={p.id} className={clsx('shrink-0 rounded-2xl', focused?.id === p.id && 'bg-white/[.06] ring-1 ring-white/15')}>
            <PlayerBadge player={p} size="sm" showName={!landscape} onClick={() => b.setFocusOpponent(p.id)} />
          </div>
        ))}
      </div>
    )
    const focusedBoard = focused && (
      <section
        className={clsx('relative flex min-h-0 min-w-0 flex-col rounded-2xl bg-white/[.025] ring-1 ring-line', landscape ? 'flex-1' : 'mx-1.5 basis-[31%]')}
        style={{ boxShadow: `inset 0 2px 0 ${focused.color}66` }}
      >
        <div className={clsx('flex items-center gap-2 px-2 pt-1 text-xs text-muted', landscape && 'pointer-events-none absolute inset-x-0 top-0 z-10 [&_button]:pointer-events-auto [&_[data-drop-id]]:pointer-events-auto')}>
          {!landscape && <span className="truncate font-medium" style={{ color: focused.color }}>{focused.name}</span>}
          <span className={clsx(landscape && 'ml-auto')}>
            <HandCount player={focused} />
          </span>
          <CommanderDamageChips player={focused} from={b.me.commanderIds} />
          <div className={clsx('flex items-end gap-1', !landscape && 'ml-auto')}>
            <CommandZone player={focused} size="sm" />
            <Pile player={focused} zone="graveyard" size="sm" />
            <Pile player={focused} zone="exile" size="sm" />
          </div>
        </div>
        <Battlefield playerId={focused.id} side="opp" className="min-h-0 flex-1" />
        <MobileStackChip onOpen={() => setStackOpen(true)} />
      </section>
    )
    return (
      <DndProvider getTargets={getTargets} onDrop={onDrop}>
        <div className="game-felt flex h-dvh flex-col overflow-hidden" style={vars}>
          <TopBar onMenu={() => setMenuOpen(true)} ctrl={ctrl} />
          {landscape ? (
            <>
              <div className="flex min-h-0 basis-[34%] gap-1.5 pr-1.5 pt-1">
                {oppStrip}
                {focusedBoard}
              </div>
              <Battlefield playerId={meId} side="me" className="mx-1.5 mt-1 min-h-0 flex-1" />
              <CenteredHandRow className="safe-bottom gap-2 px-2" height="calc(var(--cw-hand) * 1.3934 * 0.72)" left={<MyInfoMobile />} right={<ActionBar compact />} pad="pb-1.5" />
            </>
          ) : (
            <>
              {oppStrip}
              {focusedBoard}
              <Battlefield playerId={meId} side="me" className="mx-1.5 mt-1 min-h-0 flex-1" />
              <div className="relative z-20 flex shrink-0 items-end justify-between gap-2 px-2 pt-1">
                <MyInfoMobile />
                <ActionBar compact narrow className="shrink-0" />
              </div>
              <div className="safe-bottom shrink-0" style={{ height: `calc(var(--cw-hand) * 1.3934 + 22px)` }}>
                <Hand />
              </div>
            </>
          )}
        </div>
        {commonOverlays}
      </DndProvider>
    )
  }

  return (
    <DndProvider getTargets={getTargets} onDrop={onDrop}>
      <div className="game-felt flex h-dvh flex-col overflow-hidden" style={vars}>
        <TopBar onMenu={() => setMenuOpen(true)} ctrl={ctrl} />
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col gap-2 p-2">
            <div className="grid min-h-0 basis-[37%] gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, opponents.length)}, minmax(0, 1fr))` }}>
              {opponents.map((p) => (
                <OpponentPanel key={p.id} player={p} compact={opponents.length > 2} />
              ))}
            </div>
            <div className="relative flex min-h-0 flex-1 flex-col rounded-2xl bg-white/[.02] ring-1 ring-line">
              <Battlefield playerId={meId} side="me" className="min-h-0 flex-1" />
              {metrics.isCompact && state.stack.length > 0 && (
                <div className="absolute right-2 top-2 z-30 w-72">
                  <div className="glass rounded-2xl border border-white/10 p-2 shadow-2xl">
                    <StackView />
                  </div>
                </div>
              )}
            </div>
            <CenteredHandRow className="gap-3" height="calc(var(--cw-hand) * 1.3934 * 0.8)" left={<MyInfo />} right={<ActionBar layout="stack" className="w-[280px]" />} pad="pb-1.5" />
          </div>
          {!metrics.isCompact && (
            <aside className="flex w-[300px] shrink-0 flex-col gap-3 border-l border-line bg-bg-2/60 p-3">
              <PhaseTracker />
              <StackView />
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <ListOrdered size={13} /> Spielverlauf
                </div>
                <GameLog className="min-h-0 flex-1" />
              </div>
            </aside>
          )}
        </div>
      </div>
      {commonOverlays}
    </DndProvider>
  )
}

export function Board({ ctrl }: { ctrl: GameController & { state: GameState } }) {
  const metrics = useMetrics()
  return (
    <BoardProvider state={ctrl.state} dispatch={ctrl.dispatch} metrics={metrics} remote={ctrl.remote ?? null}>
      <LayoutGroup>
        <BoardInner ctrl={ctrl} />
      </LayoutGroup>
    </BoardProvider>
  )
}

