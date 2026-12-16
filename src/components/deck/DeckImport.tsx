/**
 * Decklist import (Moxfield, Archidekt, Arena, MTGO, plain text) incl. exact printings.
 * Used on /decks (tab "Importieren") and in empty states. Deck URLs get a step-by-step hint,
 * EDHREC average-deck URLs are imported directly.
 */
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, ArrowRight, ClipboardPaste, Download, ExternalLink, FileUp, Link2, Sparkles, Star, Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { TextInput, Toggle } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { detectDeckUrl, parseDeckText } from '@/lib/deckText'
import { createDeckFromEdhrec, importDeckFromText, type BuildResult } from '@/lib/deckOps'

const EXAMPLE = `Commander
1 Atraxa, Praetors' Voice (2X2) 190 *F*

Deck
1 Sol Ring (C21) 263
1 Arcane Signet (CMM) 367
1 Command Tower (CMM) 1013
1 Swords to Plowshares (STA) 10
1 Counterspell (MH2) 267
1 Doubling Season (2X2) 142
1 Smothering Tithe (RNA) 22
1 Cultivate (C21) 196
10 Forest (BLB) 278
`

const SITE_COLOR: Record<string, string> = {
  moxfield: '#8b6cf6',
  archidekt: '#e8723b',
  edhrec: '#3d6ce0',
}

export function DeckImport({ compact = false, onDone, className }: { compact?: boolean; onDone?: (r: BuildResult) => void; className?: string }) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [preferFav, setPreferFav] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [result, setResult] = useState<BuildResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const url = useMemo(() => detectDeckUrl(text), [text])
  const parsed = useMemo(() => (url || !text.trim() ? [] : parseDeckText(text)), [text, url])
  const summary = useMemo(() => {
    const main = parsed.filter((l) => l.section === 'main')
    return {
      commanders: parsed.filter((l) => l.section === 'commander').map((l) => l.name),
      count: main.reduce((s, l) => s + l.qty, 0) + parsed.filter((l) => l.section === 'commander').length,
      exact: parsed.filter((l) => l.set).length,
      side: parsed.filter((l) => l.section === 'side').reduce((s, l) => s + l.qty, 0),
      maybe: parsed.filter((l) => l.section === 'maybe').reduce((s, l) => s + l.qty, 0),
      tokens: parsed.filter((l) => l.section === 'tokens').reduce((s, l) => s + l.qty, 0),
      lines: parsed.length,
    }
  }, [parsed])

  const finish = (r: BuildResult) => {
    setResult(r)
    onDone?.(r)
    if (!r.notFound.length) {
      toast.success(`„${r.deck.name}“ importiert`)
      navigate(`/decks/${r.deck.id}`)
    }
  }

  const doImport = async () => {
    if (!parsed.length) return
    setBusy(true)
    setResult(null)
    setProgress([0, parsed.length])
    try {
      finish(await importDeckFromText(text, { name: name.trim() || undefined, preferFavorites: preferFav, onProgress: (d, t) => setProgress([d, t]) }))
    } catch (e) {
      toast.error(`Import fehlgeschlagen: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const doEdhrec = async () => {
    if (!url?.edhrec) return
    setBusy(true)
    try {
      const v = url.edhrec.variant
      finish(await createDeckFromEdhrec(url.edhrec.slug, v, v ? v.replace(/-/g, ' ') : undefined))
    } catch {
      toast.error('EDHREC-Deck konnte nicht geladen werden')
    } finally {
      setBusy(false)
    }
  }

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText()
      if (t) setText(t)
    } catch {
      toast.info('Zwischenablage nicht verfügbar – füge mit Strg+V / lange drücken ein')
    }
  }

  const readFile = async (f: File | undefined) => {
    if (!f) return
    setText(await f.text())
    if (!name) setName(f.name.replace(/\.(txt|dec|dek|csv)$/i, ''))
  }

  const pct = progress && progress[1] ? Math.round((progress[0] / progress[1]) * 100) : 0

  return (
    <div className={clsx('space-y-4', className)}>
      {!compact && (
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            ['Moxfield', 'Mehr → Exportieren → „Copy for Moxfield“'],
            ['Archidekt', 'Export → Text kopieren'],
            ['Arena / MTGO / Text', 'Liste einfach einfügen'],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-surface-2/60 px-3 py-2 ring-1 ring-line">
              <div className="text-sm font-medium">{t}</div>
              <div className="text-xs text-muted">{d}</div>
            </div>
          ))}
        </div>
      )}

      <div
        className="relative"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault()
        }}
        onDrop={(e) => {
          const f = e.dataTransfer.files?.[0]
          if (f) {
            e.preventDefault()
            void readFile(f)
          }
        }}
      >
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setResult(null)
          }}
          spellCheck={false}
          placeholder={'Decklist oder Deck-Link hier einfügen …\n\n1 Sol Ring (C21) 263\n1 Arcane Signet\n…'}
          className={clsx(
            'w-full resize-y rounded-2xl bg-surface-2 p-4 font-mono text-[13px] leading-relaxed ring-1 ring-line outline-none transition placeholder:text-muted/70 focus:ring-gold/50',
            compact ? 'h-40' : 'h-56 md:h-72',
          )}
        />
        <div className="absolute right-2 top-2 flex gap-1">
          <button type="button" onClick={paste} className="flex items-center gap-1 rounded-lg bg-surface-3/90 px-2 py-1 text-xs text-ink-2 ring-1 ring-line hover:text-ink" title="Aus Zwischenablage einfügen">
            <ClipboardPaste size={13} /> Einfügen
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-lg bg-surface-3/90 px-2 py-1 text-xs text-ink-2 ring-1 ring-line hover:text-ink" title="Textdatei laden">
            <FileUp size={13} /> Datei
          </button>
          <input ref={fileRef} type="file" accept=".txt,.dec,.dek,.csv,text/plain" className="hidden" onChange={(e) => void readFile(e.target.files?.[0])} />
        </div>
      </div>

      <AnimatePresence initial={false}>
        {url && (
          <motion.div
            key={url.url}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="rounded-2xl p-4 ring-1"
            style={{ background: `${SITE_COLOR[url.site] ?? '#888'}14`, borderColor: 'transparent', boxShadow: `inset 0 0 0 1px ${SITE_COLOR[url.site] ?? '#888'}55` }}
          >
            <div className="flex items-start gap-3">
              <Link2 size={18} className="mt-0.5 shrink-0" style={{ color: SITE_COLOR[url.site] }} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {url.edhrec ? 'EDHREC-Deck erkannt – direkt importierbar' : `Das ist ein ${url.label}-Link`}
                </div>
                {!url.edhrec && (
                  <>
                    <p className="mt-0.5 text-sm text-ink-2">
                      {url.label} erlaubt keinen direkten Abruf aus dem Browser. So holst du die Liste in 3 Schritten – inklusive deiner exakten Versionen:
                    </p>
                    <ol className="mt-2 space-y-1 text-sm">
                      {url.steps.map((s, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 text-[11px] font-semibold">{i + 1}</span>
                          <span>{s}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {url.edhrec ? (
                    <Button variant="primary" icon={<Download size={16} />} loading={busy} onClick={doEdhrec}>
                      Jetzt importieren
                    </Button>
                  ) : null}
                  <a href={url.url} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-3 px-4 text-sm ring-1 ring-white/8 hover:bg-[#2a3142]">
                    <ExternalLink size={16} /> Auf {url.label} öffnen
                  </a>
                  {!url.edhrec && (
                    <Button variant="ghost" onClick={() => setText('')}>
                      Link entfernen
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!url && parsed.length > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-surface-2/60 px-3 py-2 text-sm ring-1 ring-line">
          <span>
            <b className="tabular-nums">{summary.count}</b> Karten
          </span>
          <span className="text-ink-2">
            Commander: {summary.commanders.length ? <b className="text-gold-2">{summary.commanders.join(' & ')}</b> : <span className="text-muted">wird erkannt</span>}
          </span>
          <span className="text-muted">
            {summary.exact} von {summary.lines} mit exakter Version
          </span>
          {summary.side > 0 && <span className="text-muted">Sideboard {summary.side}</span>}
          {summary.maybe > 0 && <span className="text-muted">Vielleicht {summary.maybe}</span>}
          {summary.tokens > 0 && <span className="text-muted">Token {summary.tokens}</span>}
        </motion.div>
      )}

      {!url && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Deckname (optional)" className="md:max-w-xs" />
          <div className="md:flex-1">
            <Toggle
              checked={preferFav}
              onChange={setPreferFav}
              label={
                <span className="inline-flex items-center gap-1.5">
                  <Star size={14} className="text-gold" /> Favoriten-Versionen bevorzugen
                </span>
              }
              description="Ersetzt Versionen aus der Liste durch deine Lieblingsversionen."
            />
          </div>
          <div className="flex gap-2">
            {!text && (
              <Button variant="ghost" icon={<Sparkles size={16} />} onClick={() => setText(EXAMPLE)}>
                Beispiel
              </Button>
            )}
            <Button variant="primary" size="lg" icon={<Upload size={18} />} loading={busy} disabled={!parsed.length} onClick={doImport}>
              Importieren
            </Button>
          </div>
        </div>
      )}

      {progress && (
        <div className="space-y-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <motion.div className="h-full rounded-full bg-gradient-to-r from-gold to-gold-2" animate={{ width: `${Math.max(6, pct)}%` }} />
          </div>
          <div className="text-xs text-muted">Lade Karten von Scryfall … {pct} %</div>
        </div>
      )}

      {result && result.notFound.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-gold/8 p-4 ring-1 ring-gold/30">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-gold" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">
                Deck „{result.deck.name}“ erstellt – {result.notFound.length} {result.notFound.length === 1 ? 'Zeile wurde' : 'Zeilen wurden'} nicht gefunden
              </div>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-auto font-mono text-xs text-ink-2">
                {result.notFound.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">Tipp: Prüfe die Schreibweise (englischer Kartenname) – du kannst fehlende Karten im Deck über „Karten hinzufügen“ ergänzen.</p>
              <Button className="mt-3" variant="primary" iconRight={<ArrowRight size={16} />} onClick={() => navigate(`/decks/${result.deck.id}`)}>
                Deck öffnen
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  )
}
