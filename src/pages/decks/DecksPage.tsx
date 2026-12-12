/**
 * /decks – deck overview, prominent import (Moxfield & co.), favourite printings.
 * ?tab=import|favorites, ?new=1 opens "Neues Deck".
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, Crown, Heart, Layers, LogIn, Palette, Plus, Printer, Sparkles, Star, Upload } from 'lucide-react'
import { useCustomArts } from '@/store/customArts'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Chip, SearchInput, Segmented, Spinner, TextInput } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'
import { ForgeHero } from '@/components/illustrations/ForgeHero'
import { DeckTile } from '@/components/deck/DeckTile'
import { DeckImport } from '@/components/deck/DeckImport'
import { DeckTrash } from '@/components/deck/DeckTrash'
import { FavoritesManager } from '@/components/deck/FavoritesManager'
import { CardSearch } from '@/components/search/CardSearch'
import { NEEDS_ACCOUNT, requireAccount, useAccountLoading, useHasAccount } from '@/lib/account/gate'
import { useDecks, deckColorIdentity, deckPrice, type Deck } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useSettings } from '@/store/settings'
import type { ScryfallCard } from '@/lib/scryfall'

type Tab = 'decks' | 'import' | 'favorites'
type SortBy = 'updated' | 'name' | 'colors' | 'price'

export default function DecksPage() {
  const decks = useDecks((s) => s.decks)
  const signedIn = useHasAccount()
  const loading = useAccountLoading()
  const artCount = useCustomArts((s) => s.arts.length)
  const favCount = usePrints((s) => Object.values(s.favs).reduce((n, l) => n + l.length, 0))
  const [params, setParams] = useSearchParams()
  // default decided once – importing the first deck must not switch the tab away from the result
  const [defaultTab] = useState<Tab>(() => (decks.length || loading ? 'decks' : 'import'))
  const tab = (params.get('tab') as Tab) || (params.get('import') === '1' ? 'import' : defaultTab)
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        p.set('tab', t)
        return p
      },
      { replace: true },
    )
  const newOpen = params.get('new') === '1'
  const setNewOpen = (v: boolean) =>
    setParams((p) => {
      if (v) p.set('new', '1')
      else p.delete('new')
      return p
    })

  return (
    <Page>
      <PageTitle
        eyebrow="Deckbuilder"
        title="Deine Decks"
        subtitle="Importiere Listen aus Moxfield & Co. mit exakten Versionen, wähle für jede Karte dein Lieblings-Artwork und erstelle druckfertige Proxy-Dateien."
        action={
          <div className="flex gap-2">
            <Button icon={<Upload size={16} />} onClick={() => setTab('import')}>
              Importieren
            </Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setNewOpen(true)}>
              Neues Deck
            </Button>
          </div>
        }
      />

      {!signedIn && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-gold/10 p-4 text-sm ring-1 ring-gold/30">
          <LogIn size={18} className="shrink-0 text-gold" />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-ink">Du bist nicht angemeldet.</span> Du kannst Decks bauen und importieren, um sie auszuprobieren – gespeichert werden sie erst mit Konto. Beim Anmelden übernehmen wir deine Decks aus dieser Sitzung.
          </span>
          <Link to="/discover?tab=community" className="text-sm font-medium text-gold hover:underline">
            Öffentliche Decks ansehen
          </Link>
          <Button variant="primary" size="sm" onClick={() => requireAccount(NEEDS_ACCOUNT.deck)}>
            Anmelden
          </Button>
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center gap-2">
      <Segmented
        value={tab}
        onChange={setTab}
        layoutId="decks-tab"
        className="max-w-full overflow-x-auto"
        options={[
          { value: 'decks', label: <span><span className="hidden sm:inline">Meine </span>Decks <span className="text-muted">· {decks.length}</span></span>, icon: <Layers size={15} /> },
          { value: 'import', label: <span>Import<span className="hidden sm:inline">ieren</span></span>, icon: <Upload size={15} /> },
          { value: 'favorites', label: <span>Favoriten <span className="text-muted">· {favCount}</span></span>, icon: <Star size={15} /> },
        ]}
      />
        <Link to="/artworks" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-ink-2 ring-1 ring-line transition hover:bg-white/5 hover:text-ink">
          <Palette size={15} className="text-gold" /> Eigene Artworks{artCount ? <span className="text-muted">· {artCount}</span> : null}
        </Link>
        <Link to="/favorites" className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-ink-2 ring-1 ring-line transition hover:bg-white/5 hover:text-ink">
          <Heart size={15} className="text-[#ff6b8b]" /> Gemerkte Karten
        </Link>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
          {tab === 'decks' && (
            <>
              {loading && !decks.length ? (
                <div className="flex items-center justify-center gap-2 py-16 text-muted">
                  <Spinner className="h-5 w-5" /> Deine Decks werden geladen …
                </div>
              ) : decks.length ? <DeckList decks={decks} onImport={() => setTab('import')} /> : <EmptyDecks onNew={() => setNewOpen(true)} />}
              <DeckTrash />
            </>
          )}
          {tab === 'import' && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <section className="rounded-3xl bg-surface p-4 ring-1 ring-line md:p-6">
                <h2 className="mb-1 text-xl font-semibold">Deck importieren</h2>
                <p className="mb-4 text-sm text-muted">Füge eine Liste ein – Versionen wie <code className="rounded bg-surface-3 px-1">1 Sol Ring (C21) 263 *F*</code> werden exakt übernommen. Deck-Links von Moxfield, Archidekt & Co. erkennen wir und zeigen dir, wie du die Liste kopierst.</p>
                <DeckImport />
              </section>
              <ImportSideInfo />
            </div>
          )}
          {tab === 'favorites' && <FavoritesManager />}
        </motion.div>
      </AnimatePresence>

      <NewDeckSheet open={newOpen} onClose={() => setNewOpen(false)} />
    </Page>
  )
}

function EmptyDecks({ onNew }: { onNew: () => void }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section className="rounded-3xl bg-surface p-4 ring-1 ring-line md:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-gold/15 text-gold">
            <Upload size={20} />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Hast du schon ein Deck auf Moxfield?</h2>
            <p className="text-sm text-muted">Liste einfügen – fertig. Deine exakten Versionen bleiben erhalten.</p>
          </div>
        </div>
        <DeckImport compact />
      </section>
      <section className="relative overflow-hidden rounded-3xl bg-surface p-6 ring-1 ring-line">
        <ForgeHero className="pointer-events-none absolute -right-10 -top-10 h-56 w-56 opacity-60" />
        <div className="relative">
          <h2 className="text-lg font-semibold">Oder neu anfangen</h2>
          <p className="mt-1 text-sm text-muted">Wähle einen Commander und füge Karten per Suche oder Drag & Drop hinzu.</p>
          <div className="mt-5 flex flex-col gap-2">
            <Button variant="primary" icon={<Crown size={16} />} onClick={onNew}>
              Commander wählen
            </Button>
            <Link to="/commander" className="inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm text-ink-2 ring-1 ring-line-strong hover:bg-white/5 hover:text-ink">
              <Sparkles size={16} /> Commander entdecken (EDHREC)
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}

function ImportSideInfo() {
  return (
    <aside className="space-y-3 text-sm">
      <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <div className="mb-2 font-medium">Unterstützte Formate</div>
        <ul className="space-y-1.5 text-ink-2">
          <li>• Moxfield („Copy for Moxfield“, inkl. *F*/*E*, Commander-Abschnitt, SIDEBOARD/MAYBEBOARD)</li>
          <li>• Archidekt (Kategorien, [Commander]-Tags)</li>
          <li>• MTG Arena / MTGO (Commander-Block)</li>
          <li>• Einfache Listen: „1 Sol Ring“ oder nur Namen</li>
          <li>• EDHREC-Durchschnittsdecks per Link</li>
        </ul>
      </div>
      <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <div className="mb-2 flex items-center gap-2 font-medium">
          <Star size={15} className="text-gold" /> Lieblingsversionen
        </div>
        <p className="text-ink-2">Karten ohne Set-Angabe bekommen automatisch deine Favoriten-Version. Mit „Favoriten-Versionen bevorzugen“ ersetzt du auch exakte Angaben.</p>
      </div>
      <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">
        <div className="mb-2 flex items-center gap-2 font-medium">
          <Printer size={15} className="text-gold" /> Danach: Druckdatei
        </div>
        <p className="text-ink-2">Im Deck auf „Druckdatei“ – PDF in 63×88 mm mit Schnittmarken oder Einzelbilder als ZIP.</p>
      </div>
    </aside>
  )
}

function DeckList({ decks, onImport }: { decks: Deck[]; onImport: () => void }) {
  const currency = useSettings((s) => s.currency)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<SortBy>(() => (localStorage.getItem('mf-decks-sort') as SortBy) || 'updated')
  const [tag, setTag] = useState<string | null>(null)
  const tags = useMemo(() => [...new Set(decks.flatMap((d) => d.tags))].sort(), [decks])
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase()
    let l = decks.filter(
      (d) =>
        (!ql || d.name.toLowerCase().includes(ql) || d.commanders.some((c) => c.name.toLowerCase().includes(ql)) || d.tags.some((t) => t.toLowerCase().includes(ql))) &&
        (!tag || d.tags.includes(tag)),
    )
    l = [...l].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name)
      if (sort === 'colors') return deckColorIdentity(a).join('').localeCompare(deckColorIdentity(b).join('')) || a.name.localeCompare(b.name)
      if (sort === 'price') return deckPrice(b, currency) - deckPrice(a, currency)
      return b.updatedAt - a.updatedAt
    })
    return [...l.filter((d) => d.favorite), ...l.filter((d) => !d.favorite)]
  }, [decks, q, sort, tag, currency])

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Deck, Commander, Tag …" wrapperClassName="w-full sm:w-72" />
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as SortBy)
            localStorage.setItem('mf-decks-sort', e.target.value)
          }}
          className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-line outline-none"
          aria-label="Sortierung"
        >
          <option value="updated">Zuletzt bearbeitet</option>
          <option value="name">Name</option>
          <option value="colors">Farben</option>
          <option value="price">Preis</option>
        </select>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <Chip key={t} active={tag === t} onClick={() => setTag(tag === t ? null : t)}>
                {t}
              </Chip>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        <AnimatePresence>
          {list.map((d, i) => (
            <DeckTile key={d.id} deck={d} index={i} />
          ))}
        </AnimatePresence>
        <motion.button
          layout
          type="button"
          onClick={onImport}
          className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong text-ink-2 transition hover:border-gold/50 hover:bg-gold/5 hover:text-ink"
        >
          <Upload size={22} />
          <span className="font-medium">Deck importieren</span>
          <span className="text-xs text-muted">Moxfield · Archidekt · Arena · Text</span>
        </motion.button>
      </div>
      {!list.length && <div className="py-10 text-center text-sm text-muted">Kein Deck passt zur Suche.</div>}
    </div>
  )
}

function NewDeckSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const create = (commander?: ScryfallCard) => {
    const { createDeck, setCommander } = useDecks.getState()
    const short = commander?.name.split(',')[0].split(' // ')[0]
    const deck = createDeck({ name: name.trim() || (short ? `${short}` : 'Neues Deck') })
    if (commander) setCommander(deck.id, commander, 0)
    onClose()
    setName('')
    toast.success('Deck erstellt')
    navigate(`/decks/${deck.id}`)
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      side="center"
      wide
      title="Neues Deck"
      footer={
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">Klicke einen Commander an – oder starte leer.</span>
          <Button className="ml-auto" iconRight={<ArrowRight size={16} />} onClick={() => create()}>
            Ohne Commander starten
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Deckname (optional)" />
        {open && <CardSearch compact initialFilters={{ isCommander: true }} onAdd={create} onCardClick={create} />}
      </div>
    </Sheet>
  )
}
