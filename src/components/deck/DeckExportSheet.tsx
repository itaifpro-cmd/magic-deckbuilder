import { ShareBlock } from './ShareBlock'
import { DeckImageExport } from './DeckImageExport'
import { useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { ExternalLinks } from '@/components/ExternalLinks'
import { exportDeck, type ExportFormat } from '@/lib/deckText'
import { deckLinks } from '@/lib/links'
import type { Deck } from '@/store/decks'

export function DeckExportSheet({ open, onClose, deck }: { open: boolean; onClose: () => void; deck: Deck }) {
  const [format, setFormat] = useState<ExportFormat>('moxfield')
  const text = useMemo(() => exportDeck(deck, format), [deck, format])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Liste kopiert – in Moxfield/Archidekt unter „Import“ einfügen')
    } catch {
      toast.error('Kopieren nicht möglich – bitte Text markieren')
    }
  }
  const download = () => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${deck.name.replace(/[^\w\- ]+/g, '').trim() || 'deck'}.txt`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <Sheet open={open} onClose={onClose} title="Teilen & Exportieren" wide>
      <div className="space-y-4">
        <ShareBlock deck={deck} />
        <DeckImageExport deck={deck} />
        <div className="pt-1 text-sm font-medium">Als Liste</div>
        <Segmented
          value={format}
          onChange={setFormat}
          options={[
            { value: 'moxfield', label: 'Moxfield' },
            { value: 'arena', label: 'MTG Arena' },
            { value: 'plain', label: 'Nur Namen' },
          ]}
          layoutId="export-format"
        />
        <p className="text-xs text-muted">Moxfield- und Arena-Format behalten Set und Sammlernummer – deine gewählten Versionen bleiben erhalten.</p>
        <textarea readOnly value={text} className="h-64 w-full resize-y rounded-xl bg-surface-2 p-3 font-mono text-[13px] leading-relaxed ring-1 ring-line outline-none" onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<Copy size={16} />} onClick={copy}>
            Kopieren
          </Button>
          <Button icon={<Download size={16} />} onClick={download}>
            Als .txt speichern
          </Button>
        </div>
        <div>
          <div className="mb-2 text-sm font-medium">Quelle & Decklisten</div>
          <ExternalLinks links={deckLinks(deck)} />
        </div>
      </div>
    </Sheet>
  )
}
