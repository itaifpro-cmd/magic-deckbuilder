/**
 * In-game context menu for cards, players and zones (right-click / long-press / "⋯").
 * Popover on desktop, bottom sheet on phones.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import {
  ArrowDownToLine, ArrowRightLeft, ArrowUpToLine, Ban, Copy, ExternalLink, Eye, Hand as HandIcon, Hash, Heart, Minus, Plus, RefreshCw, RotateCw, Shuffle, Skull,
  Sparkles, StickyNote, Swords, Crown, Layers, Droplet, Undo2, Wrench,
} from 'lucide-react'
import type { CardId, PlayerId, ZoneName } from '@/engine/types'
import { toast } from '@/components/ui/toast'
import { useSettings } from '@/store/settings'
import { formatCombo, hotkeyMap } from '../hotkeys'
import { useManualActions } from './manual'
import { Sheet } from '@/components/ui/Sheet'
import { cardLinks } from '@/lib/links'
import { cardImageOf, cardName, defOf, viewOf } from '../engineSafe'
import { useBoard } from './context'
import { ManaSymbol } from '@/components/cards/ManaCost'

interface Item {
  label: string
  icon?: ReactNode
  onClick?: () => void
  href?: string
  tone?: 'gold' | 'danger'
  hint?: string
  /** keyboard shortcut shown on the right */
  kbd?: string
}
interface Group {
  title?: string
  items: Item[]
}

function useCardGroups(cardId: CardId, close: () => void): Group[] {
  const b = useBoard()
  const m = useManualActions()
  const keys = useSettings((x) => x.hotkeys)
  const { state, meId } = b
  const card = state.cards[cardId]
  const def = defOf(state, cardId)
  const view = card?.zone === 'battlefield' ? viewOf(state, cardId) : null
  return useMemo(() => {
    if (!card || !def) return []
    const map = hotkeyMap(keys ?? {})
    const groups: Group[] = []
    const editable = m.canEdit(cardId)
    const run = (id: string) => () => {
      close()
      m.runCard(id, cardId)
    }
    const it = (id: string, label: string, icon: ReactNode): Item => ({ label, icon, onClick: run(id), kbd: formatCombo(map[id]) })
    const opts = b.playable[cardId] ?? []
    if (opts.length) {
      groups.push({
        title: 'Spielen',
        items: opts.map((o) => ({
          label: o.label,
          hint: o.color ? undefined : o.cost,
          icon: o.color ? <ManaSymbol symbol={`{${o.color}}`} size={15} /> : o.kind === 'mana' ? <Droplet size={15} /> : o.kind === 'activate' ? <Sparkles size={15} /> : <Sparkles size={15} />,
          tone: 'gold' as const,
          onClick: () => {
            close()
            b.startPlay(cardId, o)
          },
        })),
      })
    }
    if (b.myDecision?.kind === 'declareAttackers' && b.myDecision.candidates.includes(cardId)) {
      groups.push({ items: [{ label: b.attackDraft.some((a) => a.cardId === cardId) ? 'Nicht angreifen' : 'Angreifen', icon: <Swords size={15} />, onClick: () => { b.toggleAttack(cardId); close() } }] })
    }
    if (editable) {
      const items: Item[] = []
      if (card.zone === 'battlefield') {
        items.push(it('tap', card.tapped ? 'Enttappen' : 'Tappen', <RotateCw size={15} />))
        if (view?.isCreature || card.counters['+1/+1']) {
          items.push(it('plusCounter', '+1/+1-Marke', <Plus size={15} />))
          if ((card.counters['+1/+1'] ?? 0) > 0) items.push(it('plusCounterRemove', '+1/+1-Marke entfernen', <Minus size={15} />))
          items.push(it('minusCounter', '−1/−1-Marke', <Minus size={15} />))
          if ((card.counters['-1/-1'] ?? 0) > 0) items.push(it('minusCounterRemove', '−1/−1-Marke entfernen', <Plus size={15} />))
        }
        if (view?.isPlaneswalker) {
          items.push(it('loyaltyUp', 'Loyalität +1', <Plus size={15} />))
          items.push(it('loyaltyDown', 'Loyalität −1', <Minus size={15} />))
        }
        for (const k of Object.keys(card.counters).filter((k) => !['+1/+1', '-1/-1', 'loyalty'].includes(k) && card.counters[k])) {
          items.push({ label: `${k}-Marke +1`, icon: <Plus size={15} />, onClick: () => { close(); b.dispatch({ type: 'adjustCounter', playerId: meId, cardId, counter: k, delta: 1 }) } })
          items.push({ label: `${k}-Marke −1`, icon: <Minus size={15} />, onClick: () => { close(); b.dispatch({ type: 'adjustCounter', playerId: meId, cardId, counter: k, delta: -1 }) } })
        }
        items.push(it('otherCounter', 'Andere Marke …', <Hash size={15} />))
        if (card.controller !== meId) items.push(it('control', 'Kontrolle übernehmen', <ArrowRightLeft size={15} />))
        else if (card.owner !== meId) items.push(it('control', 'Kontrolle zurückgeben', <ArrowRightLeft size={15} />))
      }
      items.push(it('duplicate', 'Duplizieren (Token-Kopie)', <Copy size={15} />))
      if (def.back) items.push(it('transform', 'Transformieren', <RefreshCw size={15} />))
      items.push(it('note', card.note ? 'Notiz ändern' : 'Notiz', <StickyNote size={15} />))
      groups.push({ title: card.controller === meId || card.owner === meId ? 'Aktionen' : 'Aktionen (manuell)', items })
      const moves: Item[] = []
      if (card.zone !== 'battlefield') moves.push(it('toBattlefield', 'Aufs Schlachtfeld (ohne Kosten)', <Layers size={15} />))
      if (card.zone !== 'hand') moves.push(it('toHand', 'Auf die Hand', <HandIcon size={15} />))
      if (card.zone !== 'graveyard') moves.push(it('toGraveyard', card.zone === 'hand' ? 'Abwerfen' : 'Auf den Friedhof', <Skull size={15} />))
      if (card.zone !== 'exile') moves.push(it('toExile', 'Ins Exil', <Ban size={15} />))
      moves.push(it('toLibraryTop', 'Oben auf die Bibliothek', <ArrowUpToLine size={15} />))
      moves.push(it('toLibraryBottom', 'Unter die Bibliothek', <ArrowDownToLine size={15} />))
      if (card.isCommander && card.zone !== 'command') moves.push(it('toCommand', 'In die Kommandozone', <Crown size={15} />))
      groups.push({ title: 'Verschieben', items: moves })
    } else if (!m.manualMode) {
      groups.push({ items: [{ label: 'Manuellen Modus einschalten', hint: 'fremde Karten ändern', icon: <Wrench size={15} />, onClick: () => { useSettings.getState().set({ manualMode: true }); toast.info('Manueller Modus an') } }] })
    }
    groups.push({
      title: 'Quellen',
      items: cardLinks({ name: def.name }, { commander: !!card.isCommander })
        .filter((l) => l.id === 'scryfall' || l.id === 'edhrec')
        .map((l) => ({ label: `Auf ${l.label} öffnen`, icon: <ExternalLink size={15} />, href: l.url })),
    })
    return groups
  }, [card, def, view, b, m, keys, cardId, meId, close])
}

function usePlayerGroups(playerId: PlayerId, close: () => void): Group[] {
  const b = useBoard()
  const m = useManualActions()
  const keys = useSettings((x) => x.hotkeys)
  const { state, meId } = b
  const p = state.players.find((x) => x.id === playerId)
  if (!p) return []
  const map = hotkeyMap(keys ?? {})
  const life = (delta: number) => () => b.dispatch({ type: 'adjustLife', playerId: meId, target: playerId, delta })
  const groups: Group[] = [
    {
      title: `${p.name} – Leben ${p.life}`,
      items: [
        { label: '+1 Leben', icon: <Heart size={15} />, onClick: life(1), kbd: formatCombo(map.lifeUp) },
        { label: '−1 Leben', icon: <Minus size={15} />, onClick: life(-1), kbd: formatCombo(map.lifeDown) },
        { label: '+5 Leben', icon: <Heart size={15} />, onClick: life(5) },
        { label: '−5 Leben', icon: <Minus size={15} />, onClick: life(-5) },
        { label: 'Giftmarke +1', icon: <Droplet size={15} />, onClick: () => b.dispatch({ type: 'adjustCounter', playerId: meId, target: playerId, counter: 'poison', delta: 1 }), kbd: formatCombo(map.poison) },
        ...(p.poison > 0 ? [{ label: 'Giftmarke −1', icon: <Undo2 size={15} />, onClick: () => b.dispatch({ type: 'adjustCounter', playerId: meId, target: playerId, counter: 'poison', delta: -1 }) }] : []),
      ],
    },
  ]
  if (m.canEditPlayer(playerId)) {
    const act = (id: string) => () => {
      m.runPlayer(id, playerId)
      close()
    }
    groups.push({
      title: playerId === meId ? 'Manuell' : 'Manuell (für die KI)',
      items: [
        { label: 'Karte ziehen', icon: <HandIcon size={15} />, onClick: act('draw'), kbd: formatCombo(map.draw) },
        { label: 'Alles enttappen', icon: <RotateCw size={15} />, onClick: act('untapAll'), kbd: formatCombo(map.untapAll) },
        { label: 'Bibliothek mischen', icon: <Shuffle size={15} />, onClick: act('shuffle') },
        { label: 'Bibliothek ansehen', icon: <Eye size={15} />, onClick: () => { b.setZoneView({ zone: 'library', playerId }); close() } },
        ...(playerId !== meId ? [{ label: 'Hand ansehen', icon: <Eye size={15} />, onClick: () => { b.setZoneView({ zone: 'hand', playerId }); close() } }] : []),
      ],
    })
  }
  const opponentsCommanders = state.players.filter((x) => x.id !== playerId).flatMap((x) => x.commanderIds)
  if (opponentsCommanders.length) {
    groups.push({
      title: 'Commanderschaden',
      items: opponentsCommanders.flatMap((cid) => [
        { label: `${cardName(state, cid)} +1 (${p.commanderDamage[cid] ?? 0})`, icon: <Crown size={15} />, onClick: () => b.dispatch({ type: 'adjustCommanderDamage', playerId: meId, target: playerId, commanderId: cid, delta: 1 }) },
        ...((p.commanderDamage[cid] ?? 0) > 0 ? [{ label: `${cardName(state, cid)} −1`, icon: <Undo2 size={15} />, onClick: () => b.dispatch({ type: 'adjustCommanderDamage', playerId: meId, target: playerId, commanderId: cid, delta: -1 }) }] : []),
      ]),
    })
  }
  return groups
}

function useZoneGroups(zone: ZoneName, playerId: PlayerId, close: () => void): Group[] {
  const b = useBoard()
  const m = useManualActions()
  const items: Item[] = []
  if (zone === 'library' && m.canEditPlayer(playerId)) {
    items.push({ label: 'Karte ziehen', icon: <HandIcon size={15} />, onClick: () => { m.runPlayer('draw', playerId); close() } })
    items.push({ label: 'Mischen', icon: <Shuffle size={15} />, onClick: () => { m.runPlayer('shuffle', playerId); close() } })
    items.push({ label: 'Bibliothek durchsuchen', icon: <Eye size={15} />, onClick: () => { b.setZoneView({ zone, playerId }); close() } })
  } else {
    items.push({ label: 'Ansehen', icon: <Eye size={15} />, onClick: () => { b.setZoneView({ zone, playerId }); close() } })
  }
  return [{ items }]
}

function MenuBody({ groups, header }: { groups: Group[]; header?: ReactNode }) {
  return (
    <div className="space-y-2">
      {header}
      {groups.map((g, gi) => (
        <div key={gi}>
          {g.title && <div className="px-2.5 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted">{g.title}</div>}
          {g.items.map((it, i) =>
            it.href ? (
              <a key={i} href={it.href} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-ink-2 hover:bg-white/8 hover:text-ink">
                {it.icon}
                <span className="flex-1">{it.label}</span>
              </a>
            ) : (
              <button
                key={i}
                onClick={it.onClick}
                className={clsx(
                  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-white/8',
                  it.tone === 'gold' ? 'font-medium text-gold-2' : it.tone === 'danger' ? 'text-[#ff8a87]' : 'text-ink-2 hover:text-ink',
                )}
              >
                {it.icon}
                <span className="flex-1">{it.label}</span>
                {it.hint && <span className="text-xs text-muted">{it.hint}</span>}
                {it.kbd && it.kbd !== '–' && <kbd className="rounded-md bg-white/8 px-1.5 font-sans text-[10px] font-semibold text-muted ring-1 ring-line">{it.kbd}</kbd>}
              </button>
            ),
          )}
        </div>
      ))}
    </div>
  )
}

function CardMenuContent({ cardId, close }: { cardId: CardId; close: () => void }) {
  const b = useBoard()
  const groups = useCardGroups(cardId, close)
  const img = cardImageOf(b.state, cardId, 'small')
  return (
    <MenuBody
      groups={groups}
      header={
        <div className="flex items-center gap-2.5 px-1 pb-1">
          {img && <img src={img} alt="" className="h-14 w-10 rounded-[4px] object-cover ring-1 ring-black/40" />}
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{cardName(b.state, cardId)}</div>
            <div className="truncate text-xs text-muted">{defOf(b.state, cardId)?.typeLine}</div>
          </div>
        </div>
      }
    />
  )
}

function PlayerMenuContent({ playerId, close }: { playerId: PlayerId; close: () => void }) {
  return <MenuBody groups={usePlayerGroups(playerId, close)} />
}
function ZoneMenuContent({ zone, playerId, close }: { zone: ZoneName; playerId: PlayerId; close: () => void }) {
  return <MenuBody groups={useZoneGroups(zone, playerId, close)} />
}

export function BoardMenu() {
  const b = useBoard()
  const m = b.menu
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    if (!m || b.metrics.isMobile) return
    const el = ref.current
    const w = el?.offsetWidth ?? 260
    const h = el?.offsetHeight ?? 300
    setPos({ left: Math.min(m.x, window.innerWidth - w - 8), top: Math.max(8, Math.min(m.y, window.innerHeight - h - 8)) })
  }, [m, b.metrics.isMobile])

  useEffect(() => {
    if (!m || b.metrics.isMobile) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) b.closeMenu()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && b.closeMenu()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [m, b])

  if (!m) return null
  const content = m.cardId ? (
    <CardMenuContent cardId={m.cardId} close={b.closeMenu} />
  ) : m.playerId ? (
    <PlayerMenuContent playerId={m.playerId} close={b.closeMenu} />
  ) : m.zone ? (
    <ZoneMenuContent zone={m.zone.zone} playerId={m.zone.playerId} close={b.closeMenu} />
  ) : null

  if (b.metrics.isMobile) {
    return (
      <Sheet open onClose={b.closeMenu}>
        <div className="pt-3">{content}</div>
      </Sheet>
    )
  }
  return createPortal(
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12 }}
      className="glass fixed z-[95] max-h-[80vh] w-[260px] overflow-y-auto rounded-2xl border border-white/10 p-1.5 shadow-2xl"
      style={{ left: pos?.left ?? m.x, top: pos?.top ?? m.y, visibility: pos ? 'visible' : 'hidden' }}
    >
      {content}
    </motion.div>,
    document.body,
  )
}
