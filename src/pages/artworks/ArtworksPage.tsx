/**
 * /artworks – all own artworks: edit, duplicate, download, delete, move between devices (ZIP).
 * Drop a picture anywhere on the page → pick the card → editor.
 */
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ArrowLeft, Copy, Download, FileDown, FileUp, ImagePlus, Palette, Pencil, Plus, Trash2 } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { EmptyState, SearchInput, TextInput } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { useCardPreview } from '@/components/cards/CardPreview'
import { hasImageDrag, imageFromDataTransfer, openCustomArtEditor } from '@/components/customArt/editorStore'
import { autocomplete, getCardByName } from '@/lib/scryfall'
import { FRAME_LABEL, type CustomArt } from '@/lib/customArt/types'
import { customRenderBlob, useCustomArts, useCustomArtUrl } from '@/store/customArts'
import { useDecks } from '@/store/decks'
import { downloadBlob } from '@/components/print/exporters'

type Sort = 'new' | 'name' | 'card'

export default function ArtworksPage() {
  const arts = useCustomArts((s) => s.arts)
  const decks = useDecks((s) => s.decks)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('new')
  const [pick, setPick] = useState<{ file?: Blob } | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState<'export' | 'import' | null>(null)
  const importRef = useRef<HTMLInputElement>(null)

  const usage = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const d of decks)
      for (const c of [...d.commanders, ...d.cards, ...(d.side ?? []), ...d.maybe, ...(d.tokens ?? [])])
        if (c.custom) {
          if (!m.has(c.custom)) m.set(c.custom, new Set())
          m.get(c.custom)!.add(d.name)
        }
    return m
  }, [decks])

  const list = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const l = arts.filter((a) => !ql || a.name.toLowerCase().includes(ql) || a.oracleName.toLowerCase().includes(ql) || a.artist.toLowerCase().includes(ql))
    return [...l].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'card' ? a.oracleName.localeCompare(b.oracleName) || b.updatedAt - a.updatedAt : b.updatedAt - a.updatedAt))
  }, [arts, q, sort])

  const doExport = async () => {
    setBusy('export')
    try {
      const { exportArtworks } = await import('@/lib/customArt/archive')
      downloadBlob(await exportArtworks(arts), `command-zone-artworks-${new Date().toISOString().slice(0, 10)}.zip`)
    } catch {
      toast.error('Export hat nicht geklappt')
    } finally {
      setBusy(null)
    }
  }
  const doImport = async (file: File) => {
    setBusy('import')
    try {
      const { importArtworks } = await import('@/lib/customArt/archive')
      const n = await importArtworks(file)
      toast.success(`${n} Artwork${n === 1 ? '' : 's'} importiert`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import hat nicht geklappt')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Page>
      <div
        className="relative"
        onDragOver={(e) => {
          if (!hasImageDrag(e.dataTransfer)) return
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false)
        }}
        onDrop={(e) => {
          setDragOver(false)
          const file = imageFromDataTransfer(e.dataTransfer)
          if (!file) return
          e.preventDefault()
          setPick({ file })
        }}
      >
        <Link to="/decks" className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft size={15} /> Decks
        </Link>
        <PageTitle
          eyebrow="Deckbuilder"
          title="Eigene Artworks"
          subtitle="Deine Bilder auf echten Karten – mit offiziellen Rahmen, eigenem Namen und Artist. Rechtsklick (oder lange drücken) auf eine Karte im Deck → „Eigenes Artwork erstellen“, oder ein Bild direkt auf eine Karte ziehen."
          action={
            <div className="flex flex-wrap gap-2">
              <input
                ref={importRef}
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void doImport(f)
                  e.target.value = ''
                }}
              />
              <Button icon={<FileUp size={16} />} onClick={() => importRef.current?.click()} loading={busy === 'import'}>
                Importieren
              </Button>
              {arts.length > 0 && (
                <Button icon={<FileDown size={16} />} onClick={() => void doExport()} loading={busy === 'export'}>
                  Alle exportieren
                </Button>
              )}
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setPick({})}>
                Neues Artwork
              </Button>
            </div>
          }
        />

        {arts.length === 0 ? (
          <EmptyState
            icon={<Palette size={28} />}
            title="Noch keine eigenen Artworks"
            text="Zieh ein Bild hierher oder wähle eine Karte: Du ersetzt Bild, Name und Artist und wählst einen offiziellen Rahmen (Original, Standard, Extended Art, Full Art, Randlos, Textlos)."
            action={
              <Button variant="primary" icon={<ImagePlus size={16} />} onClick={() => setPick({})}>
                Erstes Artwork erstellen
              </Button>
            }
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Name, Karte, Artist …" wrapperClassName="w-full sm:w-72" />
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-10 rounded-xl bg-surface-2 px-3 text-sm ring-1 ring-line outline-none" aria-label="Sortierung">
                <option value="new">Zuletzt bearbeitet</option>
                <option value="name">Name</option>
                <option value="card">Karte</option>
              </select>
              <span className="ml-auto text-sm text-muted">
                {list.length} von {arts.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
              <AnimatePresence initial={false}>
                {list.map((a) => (
                  <ArtTile key={a.id} art={a} decks={usage.get(a.id)} />
                ))}
              </AnimatePresence>
            </div>
            <p className="mt-6 text-xs text-muted">Artworks liegen nur auf diesem Gerät, nicht im Konto. Mit „Alle exportieren“ bekommst du eine ZIP-Datei, die du auf einem anderen Gerät hier wieder importierst.</p>
          </>
        )}

        {dragOver && (
          <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-bg/60 backdrop-blur-[2px]">
            <span className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-gold bg-surface-2 px-6 py-4 text-lg font-semibold text-gold-2">
              <ImagePlus size={22} /> Bild loslassen – danach wählst du die Karte
            </span>
          </div>
        )}
      </div>

      <CardPickSheet
        open={!!pick}
        file={pick?.file}
        onClose={() => setPick(null)}
        onPick={(name) => {
          const file = pick?.file
          setPick(null)
          void getCardByName(name)
            .then((card) => openCustomArtEditor({ card, file }))
            .catch(() => toast.error('Karte nicht gefunden'))
        }}
      />
    </Page>
  )
}

function ArtTile({ art, decks }: { art: CustomArt; decks?: Set<string> }) {
  const url = useCustomArtUrl(art.id)
  const preview = useCardPreview()
  const download = async () => {
    const blob = await customRenderBlob(art.id)
    if (blob) downloadBlob(blob, `${art.name.replace(/[^\w\- ]+/g, '').trim() || 'artwork'}.jpg`)
  }
  const remove = async () => {
    const n = decks?.size ?? 0
    const ok = await confirmDialog({
      title: `„${art.name}“ löschen?`,
      text: n ? `Das Artwork wird in ${n} Deck${n === 1 ? '' : 's'} verwendet – dort erscheint danach wieder das offizielle Bild. Das lässt sich nicht rückgängig machen.` : 'Das Artwork und dein Bild werden von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.',
      image: url,
    })
    if (!ok) return
    useDecks.getState().clearCustomArt(art.id)
    await useCustomArts.getState().remove(art.id)
    toast.info('Artwork gelöscht')
  }
  return (
    <motion.article layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }} className="group flex flex-col">
      <button type="button" onClick={() => url && preview.open({ name: art.name, image: url })} className="card-frame relative w-full overflow-hidden rounded-[4.75%/3.5%] bg-surface-2 shadow-[var(--shadow-card)] ring-1 ring-white/5 transition hover:-translate-y-0.5" aria-label={`${art.name} vergrößern`}>
        {url ? <img src={url} alt={art.name} className="absolute inset-0 h-full w-full object-cover" /> : <div className="skeleton absolute inset-0" />}
      </button>
      <div className="mt-2 min-w-0 px-0.5">
        <div className="truncate text-sm font-semibold">{art.name}</div>
        <div className="truncate text-xs text-muted">
          {art.name !== art.oracleName ? `${art.oracleName} · ` : ''}
          {FRAME_LABEL[art.frame]}
          {art.artist ? ` · ${art.artist}` : ''}
        </div>
        <div className={clsx('mt-0.5 truncate text-[11px]', decks?.size ? 'text-gold-2' : 'text-muted')} title={decks ? [...decks].join(', ') : undefined}>
          {decks?.size ? `In ${decks.size} Deck${decks.size === 1 ? '' : 's'}: ${[...decks].join(', ')}` : 'In keinem Deck'}
        </div>
      </div>
      <div className="mt-2 flex gap-1">
        <Button size="sm" variant="secondary" icon={<Pencil size={13} />} className="flex-1" onClick={() => openCustomArtEditor({ artId: art.id })}>
          Bearbeiten
        </Button>
        <IconAction label="Duplizieren" onClick={() => void useCustomArts.getState().duplicate(art.id).then((c) => c && toast.success('Kopie erstellt'))}>
          <Copy size={14} />
        </IconAction>
        <IconAction label="Herunterladen" onClick={() => void download()}>
          <Download size={14} />
        </IconAction>
        <IconAction label="Löschen" onClick={() => void remove()} danger>
          <Trash2 size={14} />
        </IconAction>
      </div>
    </motion.article>
  )
}

function IconAction({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={clsx('grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 ring-1 ring-line transition', danger ? 'text-muted hover:bg-danger/15 hover:text-[#ff8a87]' : 'text-ink-2 hover:text-ink')}>
      {children}
    </button>
  )
}

/** Choose the card an artwork is built on. */
function CardPickSheet({ open, file, onClose, onPick }: { open: boolean; file?: Blob; onClose: () => void; onPick: (name: string) => void }) {
  const [q, setQ] = useState('')
  const [names, setNames] = useState<string[]>([])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : undefined), [file])
  return (
    <Sheet open={open} onClose={onClose} side="center" title="Für welche Karte?">
      {preview && <img src={preview} alt="" className="mb-3 max-h-40 w-full rounded-xl object-cover" />}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (q.trim()) onPick(names[0] ?? q.trim())
        }}
      >
        <TextInput
          autoFocus
          value={q}
          onChange={(e) => {
            const v = e.target.value
            setQ(v)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => void autocomplete(v).then(setNames).catch(() => setNames([])), 180)
          }}
          placeholder="Kartenname, z. B. Sol Ring"
        />
      </form>
      <div className="mt-2 space-y-0.5">
        {names.slice(0, 12).map((n) => (
          <button key={n} type="button" onClick={() => onPick(n)} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-white/8">
            {n}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">Text, Manakosten und Set-Symbol kommen von der Karte – Bild, Name und Artist bestimmst du.</p>
    </Sheet>
  )
}
