import { useEffect, useState } from 'react'
import { Download, Image as ImageIcon, Loader2, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, TextInput, Toggle } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAuth } from '@/store/auth'
import { usePlayers } from '@/store/players'
import type { Deck } from '@/store/decks'

function fileName(deck: Deck) {
  return `${deck.name.replace(/[^\p{L}\p{N}\- ]+/gu, '').trim() || 'deck'}.jpg`
}

/** "Als Bild" block of the export sheet: all cards in one image with deck name and owner. */
export function DeckImageExport({ deck }: { deck: Deck }) {
  const account = useAuth((s) => s.user?.name)
  const profile = usePlayers((s) => s.me.name)
  const [owner, setOwner] = useState(() => account || (profile && profile !== 'Du' ? profile : ''))
  const [columns, setColumns] = useState<'8' | '10' | '12'>('10')
  const [grouped, setGrouped] = useState(true)
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(null)

  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url)
  }, [result])

  const build = async () => {
    setBusy({ done: 0, total: 1 })
    try {
      const { renderDeckImage } = await import('@/lib/deckImage')
      const r = await renderDeckImage(deck, { owner, columns: Number(columns), grouped }, (done, total) => setBusy({ done, total }))
      setResult({ url: URL.createObjectURL(r.blob), blob: r.blob })
      if (r.failed.length) toast.error(`${r.failed.length} Kartenbild${r.failed.length > 1 ? 'er' : ''} nicht geladen – Platzhalter eingesetzt`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Bild konnte nicht erstellt werden')
    } finally {
      setBusy(null)
    }
  }

  const download = () => {
    if (!result) return
    const a = document.createElement('a')
    a.href = result.url
    a.download = fileName(deck)
    a.click()
  }

  const file = result ? new File([result.blob], fileName(deck), { type: 'image/jpeg' }) : null
  const canShare = !!file && typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file] })
  const share = async () => {
    if (!file) return
    try {
      await navigator.share({ files: [file], title: deck.name })
    } catch {
      /* cancelled */
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-medium">
        <ImageIcon size={16} className="text-gold-2" /> Als Bild
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">Ersteller (steht unter dem Decknamen)</span>
          <TextInput value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Dein Name" maxLength={60} />
        </label>
        <div>
          <span className="mb-1 block text-xs text-muted">Karten pro Reihe</span>
          <Segmented
            value={columns}
            onChange={setColumns}
            options={[
              { value: '8', label: '8' },
              { value: '10', label: '10' },
              { value: '12', label: '12' },
            ]}
            layoutId="img-cols"
          />
        </div>
      </div>
      <Toggle checked={grouped} onChange={setGrouped} label="Nach Kartentyp gruppieren" description="Kreaturen, Spontanzauber, Länder … mit Überschrift" />
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={busy ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />} onClick={build} disabled={!!busy}>
          {busy ? `Lade Karten ${busy.done}/${busy.total}` : result ? 'Neu erstellen' : 'Bild erstellen'}
        </Button>
        {result && (
          <>
            <Button icon={<Download size={16} />} onClick={download}>
              Herunterladen
            </Button>
            {canShare && (
              <Button icon={<Share2 size={16} />} onClick={share}>
                Teilen
              </Button>
            )}
          </>
        )}
      </div>
      {result && (
        <a href={result.url} target="_blank" rel="noreferrer" className="mt-3 block overflow-hidden rounded-xl ring-1 ring-line">
          <img src={result.url} alt={`Deckbild ${deck.name}`} className="max-h-[420px] w-full object-cover object-top" />
        </a>
      )}
    </div>
  )
}
