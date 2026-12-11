/**
 * Deck tile for /decks (cover art, commander card, colours, count, price, warnings, quick actions).
 */
import { DeckCardImg } from '@/components/deck/DeckCardImg'
import { memo, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { createPortal } from 'react-dom'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { AlertTriangle, Copy, Gauge, MoreHorizontal, Pencil, Play, Printer, Star, Swords, Trash2 } from 'lucide-react'
import { ColorBar, ColorPips } from '@/components/cards/ColorPips'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { deckColorIdentity, deckCount, deckPrice, useDecks, type Deck } from '@/store/decks'
import { useSettings } from '@/store/settings'
import { deckWarnings } from './validation'
import { BracketBadge, BracketSheet } from './BracketPanel'
import { useDeckBracket } from '@/lib/bracket'
import { formatMoney } from '@/pages/decks/DeckEditor'

function timeAgo(ts: number) {
  const s = (Date.now() - ts) / 1000
  if (s < 60) return 'gerade eben'
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`
  const d = Math.floor(s / 86400)
  return d === 1 ? 'gestern' : d < 30 ? `vor ${d} Tagen` : new Date(ts).toLocaleDateString('de-DE')
}

export const DeckTile = memo(function DeckTile({ deck, index = 0 }: { deck: Deck; index?: number }) {
  const navigate = useNavigate()
  const currency = useSettings((s) => s.currency)
  const { updateDeck, duplicateDeck, deleteDeck, restoreDeck } = useDecks.getState()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [bracketOpen, setBracketOpen] = useState(false)
  // tiles only use combo data that is already cached (the editor loads it)
  const bracket = useDeckBracket(deck, { loadCombos: false })
  const count = deckCount(deck)
  const ci = deckColorIdentity(deck)
  const warnings = deckWarnings(deck).filter((w) => w.level !== 'info')
  const cmd = deck.commanders[0]
  const cover = deck.coverArt ?? cmd?.art

  const remove = async () => {
    if (!(await confirmDialog({ title: `„${deck.name}“ löschen?`, text: `Das Deck mit ${count} Karten wird gelöscht. Direkt danach kannst du es noch über „Rückgängig“ zurückholen.`, image: cover }))) return
    const snapshot = structuredClone(deck)
    deleteDeck(deck.id)
    toast.info(`„${deck.name}“ gelöscht`, { label: 'Rückgängig', onClick: () => restoreDeck(snapshot) })
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, delay: Math.min(index, 12) * 0.025 }}
      className="group relative"
    >
      <Link
        to={`/decks/${deck.id}`}
        className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-surface-2 ring-1 ring-line transition duration-200 hover:-translate-y-0.5 hover:ring-gold/40 hover:shadow-[0_16px_40px_-18px_rgba(0,0,0,.9)]"
      >
        {cover ? (
          <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]" loading="lazy" />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgb(var(--acc-rgb)/.18),transparent_60%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/5" />
        {cmd?.image && (
          <DeckCardImg
            card={cmd}
            alt={cmd.name}
            className="card-frame absolute -bottom-6 right-3 w-[30%] rotate-[4deg] rounded-[4.75%/3.5%] shadow-xl transition duration-300 group-hover:-translate-y-2 group-hover:rotate-[2deg]"
            loading="lazy"
          />
        )}
        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          {ci.length ? <ColorPips colors={ci} size={16} /> : null}
          {deck.commanders.length > 0 && <BracketBadge state={bracket} />}
          {warnings.length > 0 && (
            <span className="flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[11px] text-gold-2 backdrop-blur" title={warnings.map((w) => w.title).join('\n')}>
              <AlertTriangle size={11} /> {warnings.length}
            </span>
          )}
        </div>
        <div className="absolute inset-x-0 bottom-0 p-3 pr-[36%]">
          <div className="truncate text-[15px] font-semibold leading-tight text-white drop-shadow">{deck.name}</div>
          <div className="mt-0.5 truncate text-xs text-white/70">{deck.commanders.map((c) => c.name.split(',')[0]).join(' & ') || 'Kein Commander'}</div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className={clsx('rounded-full px-1.5 py-0.5 tabular-nums backdrop-blur', count === 100 ? 'bg-success/20 text-success' : 'bg-black/50 text-white/85')}>{count}/100</span>
            {deckPrice(deck, currency) > 0 && <span className="rounded-full bg-black/50 px-1.5 py-0.5 tabular-nums text-white/85 backdrop-blur">{formatMoney(deckPrice(deck, currency), currency)}</span>}
            {deck.tags.slice(0, 2).map((t) => (
              <span key={t} className="rounded-full bg-white/10 px-1.5 py-0.5 text-white/80 backdrop-blur">
                {t}
              </span>
            ))}
          </div>
        </div>
        <ColorBar colors={ci} className="absolute inset-x-0 bottom-0 h-[3px]" />
      </Link>

      <div className="absolute right-2 top-2 flex gap-1">
        <button
          type="button"
          onClick={() => updateDeck(deck.id, { favorite: !deck.favorite })}
          className={clsx('grid h-8 w-8 place-items-center rounded-full bg-black/55 backdrop-blur transition', deck.favorite ? 'text-gold' : 'text-white/70 opacity-0 hover:text-white group-hover:opacity-100 max-md:opacity-100')}
          aria-label={deck.favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
        >
          <Star size={15} fill={deck.favorite ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.right, y: r.bottom + 4 })
          }}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white/80 backdrop-blur hover:text-white"
          aria-label="Deck-Aktionen"
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
      <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-muted">
        <span>{timeAgo(deck.updatedAt)}</span>
        <span className="flex gap-2 opacity-0 transition group-hover:opacity-100 max-md:opacity-100">
          <Link to={`/play?deck=${deck.id}`} className="flex items-center gap-1 hover:text-ink">
            <Swords size={12} /> Spielen
          </Link>
          <Link to={`/decks/${deck.id}/print`} className="flex items-center gap-1 hover:text-ink">
            <Printer size={12} /> Drucken
          </Link>
        </span>
      </div>

      <BracketSheet deck={deck} state={bracket} open={bracketOpen} onClose={() => setBracketOpen(false)} />
      {menu && (
        <TileMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { icon: <Pencil size={15} />, label: 'Bearbeiten', onClick: () => navigate(`/decks/${deck.id}`) },
            { icon: <Play size={15} />, label: 'Testspiel', onClick: () => navigate(`/play?deck=${deck.id}`) },
            { icon: <Printer size={15} />, label: 'Druckdatei erstellen', onClick: () => navigate(`/decks/${deck.id}/print`) },
            { icon: <Gauge size={15} />, label: 'Bracket festlegen …', onClick: () => setBracketOpen(true) },
            {
              icon: <Copy size={15} />,
              label: 'Duplizieren',
              onClick: () => {
                duplicateDeck(deck.id)
                toast.success('Kopie erstellt')
              },
            },
            { icon: <Trash2 size={15} />, label: 'Löschen', danger: true, onClick: remove },
          ]}
        />
      )}
    </motion.div>
  )
})

function TileMenu({ x, y, items, onClose }: { x: number; y: number; onClose: () => void; items: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    window.addEventListener('scroll', onClose, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
      window.removeEventListener('scroll', onClose)
    }
  }, [onClose])
  const left = Math.max(8, Math.min(x - 200, window.innerWidth - 208))
  const top = Math.min(y, window.innerHeight - items.length * 40 - 16)
  return createPortal(
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.12 }}
      style={{ left, top }}
      className="fixed z-[80] w-[200px] overflow-hidden rounded-xl bg-surface-2/95 p-1 shadow-2xl ring-1 ring-line-strong backdrop-blur-xl"
      role="menu"
    >
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            it.onClick()
          }}
          className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-white/8', it.danger ? 'text-[#ff8a87]' : 'text-ink')}
        >
          <span className="text-muted">{it.icon}</span>
          {it.label}
        </button>
      ))}
    </motion.div>,
    document.body,
  )
}
