/** Global search palette (Ctrl+K): cards with images, quick commands, recent cards. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import {
  Palette,
  Heart,
  Ban,
  Compass,
  Crown,
  Download,
  HardDrive,
  KeyRound,
  Layers,
  Library,
  Newspaper,
  Plus,
  Search,
  Settings,
  Swords,
  Trophy,
  Upload,
  Wand2,
  type LucideIcon,
  Zap,
} from 'lucide-react'
import { useUi } from '@/store/ui'
import { useFavorites } from '@/store/favorites'
import { useDecks } from '@/store/decks'
import { useDebounced } from '@/hooks/useAsync'
import { cardImage, isCommanderEligible, searchCards, type ScryfallCard } from '@/lib/scryfall'
import { cardsUrl } from '@/lib/searchQuery'
import { useInstall } from '@/lib/install'
import { SetIcon } from '@/components/cards/SetIcon'
import { ManaCost } from '@/components/cards/ManaCost'
import { Spinner } from '@/components/ui/controls'

interface Cmd {
  id: string
  label: string
  hint?: string
  icon: LucideIcon
  run: () => void
}

type Item = { kind: 'cmd'; cmd: Cmd } | { kind: 'card'; card: ScryfallCard } | { kind: 'recent'; name: string; id: string; image?: string }

export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen)
  const setOpen = useUi((s) => s.setPalette)
  const openCard = useUi((s) => s.openCard)
  const navigate = useNavigate()
  const recent = useFavorites((s) => s.recent)
  const install = useInstall()
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 220)
  const [results, setResults] = useState<ScryfallCard[]>([])
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setQ('')
      setActive(0)
      setTimeout(() => inputRef.current?.focus(), 30)
    }
  }, [open])

  useEffect(() => {
    if (dq.length < 2) {
      setResults([])
      return
    }
    let alive = true
    setLoading(true)
    searchCards(dq, { order: 'edhrec' })
      .then((r) => alive && setResults(r.data.slice(0, 12)))
      .catch(() => alive && setResults([]))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [dq])

  const close = () => setOpen(false)
  const go = (to: string) => () => {
    close()
    navigate(to)
  }

  const commands: Cmd[] = useMemo(
    () => [
      { id: 'new-deck', label: 'Neues Deck erstellen', icon: Plus, run: go('/decks?new=1') },
      { id: 'import', label: 'Moxfield-Deck importieren', hint: 'Link oder Liste', icon: Upload, run: go('/decks?import=1') },
      { id: 'decks', label: 'Meine Decks', icon: Layers, run: go('/decks') },
      { id: 'artworks', label: 'Eigene Artworks', hint: 'eigene Bilder auf Karten', icon: Palette, run: go('/artworks') },
      { id: 'favorites', label: 'Favoriten', hint: 'gemerkte Karten & Lieblingsversionen', icon: Heart, run: go('/favorites') },
      { id: 'cards', label: 'Karten suchen', hint: 'Filter, Sets, Franchises', icon: Search, run: go('/cards') },
      { id: 'discover', label: 'Commander entdecken', icon: Compass, run: go('/discover') },
      { id: 'top', label: 'Top-Listen', hint: 'beliebt, Salt, Game Changers', icon: Trophy, run: go('/discover?tab=top') },
      { id: 'advisor', label: 'KI-Berater', hint: 'Commander nach Spielstil', icon: Wand2, run: go('/advisor') },
      { id: 'sets', label: 'Sets', hint: 'erschienen & demnächst', icon: Library, run: go('/sets') },
      { id: 'news', label: 'News', icon: Newspaper, run: go('/news') },
      { id: 'gamechangers', label: 'Game Changer', hint: 'offizielle Liste, Brackets', icon: Zap, run: go('/gamechangers') },
      { id: 'bans', label: 'Bannliste', icon: Ban, run: go('/gamechangers?tab=banned') },
      { id: 'play', label: 'Spiel starten', hint: 'gegen KI-Gegner', icon: Swords, run: go('/play') },
      { id: 'settings', label: 'Einstellungen & Profil', icon: Settings, run: go('/settings') },
      { id: 'ai-key', label: 'Claude API-Key', hint: 'Einstellungen', icon: KeyRound, run: go('/settings#ai') },
      { id: 'backup', label: 'Backup erstellen / einspielen', icon: HardDrive, run: go('/settings#daten') },
      ...(install.canPrompt
        ? [{ id: 'install', label: 'Als App installieren', icon: Download, run: () => (close(), void install.install()) }]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [install.canPrompt],
  )

  const decks = useDecks((s) => s.decks)
  const items: Item[] = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const cmds = commands.filter((c) => !ql || c.label.toLowerCase().includes(ql))
    const deckCmds: Item[] = ql
      ? decks
          .filter((d) => d.name.toLowerCase().includes(ql))
          .slice(0, 4)
          .map((d) => ({ kind: 'cmd', cmd: { id: `deck-${d.id}`, label: d.name, hint: 'Deck öffnen', icon: Layers, run: go(`/decks/${d.id}`) } }))
      : []
    if (dq.length >= 2) {
      const extra: Item[] = []
      const cmdr = results.find(isCommanderEligible)
      if (cmdr)
        extra.push({ kind: 'cmd', cmd: { id: 'cmdr', label: `Decks mit ${cmdr.name.split(' // ')[0]} als Commander`, hint: 'EDHREC', icon: Crown, run: go(`/discover?commander=${encodeURIComponent(cmdr.name)}`) } })
      extra.push({ kind: 'cmd', cmd: { id: 'all', label: `Alle Ergebnisse für „${dq}“`, hint: 'Kartensuche', icon: Search, run: go(cardsUrl({ text: dq })) } })
      return [...results.map((card) => ({ kind: 'card' as const, card })), ...extra, ...deckCmds, ...cmds.map((cmd) => ({ kind: 'cmd' as const, cmd }))]
    }
    return [
      ...cmds.map((cmd) => ({ kind: 'cmd' as const, cmd })),
      ...recent.slice(0, 6).map((r) => ({ kind: 'recent' as const, name: r.name, id: r.id, image: r.image })),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, dq, results, recent, decks, commands])

  useEffect(() => setActive(0), [items.length, dq])

  const run = (it: Item) => {
    if (it.kind === 'cmd') return it.cmd.run()
    close()
    if (it.kind === 'card') openCard(it.card)
    else openCard({ name: it.name, id: it.id })
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(items.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const it = items[active]
      if (it) run(it)
    } else if (e.key === 'Escape') close()
  }

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const showCards = dq.length >= 2
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[95] flex items-start justify-center p-3 pt-[max(12px,env(safe-area-inset-top))] md:pt-[12vh]">
          <motion.div className="absolute inset-0 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
          <motion.div
            role="dialog"
            aria-label="Suche"
            className="glass relative flex max-h-[min(640px,85dvh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 shadow-2xl"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16 }}
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search size={18} className="text-muted" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKey}
                placeholder="Karte, Commander oder Befehl …"
                className="h-14 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted"
              />
              {loading && <Spinner className="h-4 w-4" />}
              <kbd className="hidden rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line md:block">Esc</kbd>
            </div>
            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">
              {showCards && !loading && results.length === 0 && <div className="px-3 py-6 text-center text-sm text-muted">Keine Karten gefunden.</div>}
              {!showCards && <div className="px-3 pb-1 pt-2 text-xs font-medium text-muted">Schnellzugriff</div>}
              {items.map((it, i) => {
                const isActive = i === active
                const base = clsx('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors', isActive ? 'bg-white/8' : 'hover:bg-white/5')
                if (it.kind === 'cmd') {
                  const Icon = it.cmd.icon
                  return (
                    <button key={it.cmd.id} data-idx={i} className={base} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                      <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-3 text-gold ring-1 ring-line">
                        <Icon size={17} />
                      </span>
                      <span className="flex-1 text-sm">{it.cmd.label}</span>
                      {it.cmd.hint && <span className="text-xs text-muted">{it.cmd.hint}</span>}
                    </button>
                  )
                }
                if (it.kind === 'recent') {
                  return (
                    <button key={`r-${it.id}`} data-idx={i} className={base} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                      {it.image ? <img src={it.image} alt="" className="card-frame w-9 rounded-[4.75%/3.5%]" /> : <span className="h-12 w-9 rounded bg-surface-3" />}
                      <span className="flex-1 text-sm">{it.name}</span>
                      <span className="text-xs text-muted">Zuletzt angesehen</span>
                    </button>
                  )
                }
                const c = it.card
                return (
                  <button key={c.id} data-idx={i} className={base} onMouseEnter={() => setActive(i)} onClick={() => run(it)}>
                    <img src={cardImage(c, 'small')} alt="" loading="lazy" className="card-frame w-10 rounded-[4.75%/3.5%] shadow-md" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{c.name}</span>
                        <ManaCost cost={c.mana_cost ?? c.card_faces?.[0]?.mana_cost} size={14} />
                      </span>
                      <span className="block truncate text-xs text-muted">{c.type_line}</span>
                    </span>
                    <SetIcon code={c.set} rarity={c.rarity} size={18} title={c.set_name} />
                  </button>
                )
              })}
            </div>
            <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-muted md:flex">
              <span>↑↓ auswählen</span>
              <span>↵ öffnen</span>
              <span className="ml-auto">Scryfall-Syntax möglich · Daten: Scryfall</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
