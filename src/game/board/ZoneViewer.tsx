/**
 * Browse a zone (graveyard, exile, own library) as card images. Each card opens the card menu.
 */
import { useMemo, useState } from 'react'
import type { CardId } from '@/engine/types'
import { Sheet } from '@/components/ui/Sheet'
import { SearchInput } from '@/components/ui/controls'
import { cardName, defOf } from '../engineSafe'
import { useBoard } from './context'
import { GameCard } from './GameCard'
import { zoneLabel } from './Piles'

export function ZoneViewer() {
  const b = useBoard()
  const zv = b.zoneView
  const [q, setQ] = useState('')
  const player = zv ? b.state.players.find((p) => p.id === zv.playerId) : undefined
  const ids: CardId[] = useMemo(() => {
    if (!zv || !player) return []
    const list = zv.zone === 'battlefield' ? b.state.battlefield.filter((id) => b.state.cards[id].controller === player.id) : (player[zv.zone as 'graveyard'] as CardId[]) ?? []
    const ordered = zv.zone === 'library' ? [...list].reverse() : [...list].reverse()
    if (!q.trim()) return ordered
    const s = q.toLowerCase()
    return ordered.filter((id) => cardName(b.state, id).toLowerCase().includes(s) || defOf(b.state, id)?.typeLine.toLowerCase().includes(s))
  }, [zv, player, b.state, q])

  if (!zv || !player) return null
  const isLib = zv.zone === 'library'
  return (
    <Sheet
      open
      wide
      onClose={() => {
        b.setZoneView(null)
        setQ('')
      }}
      title={`${zoneLabel(zv.zone)} · ${player.isHuman ? 'Du' : player.name} (${(player[zv.zone as 'graveyard'] as CardId[])?.length ?? 0})`}
    >
      {isLib && <p className="mb-2 text-xs text-muted">Oberste Karte zuerst. Tippe eine Karte an, um sie zu bewegen – danach am besten mischen.</p>}
      {(ids.length > 8 || isLib) && <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Karte suchen…" wrapperClassName="mb-3" />}
      {ids.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted">Keine Karten.</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2.5 pb-2 md:grid-cols-[repeat(auto-fill,minmax(120px,1fr))]">
          {ids.map((id) => (
            <button
              key={id}
              className="text-left"
              onClick={(e) => {
                if (b.legalTargetIds.has(`card:${id}`)) b.chooseTarget({ kind: 'card', id })
                else b.openMenu({ cardId: id, x: e.clientX, y: e.clientY })
              }}
            >
              <GameCard id={id} size="viewer" layout={false} draggable={false} interactive={false} />
              <div className="mt-1 truncate text-[11px] text-ink-2">{cardName(b.state, id)}</div>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  )
}
