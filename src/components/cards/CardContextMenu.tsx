/**
 * Shared card context menu – right-click (desktop) / long-press (touch) on any card image.
 *
 *   <CardImage card={…} menu={{ deck: { deckId, board, printId } }} />   // richer context
 *   const menuProps = useCardMenu({ card: { name, id, image } })           // custom elements
 *   <div {...menuProps}>…</div>
 *
 * Mounted once via <CardMenuProvider> (inside the router).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ChevronLeft, ChevronRight, Crown, ExternalLink, FileText, ImageOff, Images, Palette, Plus, Star, ZoomIn } from 'lucide-react'
import { openCustomArtEditor } from '@/components/customArt/editorStore'
import { useUi } from '@/store/ui'
import { useDecks, type Board, type DeckCard } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { cardLinks } from '@/lib/links'
import { getCardById, getCardByName, type ScryfallCard } from '@/lib/scryfall'
import { usePrintPicker } from '@/components/deck/printPickerStore'
import { toast } from '@/components/ui/toast'
import { useCardPreview } from './CardPreview'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

export interface MenuCard {
  name: string
  /** Scryfall print id */
  id?: string
  image?: string
  backImage?: string
  typeLine?: string
  /** full data if available (saves a request) */
  card?: ScryfallCard
  deckCard?: DeckCard
}

export interface MenuItem {
  id: string
  label: string
  icon?: ReactNode
  onSelect: () => void
  danger?: boolean
}

export interface CardMenuSpec {
  card: MenuCard
  /** when the card is an entry of a deck → "Versionen wählen" */
  deck?: { deckId: string; board: Board; printId: string }
  /** extra actions shown first */
  items?: MenuItem[]
}

interface Ctx {
  openMenu: (spec: CardMenuSpec, x: number, y: number, touch: boolean) => void
}
const MenuCtx = createContext<Ctx | null>(null)

export function useCardMenuCtx() {
  return useContext(MenuCtx)
}

async function resolveCard(c: MenuCard): Promise<ScryfallCard | DeckCard> {
  if (c.card) return c.card
  if (c.deckCard) return c.deckCard
  return c.id ? getCardById(c.id) : getCardByName(c.name)
}

export function CardMenuProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ spec: CardMenuSpec; x: number; y: number; touch: boolean } | null>(null)
  const [panel, setPanel] = useState<'main' | 'decks' | 'links'>('main')
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const navigate = useNavigate()
  const openCard = useUi((s) => s.openCard)
  const decks = useDecks((s) => s.decks)
  const favIds = usePrints((s) => s.favs)
  const preview = useCardPreview()
  const openPicker = usePrintPicker((s) => s.open)

  const openedAt = useRef(0)
  const ctx = useMemo<Ctx>(() => ({ openMenu: (spec, x, y, touch) => { openedAt.current = performance.now(); setPanel('main'); setState({ spec, x, y, touch }) } }), [])
  const close = useCallback(() => setState(null), [])
  /** Backdrop close – ignores the finger lift / native contextmenu that follow a long-press right after opening. */
  const closeFromBackdrop = useCallback(() => {
    if (performance.now() - openedAt.current < 700) return
    setState(null)
  }, [])

  useEffect(() => {
    if (!state) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const openedAt = performance.now()
    // close on page scroll – but not for scrolls inside the menu or the tail of a smooth scroll
    const onScroll = (e: Event) => {
      if (state.touch || performance.now() - openedAt < 350) return
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [state, close])

  // keep the desktop menu inside the viewport
  useEffect(() => {
    if (!state || state.touch) return
    const el = ref.current
    const w = el?.offsetWidth ?? 260
    const h = el?.offsetHeight ?? 320
    setPos({ left: Math.min(state.x, window.innerWidth - w - 8), top: Math.min(state.y, window.innerHeight - h - 8) })
  }, [state, panel])

  const spec = state?.spec
  const card = spec?.card
  const printId = card?.id ?? card?.card?.id ?? card?.deckCard?.id
  const isFav = !!printId && Object.values(favIds).some((l) => l.some((f) => f.id === printId))
  const canCommand = !!card && (!card.typeLine || /Legendary/i.test(card.typeLine) || /can be your commander/i.test(card.card?.oracle_text ?? ''))

  const run = (fn: () => void | Promise<void>) => () => {
    close()
    void fn()
  }

  const items: MenuItem[] = !spec || !card
    ? []
    : [
        ...(spec.items ?? []),
        ...(spec.deck
          ? [{ id: 'prints', label: 'Versionen wählen', icon: <Images size={16} />, onSelect: run(() => openPicker({ deckId: spec.deck!.deckId, board: spec.deck!.board, name: card.name, printId: spec.deck!.printId })) }]
          : [{ id: 'prints', label: 'Alle Versionen ansehen', icon: <Images size={16} />, onSelect: run(() => openPicker({ deckId: '', board: 'main', name: card.name, printId: card.id, browse: true, oracleId: card.card?.oracle_id ?? card.deckCard?.oracleId })) }]),
        ...(card.deckCard?.custom && spec.deck
          ? [
              { id: 'art-edit', label: 'Eigenes Artwork bearbeiten', icon: <Palette size={16} />, onSelect: run(() => openCustomArtEditor({ artId: card.deckCard!.custom, deck: spec.deck })) },
              { id: 'art-off', label: 'Offizielles Bild verwenden', icon: <ImageOff size={16} />, onSelect: run(() => useDecks.getState().setCustomArt(spec.deck!.deckId, spec.deck!.board, spec.deck!.printId, undefined)) },
            ]
          : [
              {
                id: 'art-new',
                label: 'Eigenes Artwork erstellen',
                icon: <Palette size={16} />,
                onSelect: run(() => openCustomArtEditor({ card: card.card, cardId: printId, name: card.name, deck: spec.deck })),
              },
            ]),
        { id: 'zoom', label: 'Vergrößern', icon: <ZoomIn size={16} />, onSelect: run(() => preview.open({ name: card.name, image: card.image ?? card.deckCard?.image, backImage: card.backImage ?? card.deckCard?.backImage })) },
        { id: 'page', label: 'Kartenseite', icon: <FileText size={16} />, onSelect: run(() => openCard(card.card ?? { name: card.name, id: card.id })) },
        ...(canCommand
          ? [{ id: 'commander', label: 'Decks mit dieser Karte als Commander', icon: <Crown size={16} />, onSelect: run(() => navigate(`/discover?commander=${encodeURIComponent(card.name)}`)) }]
          : []),
        { id: 'add', label: 'Zu Deck hinzufügen', icon: <Plus size={16} />, onSelect: () => setPanel('decks') },
        ...(printId
          ? [
              {
                id: 'fav',
                label: isFav ? 'Favoriten-Version entfernen' : 'Version als Favorit',
                icon: <Star size={16} className={isFav ? 'fill-gold text-gold' : ''} />,
                onSelect: run(async () => {
                  if (!requireAccount(NEEDS_ACCOUNT.prints)) return
                  try {
                    const c = await resolveCard(card)
                    const added = usePrints.getState().toggle(c)
                    toast.success(added ? `Favorit: ${card.name} (${(c as ScryfallCard).set?.toUpperCase?.() ?? ''})` : 'Favorit entfernt')
                  } catch {
                    toast.error('Karte konnte nicht geladen werden')
                  }
                }),
              },
            ]
          : []),
        { id: 'links', label: 'Auf anderen Seiten', icon: <ExternalLink size={16} />, onSelect: () => setPanel('links') },
      ]

  const addTo = (deckId: string) =>
    run(async () => {
      try {
        const c = await resolveCard(card!)
        const deck = useDecks.getState().decks.find((d) => d.id === deckId)
        useDecks.getState().addCard(deckId, c, { qty: 1, explicitPrint: !!card!.id })
        toast.success(`${card!.name} → „${deck?.name}“`, { label: 'Öffnen', onClick: () => navigate(`/decks/${deckId}`) })
      } catch {
        toast.error('Karte konnte nicht geladen werden')
      }
    })

  const body = state && card && (
    <>
      <div className="flex items-center gap-3 border-b border-line px-3 py-2.5">
        {panel !== 'main' ? (
          <button onClick={() => setPanel('main')} className="grid h-8 w-8 place-items-center rounded-lg text-ink-2 hover:bg-white/8" aria-label="Zurück">
            <ChevronLeft size={18} />
          </button>
        ) : (
          (card.image ?? card.deckCard?.image) && <img src={card.image ?? card.deckCard?.image} alt="" className="card-frame w-8 rounded-[4.75%/3.5%]" />
        )}
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{panel === 'decks' ? 'Zu Deck hinzufügen' : panel === 'links' ? 'Auf anderen Seiten' : card.name}</div>
          {panel === 'main' && card.deckCard?.setName && <div className="truncate text-[11px] text-muted">{card.deckCard.setName}</div>}
        </div>
      </div>
      <div className="max-h-[min(420px,60dvh)] overflow-y-auto p-1.5">
        {panel === 'main' &&
          items.map((it) => (
            <button key={it.id} onClick={it.onSelect} className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition hover:bg-white/8', it.danger && 'text-[#ff8a87]')}>
              <span className="text-ink-2">{it.icon}</span>
              <span className="flex-1">{it.label}</span>
              {(it.id === 'add' || it.id === 'links') && <ChevronRight size={15} className="text-muted" />}
            </button>
          ))}
        {panel === 'decks' &&
          (decks.length === 0 ? (
            <div className="p-3 text-sm text-muted">Noch keine Decks vorhanden.</div>
          ) : (
            decks.map((d) => (
              <button key={d.id} onClick={addTo(d.id)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-white/8">
                {d.coverArt ? <img src={d.coverArt} alt="" className="h-8 w-11 rounded-md object-cover" /> : <span className="h-8 w-11 rounded-md bg-surface-3" />}
                <span className="min-w-0 flex-1 truncate text-sm">{d.name}</span>
              </button>
            ))
          ))}
        {panel === 'links' &&
          cardLinks(card.card ?? { name: card.name }).map((l) => (
            <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" onClick={close} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-white/8">
              <ExternalLink size={14} className="text-muted" />
              <span className="flex-1">{l.label}</span>
              {l.hint && <span className="hidden text-[11px] text-muted sm:inline">{l.hint}</span>}
            </a>
          ))}
      </div>
    </>
  )

  return (
    <MenuCtx.Provider value={ctx}>
      {children}
      {createPortal(
        <AnimatePresence>
          {state && (
            <div className="fixed inset-0 z-[110]" onContextMenu={(e) => { e.preventDefault(); if (!state.touch) closeFromBackdrop() }}>
              <motion.div className={clsx('absolute inset-0', state.touch && 'bg-black/50')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeFromBackdrop} />
              {state.touch ? (
                <motion.div
                  role="menu"
                  className="glass safe-bottom absolute inset-x-0 bottom-0 rounded-t-3xl border-t border-white/10 shadow-2xl"
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 30, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                >
                  <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-white/15" />
                  {body}
                </motion.div>
              ) : (
                <motion.div
                  ref={ref}
                  role="menu"
                  className="glass absolute w-[280px] overflow-hidden rounded-xl border border-white/10 shadow-2xl"
                  style={{ left: pos.left || state.x, top: pos.top || state.y }}
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.1 }}
                >
                  {body}
                </motion.div>
              )}
            </div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </MenuCtx.Provider>
  )
}

/** Handlers for right-click / long-press that open the card menu (without hover zoom). */
export function useCardMenu(spec: CardMenuSpec | null | undefined) {
  const ctx = useCardMenuCtx()
  const lp = useRef<{ t: number; x: number; y: number } | null>(null)
  const fired = useRef(false)
  return useMemo(() => {
    if (!spec || !ctx) return {}
    const clear = () => {
      if (lp.current) window.clearTimeout(lp.current.t)
      lp.current = null
    }
    return {
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault()
        if (!fired.current) ctx.openMenu(spec, e.clientX, e.clientY, (e.nativeEvent as PointerEvent).pointerType === 'touch')
      },
      onPointerDown: (e: React.PointerEvent) => {
        fired.current = false
        if (e.pointerType === 'mouse') return
        clear()
        const x = e.clientX
        const y = e.clientY
        lp.current = { t: window.setTimeout(() => { fired.current = true; navigator.vibrate?.(10); ctx.openMenu(spec, x, y, true) }, 450), x, y }
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (lp.current && Math.hypot(e.clientX - lp.current.x, e.clientY - lp.current.y) > 8) clear()
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onClickCapture: (e: React.MouseEvent) => {
        if (fired.current) {
          e.preventDefault()
          e.stopPropagation()
          fired.current = false
        }
      },
    }
  }, [spec, ctx])
}
