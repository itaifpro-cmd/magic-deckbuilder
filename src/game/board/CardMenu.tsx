/**
 * In-game context menu for cards, players and zones (right-click / long-press / "⋯").
 * Popover on desktop, bottom sheet on phones.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import {
  ArrowDownToLine, ArrowUpToLine, Ban, Copy, ExternalLink, Eye, Hand as HandIcon, Heart, Minus, Plus, RefreshCw, RotateCw, Shuffle, Skull,
  Sparkles, StickyNote, Swords, Crown, Layers, Droplet, Undo2,
} from 'lucide-react'
import type { CardId, GameAction, PlayerId, ZoneName } from '@/engine/types'
import { Sheet } from '@/components/ui/Sheet'
import { cardLinks } from '@/lib/links'
import { cardImageOf, cardName, defOf, imagesOf, viewOf } from '../engineSafe'
import { useBoard } from './context'

interface Item {
  label: string
  icon?: ReactNode
  onClick?: () => void
  href?: string
  tone?: 'gold' | 'danger'
  hint?: string
}
interface Group {
  title?: string
  items: Item[]
}

function useCardGroups(cardId: CardId, close: () => void): Group[] {
  const b = useBoard()
  const { state, meId } = b
  const card = state.cards[cardId]
  const def = defOf(state, cardId)
  const view = card?.zone === 'battlefield' ? viewOf(state, cardId) : null
  return useMemo(() => {
    if (!card || !def) return []
    const groups: Group[] = []
    const mine = card.owner === meId || card.controller === meId
    const act = (a: GameAction) => () => {
      b.dispatch(a)
      close()
    }
    const opts = b.playable[cardId] ?? []
    if (opts.length) {
      groups.push({
        title: 'Spielen',
        items: opts.map((o) => ({
          label: o.label,
          hint: o.cost,
          icon: o.kind === 'mana' ? <Droplet size={15} /> : o.kind === 'activate' ? <Sparkles size={15} /> : <Sparkles size={15} />,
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
    if (mine) {
      const move = (to: ZoneName, position?: 'top' | 'bottom') => act({ type: 'moveCard', playerId: meId, cardId, to, position })
      const items: Item[] = []
      if (card.zone === 'battlefield') {
        items.push({ label: card.tapped ? 'Enttappen' : 'Tappen', icon: <RotateCw size={15} />, onClick: act({ type: 'setTapped', playerId: meId, cardId, tapped: !card.tapped }) })
        if (view?.isCreature) {
          items.push({ label: '+1/+1-Marke', icon: <Plus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: '+1/+1', delta: 1 }) })
          if ((card.counters['+1/+1'] ?? 0) > 0) items.push({ label: '+1/+1-Marke entfernen', icon: <Minus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: '+1/+1', delta: -1 }) })
        }
        if (view?.isPlaneswalker) {
          items.push({ label: 'Loyalität +1', icon: <Plus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: 'loyalty', delta: 1 }) })
          items.push({ label: 'Loyalität −1', icon: <Minus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: 'loyalty', delta: -1 }) })
        }
        for (const k of Object.keys(card.counters).filter((k) => !['+1/+1', 'loyalty'].includes(k) && card.counters[k])) {
          items.push({ label: `${k}-Marke +1`, icon: <Plus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: k, delta: 1 }) })
          items.push({ label: `${k}-Marke −1`, icon: <Minus size={15} />, onClick: act({ type: 'adjustCounter', playerId: meId, cardId, counter: k, delta: -1 }) })
        }
        items.push({
          label: 'Token-Kopie erstellen',
          icon: <Copy size={15} />,
          onClick: act({
            type: 'createToken',
            playerId: meId,
            name: def.name,
            power: def.power != null ? parseInt(def.power) || 0 : undefined,
            toughness: def.toughness != null ? parseInt(def.toughness) || 0 : undefined,
            types: def.typeLine,
            colors: def.colors,
            keywords: def.keywords,
            image: imagesOf(b.state, cardId).front ?? def.image,
          }),
        })
      }
      if (def.back) items.push({ label: 'Transformieren', icon: <RefreshCw size={15} />, onClick: act({ type: 'transform', playerId: meId, cardId }) })
      items.push({
        label: card.note ? 'Notiz ändern' : 'Notiz',
        icon: <StickyNote size={15} />,
        onClick: () => {
          close()
          const note = window.prompt('Notiz für diese Karte', card.note ?? '')
          if (note != null) b.dispatch({ type: 'setNote', playerId: meId, cardId, note })
        },
      })
      if (items.length) groups.push({ title: 'Aktionen', items })
      const moves: Item[] = []
      if (card.zone !== 'battlefield') moves.push({ label: 'Aufs Schlachtfeld (ohne Kosten)', icon: <Layers size={15} />, onClick: move('battlefield') })
      if (card.zone !== 'hand') moves.push({ label: 'Auf die Hand', icon: <HandIcon size={15} />, onClick: move('hand') })
      if (card.zone !== 'graveyard') moves.push({ label: card.zone === 'hand' ? 'Abwerfen' : 'Auf den Friedhof', icon: <Skull size={15} />, onClick: move('graveyard') })
      if (card.zone !== 'exile') moves.push({ label: 'Ins Exil', icon: <Ban size={15} />, onClick: move('exile') })
      moves.push({ label: 'Oben auf die Bibliothek', icon: <ArrowUpToLine size={15} />, onClick: move('library', 'top') })
      moves.push({ label: 'Unter die Bibliothek', icon: <ArrowDownToLine size={15} />, onClick: move('library', 'bottom') })
      if (card.isCommander && card.zone !== 'command') moves.push({ label: 'In die Kommandozone', icon: <Crown size={15} />, onClick: move('command') })
      groups.push({ title: 'Verschieben', items: moves })
    }
    groups.push({
      title: 'Quellen',
      items: cardLinks({ name: def.name }, { commander: !!card.isCommander })
        .filter((l) => l.id === 'scryfall' || l.id === 'edhrec')
        .map((l) => ({ label: `Auf ${l.label} öffnen`, icon: <ExternalLink size={15} />, href: l.url })),
    })
    return groups
  }, [card, def, view, b, cardId, meId, close])
}

function usePlayerGroups(playerId: PlayerId, close: () => void): Group[] {
  const b = useBoard()
  const { state, meId } = b
  const p = state.players.find((x) => x.id === playerId)
  if (!p) return []
  const life = (delta: number) => () => b.dispatch({ type: 'adjustLife', playerId: meId, target: playerId, delta })
  const groups: Group[] = [
    {
      title: `${p.name} – Leben ${p.life}`,
      items: [
        { label: '+1 Leben', icon: <Heart size={15} />, onClick: life(1) },
        { label: '−1 Leben', icon: <Minus size={15} />, onClick: life(-1) },
        { label: '+5 Leben', icon: <Heart size={15} />, onClick: life(5) },
        { label: '−5 Leben', icon: <Minus size={15} />, onClick: life(-5) },
        { label: 'Giftmarke +1', icon: <Droplet size={15} />, onClick: () => b.dispatch({ type: 'adjustCounter', playerId: meId, target: playerId, counter: 'poison', delta: 1 }) },
      ],
    },
  ]
  const cmdDmg = Object.entries(p.commanderDamage).filter(([, v]) => v > 0)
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
  void cmdDmg
  void close
  return groups
}

function useZoneGroups(zone: ZoneName, playerId: PlayerId, close: () => void): Group[] {
  const b = useBoard()
  const mine = playerId === b.meId
  const items: Item[] = []
  if (zone === 'library' && mine) {
    items.push({ label: 'Karte ziehen', icon: <HandIcon size={15} />, onClick: () => { b.dispatch({ type: 'draw', playerId: b.meId, count: 1 }); close() } })
    items.push({ label: 'Mischen', icon: <Shuffle size={15} />, onClick: () => { b.dispatch({ type: 'shuffle', playerId: b.meId }); close() } })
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
