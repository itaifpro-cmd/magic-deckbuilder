/**
 * One deck entry (= one printing) as image with qty badge.
 * Hover (desktop): ‹ › cycle printings in place, set dropdown, −/+.
 * Click: opens the print picker with this variant preselected. Right-click / long-press: card menu.
 */
import { memo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { clsx } from 'clsx'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Images, Minus, Plus } from 'lucide-react'
import { CardImage } from '@/components/cards/CardImage'
import { SetIcon } from '@/components/cards/SetIcon'
import { useDecks, type Board, type DeckCard } from '@/store/decks'
import { usePrintPicker } from './printPickerStore'
import { loadPrints, peekPrints, printYear } from '@/lib/prints'
import { cardImage, type ScryfallCard } from '@/lib/scryfall'
import { useArtCount } from '@/lib/artCounts'
import { useSettings } from '@/store/settings'
import { usePrints, isChosenPrint } from '@/store/prints'
import { useStyledArt } from '@/components/cards/artDisplay'
import { hasImageDrag, imageFromDataTransfer, openCustomArtEditor } from '@/components/customArt/editorStore'

function usable(list: ScryfallCard[], currentId: string) {
  return list.filter((p) => !p.digital || p.id === currentId)
}

export const DeckCardTile = memo(function DeckCardTile({
  card,
  deckId,
  board,
  showName = false,
  warn,
}: {
  card: DeckCard
  deckId: string
  board: Board
  showName?: boolean
  /** highlight (e.g. outside colour identity) */
  warn?: boolean
}) {
  const openPicker = usePrintPicker((s) => s.open)
  const [prints, setPrints] = useState<ScryfallCard[] | undefined>(() => peekPrints({ oracleId: card.oracleId, name: card.name }))
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<DOMRect | null>(null)
  const [dropping, setDropping] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const ensurePrints = async () => {
    if (prints) return prints
    try {
      setBusy(true)
      const p = await loadPrints({ oracleId: card.oracleId, name: card.name })
      setPrints(p)
      return p
    } catch {
      return undefined
    } finally {
      setBusy(false)
    }
  }

  const cycle = async (dir: 1 | -1) => {
    const all = await ensurePrints()
    if (!all) return
    const list = usable(all, card.id)
    if (list.length < 2) return
    const i = list.findIndex((p) => p.id === card.id)
    const next = list[(i + dir + list.length) % list.length]
    useDecks.getState().swapPrint(deckId, card.id, next, board)
  }

  const showArts = useSettings((s) => s.showAltArts)
  // Kartenbilder "Beste Version": only for automatically picked prints – a print the player chose stays
  const source = useDecks((s) => s.decks.find((d) => d.id === deckId)?.source)
  const favPrint = usePrints((s) => s.isFav(card.id))
  const styled = useStyledArt() && !isChosenPrint(card, source, favPrint ? new Set([card.id]) : new Set())
  // basic lands always have dozens of artworks – no hint needed
  const arts = useArtCount(card.oracleId, showArts && !/\bBasic\b/.test(card.typeLine))
  const setQty = (q: number) => useDecks.getState().setQty(deckId, card.id, q, board)
  const seen = !!(card.chosen || card.printSeen)
  const count = prints ? usable(prints, card.id).length : undefined
  const idx = prints ? usable(prints, card.id).findIndex((p) => p.id === card.id) : -1

  return (
    <div
      className={clsx('group/dc relative rounded-[4.75%/3.5%] transition', dropping && 'ring-2 ring-gold ring-offset-2 ring-offset-bg')}
      data-deck-card={`${board}:${card.id}`}
      onPointerEnter={() => void ensurePrints()}
      // drop a picture on a card → own artwork for this entry
      onDragOver={(e) => {
        if (!hasImageDrag(e.dataTransfer)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        const file = imageFromDataTransfer(e.dataTransfer)
        setDropping(false)
        if (!file) return
        e.preventDefault()
        openCustomArtEditor({ cardId: card.id, name: card.name, file, deck: { deckId, board, printId: card.id } })
      }}
    >
      <CardImage
        favArt={styled}
        card={{ name: card.name, image: card.image, backImage: card.backImage, id: card.id, typeLine: card.typeLine, custom: card.custom, oracleId: card.oracleId }}
        onClick={() => openPicker({ deckId, board, name: card.name, printId: card.id })}
        showName={showName}
        menu={{ deck: { deckId, board, printId: card.id }, card: { name: card.name, id: card.id, image: card.image, deckCard: card, typeLine: card.typeLine } }}
        badge={
          card.qty > 1 ? (
            <span className="grid h-7 min-w-7 place-items-center rounded-full bg-black/80 px-2 text-sm font-bold text-gold-2 ring-1 ring-gold/50 backdrop-blur">{card.qty}</span>
          ) : undefined
        }
        overlay={
          <>
            {warn && <span className="pointer-events-none absolute inset-0 rounded-[4.75%/3.5%] ring-2 ring-inset ring-danger/70" />}
            {showArts && arts !== undefined && arts > 1 && (
              <span
                className={clsx(
                  'pointer-events-none absolute flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold shadow ring-1 backdrop-blur transition [@media(pointer:fine)]:group-hover/dc:opacity-0',
                  seen ? 'bg-success/90 text-white ring-white/30' : 'bg-black/80 text-white ring-white/20',
                  card.backImage ? 'bottom-[calc(8%+4px)] right-[calc(6%+2.25rem)]' : 'bottom-[7%] right-1.5',
                )}
                title={seen ? `${arts} Artworks – Version schon ${card.chosen ? 'gewählt' : 'angeschaut'}` : `${arts} verschiedene Artworks – klicken zum Wählen`}
              >
                {seen ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <Images size={12} aria-hidden="true" className="text-gold-2" />}
                {arts}
                <span className="sr-only">{seen ? ' Artworks, Version schon angeschaut' : ' verschiedene Artworks verfügbar'}</span>
              </span>
            )}
            {/* quick print switch (desktop hover) */}
            <div
              className="@container absolute inset-x-1.5 bottom-1.5 hidden items-center gap-0.5 rounded-full bg-black/75 p-0.5 opacity-0 shadow-lg ring-1 ring-white/10 backdrop-blur transition group-hover/dc:opacity-100 [@media(pointer:fine)]:flex"
              onClick={(e) => e.stopPropagation()}
            >
              <button aria-label="Vorherige Version" onClick={() => void cycle(-1)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white">
                <ChevronLeft size={16} />
              </button>
              <button
                ref={btnRef}
                onClick={async () => {
                  await ensurePrints()
                  setMenu(btnRef.current?.getBoundingClientRect() ?? null)
                  useDecks.getState().markPrintSeen(deckId, [card.name])
                }}
                className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1 py-1 text-[11px] font-semibold text-white/90 hover:bg-white/15"
                title="Version wählen"
              >
                <SetIcon code={card.set} rarity={card.rarity} size={12} />
                <span className="shrink-0">{card.set.toUpperCase()}</span>
                {count !== undefined && <span className="hidden shrink-0 text-white/50 @[136px]:inline">{idx + 1}/{count}</span>}
                {busy ? <span className="h-3 w-3 animate-spin rounded-full border border-white/70 border-r-transparent" /> : <ChevronDown size={12} className="hidden shrink-0 text-white/60 @[170px]:block" />}
              </button>
              <button aria-label="Nächste Version" onClick={() => void cycle(1)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/15 hover:text-white">
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="absolute left-1.5 top-1.5 hidden flex-col gap-1 opacity-0 transition group-hover/dc:opacity-100 [@media(pointer:fine)]:flex" onClick={(e) => e.stopPropagation()}>
              <button aria-label="Eins mehr" onClick={() => setQty(card.qty + 1)} className="grid h-7 w-7 place-items-center rounded-full bg-black/75 text-white ring-1 ring-white/15 hover:bg-black/90">
                <Plus size={14} />
              </button>
              <button aria-label="Eins weniger" onClick={() => setQty(card.qty - 1)} className="grid h-7 w-7 place-items-center rounded-full bg-black/75 text-white ring-1 ring-white/15 hover:bg-black/90">
                <Minus size={14} />
              </button>
            </div>
          </>
        }
      />
      {menu && prints && (
        <PrintDropdown
          anchor={menu}
          prints={usable(prints, card.id)}
          currentId={card.id}
          onClose={() => setMenu(null)}
          onPick={(p) => {
            setMenu(null)
            useDecks.getState().swapPrint(deckId, card.id, p, board)
          }}
        />
      )}
    </div>
  )
})

/** Compact print list (set icon, code, number, year) anchored to a button. */
export function PrintDropdown({
  anchor,
  prints,
  currentId,
  onPick,
  onClose,
}: {
  anchor: DOMRect
  prints: ScryfallCard[]
  currentId: string
  onPick: (p: ScryfallCard) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<ScryfallCard | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // only when it opens – later re-renders must not scroll the list (or the page)
  useEffect(() => {
    ref.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'center' })
  }, [])
  const W = 300
  const H = Math.min(360, prints.length * 44 + 8)
  const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - W / 2, window.innerWidth - W - 8))
  const below = anchor.bottom + H + 8 < window.innerHeight
  const top = below ? anchor.bottom + 6 : Math.max(8, anchor.top - H - 6)
  return createPortal(
    <div className="fixed inset-0 z-[88]" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose() }}>
      <div
        ref={ref}
        onClick={(e) => e.stopPropagation()}
        className="glass absolute overflow-y-auto rounded-xl border border-white/10 p-1 shadow-2xl"
        style={{ left, top, width: W, maxHeight: H }}
      >
        {prints.map((p) => (
          <button
            key={p.id}
            data-current={p.id === currentId}
            onMouseEnter={() => setHover(p)}
            onClick={() => onPick(p)}
            className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/8', p.id === currentId && 'bg-gold/10 text-gold-2')}
          >
            <SetIcon code={p.set} rarity={p.rarity} size={16} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.set_name}</span>
              <span className="text-muted">
                {p.set.toUpperCase()} #{p.collector_number} · {printYear(p)}
              </span>
            </span>
          </button>
        ))}
      </div>
      {hover && (
        <img
          src={cardImage(hover, 'normal')}
          alt=""
          className="card-frame pointer-events-none absolute hidden w-[220px] rounded-[4.75%/3.5%] shadow-2xl ring-1 ring-white/10 [@media(pointer:fine)]:block"
          style={{ left: left + W + 10 + 220 > window.innerWidth ? left - 230 : left + W + 10, top: Math.max(8, Math.min(top, window.innerHeight - 320)) }}
        />
      )}
    </div>,
    document.body,
  )
}
