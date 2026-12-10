/**
 * Deck chooser sheet: own decks (searchable, with source links) or a freshly generated
 * EDHREC average deck for a popular / searched commander.
 */
import { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { Check, Dices, Layers, Sparkles, TrendingUp, Wand2 } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { SearchInput, Segmented, Spinner } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { ErrorState } from '@/components/ui/ErrorState'
import { autocomplete } from '@/lib/scryfall'
import type { TopCommander } from '@/lib/edhrec'
import { useDecks } from '@/store/decks'
import { DeckLinksButton, DeckRow, namedImage } from './common'
import { generateDeck, topCommanders } from './lobby'

export function DeckPicker({
  open,
  onClose,
  value,
  onPick,
  title = 'Deck wählen',
  avoidCommanders = [],
}: {
  open: boolean
  onClose: () => void
  value?: string
  onPick: (deckId: string) => void
  title?: string
  avoidCommanders?: string[]
}) {
  const decks = useDecks((s) => s.decks)
  const [tab, setTab] = useState<'mine' | 'edhrec'>(decks.length ? 'mine' : 'edhrec')
  const [q, setQ] = useState('')
  useEffect(() => {
    if (open) setTab(decks.length ? 'mine' : 'edhrec')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase()
    const list = [...decks].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || b.updatedAt - a.updatedAt)
    if (!s) return list
    return list.filter((d) => d.name.toLowerCase().includes(s) || d.commanders.some((c) => c.name.toLowerCase().includes(s)) || d.tags.some((t) => t.toLowerCase().includes(s)))
  }, [decks, q])

  const pick = (id: string) => {
    onPick(id)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} wide>
      <Segmented
        value={tab}
        onChange={setTab}
        className="mb-4 w-full"
        layoutId="deckpicker-tab"
        options={[
          { value: 'mine', label: `Meine Decks (${decks.length})`, icon: <Layers size={14} /> },
          { value: 'edhrec', label: 'Von EDHREC', icon: <Sparkles size={14} /> },
        ]}
      />
      {tab === 'mine' ? (
        decks.length ? (
          <>
            <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Deck oder Commander suchen…" wrapperClassName="mb-3" />
            <div className="flex flex-col gap-1">
              {filtered.map((d) => (
                <DeckRow
                  key={d.id}
                  deck={d}
                  active={d.id === value}
                  onClick={() => pick(d.id)}
                  right={
                    <span className="flex shrink-0 items-center gap-1">
                      <DeckLinksButton deck={d} />
                      {d.id === value && <Check size={16} className="text-gold" />}
                    </span>
                  }
                />
              ))}
              {!filtered.length && <p className="py-6 text-center text-sm text-muted">Kein Deck gefunden.</p>}
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm text-muted">Du hast noch keine Decks. Hol dir eins mit einem Klick von EDHREC.</p>
            <Button variant="primary" icon={<Sparkles size={16} />} onClick={() => setTab('edhrec')}>
              Deck von EDHREC holen
            </Button>
          </div>
        )
      ) : (
        <EdhrecGenerator onDone={pick} avoid={avoidCommanders} />
      )}
    </Sheet>
  )
}

function EdhrecGenerator({ onDone, avoid }: { onDone: (deckId: string) => void; avoid: string[] }) {
  const [top, setTop] = useState<TopCommander[] | null>(null)
  const [err, setErr] = useState<Error | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [suggest, setSuggest] = useState<string[]>([])

  const load = () => {
    setErr(null)
    topCommanders()
      .then((t) => setTop(t.slice(0, 30)))
      .catch((e: Error) => setErr(e))
  }
  useEffect(load, [])

  useEffect(() => {
    const s = q.trim()
    if (s.length < 2) return setSuggest([])
    const t = window.setTimeout(() => {
      autocomplete(s)
        .then((r) => setSuggest(r.slice(0, 6)))
        .catch(() => setSuggest([]))
    }, 220)
    return () => window.clearTimeout(t)
  }, [q])

  const gen = async (name?: string) => {
    if (busy) return
    setBusy(name ?? '__random')
    try {
      const deck = await generateDeck(name, avoid)
      toast.success(`„${deck.name}“ erstellt`)
      onDone(deck.id)
    } catch (e) {
      toast.error(`Deck konnte nicht erstellt werden: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<Dices size={16} />} loading={busy === '__random'} disabled={!!busy && busy !== '__random'} onClick={() => gen()}>
          Zufälliges Top-Deck
        </Button>
        <span className="text-xs text-muted">Durchschnittsliste eines beliebten Commanders – wird in „Meine Decks“ gespeichert.</span>
      </div>
      <div className="relative">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Beliebigen Commander suchen…" />
        {suggest.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-1">
            {suggest.map((s) => (
              <button
                key={s}
                disabled={!!busy}
                onClick={() => gen(s)}
                className="flex items-center gap-3 rounded-xl p-1.5 text-left text-sm transition hover:bg-white/5 disabled:opacity-50"
              >
                <img src={namedImage(s)} alt="" loading="lazy" className="h-9 w-12 shrink-0 rounded-md bg-surface-3 object-cover" />
                <span className="min-w-0 flex-1 truncate">{s}</span>
                {busy === s ? <Spinner className="h-4 w-4" /> : <Wand2 size={15} className="text-gold" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted">
          <TrendingUp size={13} /> Beliebt diese Woche
        </div>
        {err ? (
          <ErrorState error={err} onRetry={load} compact />
        ) : !top ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="skeleton aspect-[4/3] rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {top.map((c) => (
              <button
                key={c.name}
                disabled={!!busy}
                onClick={() => gen(c.name)}
                className={clsx(
                  'group relative aspect-[4/3] overflow-hidden rounded-xl bg-surface-3 text-left ring-1 ring-white/8 transition hover:ring-gold/50 disabled:cursor-wait',
                  busy && busy !== c.name && 'opacity-50',
                )}
              >
                <img src={namedImage(c.name)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                <span className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-1.5 text-[10px] font-semibold text-gold-2">#{c.rank}</span>
                <span className="absolute inset-x-2 bottom-1.5">
                  <span className="block truncate text-xs font-semibold">{c.name}</span>
                  <span className="block text-[10px] text-ink-2">{c.numDecks.toLocaleString('de-DE')} Decks</span>
                </span>
                {busy === c.name && (
                  <span className="absolute inset-0 grid place-items-center bg-black/60">
                    <Spinner />
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
