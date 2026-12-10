/**
 * "Zufall" – random deck inspiration: a random commander (optionally within chosen colours)
 * with a random theme variant of its EDHREC average deck. Roll again with one click;
 * the last rolls stay in a small history strip.
 */
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Crown, Dices, Download, ExternalLink, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/controls'
import { CardImage } from '@/components/cards/CardImage'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { useAsync } from '@/hooks/useAsync'
import { edhrecSlug, getAverageDeckDetailed, getCommanderList, getCommanderPage, type EdhrecListCard } from '@/lib/edhrec'
import { imageById } from '@/lib/scryfall'
import { DeckImageList, PerRowSlider, formatDecks, useEdhrecDeckCreate, usePerRow } from './shared'
import { SignatureCards, ViewToggle, parseView, type DiscoverView } from './views'

const COLORS = ['W', 'U', 'B', 'R', 'G'] as const

interface Roll {
  c: EdhrecListCard
  variant?: string
  label: string
}

const pickOne = <T,>(l: T[]): T => l[Math.floor(Math.random() * l.length)]

async function rollDeck(colors: string[], avoid?: string): Promise<Roll> {
  const pool = (await getCommanderList(colors.length ? { colors } : { timeframe: 'year' })).filter((c) => c.name !== avoid && c.numDecks >= 50)
  if (!pool.length) throw new Error('Keine Commander in dieser Farbkombination gefunden')
  const c = pickOne(pool)
  // a random theme (weighted towards popular ones) – sometimes just the plain average deck
  try {
    const page = await getCommanderPage(c.name)
    const themes = (page.tags ?? []).filter((t) => t.count >= 30).slice(0, 12)
    if (themes.length && Math.random() < 0.75) {
      const t = pickOne(themes)
      return { c, variant: t.slug, label: t.value }
    }
  } catch {
    /* no page → plain average */
  }
  return { c, label: 'Durchschnittsdeck' }
}

export function RandomDecks() {
  const [colors, setColors] = useState<string[]>([])
  const [roll, setRoll] = useState<Roll | null>(null)
  const [history, setHistory] = useState<Roll[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string>()
  const [perRow, setPerRow] = usePerRow('random', 8)
  const [params, setParams] = useSearchParams()
  const view = parseView(params.get('view'), 'deck')
  const setView = (v: DiscoverView) => {
    const next = new URLSearchParams(params)
    if (v === 'deck') next.delete('view')
    else next.set('view', v)
    setParams(next, { replace: true })
  }

  const dice = async () => {
    setBusy(true)
    setErr(undefined)
    try {
      const r = await rollDeck(colors, roll?.c.name)
      setRoll(r)
      setHistory((h) => [r, ...h.filter((x) => x.c.name !== r.c.name)].slice(0, 8))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setBusy(false)
    }
  }
  // first roll on open
  useEffect(() => {
    void dice()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggle = (k: string) => setColors((cs) => (cs.includes(k) ? cs.filter((x) => x !== k) : [...cs, k]))

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3 md:p-4">
        <div className="mr-auto">
          <div className="text-sm font-semibold">Zufällige Deck-Inspiration</div>
          <div className="text-xs text-muted">Ein zufälliger Commander mit einem zufälligen Thema – würfeln, bis etwas zündet.</div>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Farben eingrenzen">
          {COLORS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={colors.includes(k)}
              title={colors.includes(k) ? 'Farbe entfernen' : 'Nur Commander mit genau diesen Farben'}
              onClick={() => toggle(k)}
              className={clsx('grid h-9 w-9 place-items-center rounded-full ring-1 transition', colors.includes(k) ? 'bg-gold/15 ring-gold' : 'opacity-50 ring-line hover:opacity-100')}
            >
              <ManaSymbol symbol={`{${k}}`} size={20} />
            </button>
          ))}
        </div>
        <ViewToggle value={view} onChange={setView} layoutId="random-view" />
        <Button variant="primary" icon={busy ? <Spinner className="h-4 w-4" /> : <Dices size={17} />} onClick={dice} disabled={busy}>
          Würfeln
        </Button>
      </div>

      {err && <p className="mb-4 rounded-xl bg-danger/10 p-3 text-sm text-[#ff8a87] ring-1 ring-danger/30">{err}</p>}

      {history.length > 1 && (
        <div className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" aria-label="Zuletzt gewürfelt">
          {history.map((h) => (
            <button
              key={h.c.name + h.variant}
              type="button"
              onClick={() => setRoll(h)}
              className={clsx('flex shrink-0 items-center gap-2 rounded-xl p-1.5 pr-3 text-left ring-1 transition', roll?.c.name === h.c.name ? 'bg-gold/10 ring-gold/40' : 'bg-surface-2 ring-line hover:ring-line-strong')}
            >
              {h.c.id ? <img src={imageById(h.c.id, 'art_crop')} alt="" className="h-9 w-12 rounded-lg object-cover" /> : <span className="h-9 w-12 rounded-lg bg-surface-3" />}
              <span className="max-w-[160px]">
                <span className="block truncate text-xs font-medium">{h.c.name}</span>
                <span className="block truncate text-[11px] text-muted">{h.label}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <AnimatePresence mode="wait">
        {roll ? (
          <motion.div key={roll.c.name + roll.variant} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <RolledDeck roll={roll} view={view} perRow={perRow} setPerRow={setPerRow} />
          </motion.div>
        ) : (
          !err && <div className="skeleton h-80 rounded-2xl" />
        )}
      </AnimatePresence>
    </div>
  )
}

function RolledDeck({ roll, view, perRow, setPerRow }: { roll: Roll; view: DiscoverView; perRow: number; setPerRow: (n: number) => void }) {
  const { c, variant, label } = roll
  const deck = useAsync(() => getAverageDeckDetailed(c.name, variant).catch(() => getAverageDeckDetailed(c.name)), [c.name, variant], view === 'deck')
  const { create, isBusy } = useEdhrecDeckCreate()
  const href = `/commander/${c.slug || edhrecSlug(c.name)}${variant ? `?v=${variant}` : ''}`
  return (
    <div className={clsx('flex flex-col gap-5', view !== 'img' && 'lg:flex-row')}>
      <div className={clsx('flex shrink-0 gap-4', view === 'img' ? 'flex-col items-center text-center sm:flex-row sm:items-start sm:text-left' : 'lg:w-56 lg:flex-col')}>
        <div className={view === 'img' ? 'w-64 max-w-full sm:w-80' : 'w-32 lg:w-full'}>
          <CardImage detail card={{ name: c.name, id: c.id, image: c.id ? imageById(c.id, 'normal') : undefined }} eager />
        </div>
        <div className="min-w-0 flex-1">
          <Link to={href} className="text-lg font-semibold leading-tight hover:text-gold-2">
            {c.name}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded-full bg-gold/10 px-2 py-0.5 font-medium text-gold-2 ring-1 ring-gold/30">{label}</span>
            <span className="text-muted">{formatDecks(c.numDecks)}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(c.name, variant, 'open')} onClick={() => create(c.name, variant, variant ? label : undefined, 'open')}>
              Übernehmen
            </Button>
            <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={isBusy(c.name, variant, 'print')} onClick={() => create(c.name, variant, variant ? label : undefined, 'print')}>
              Drucken
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs">
            <Link to={href} className="inline-flex items-center gap-1 text-gold hover:underline">
              <Crown size={12} /> Commander-Seite
            </Link>
            {deck.data && (
              <a href={deck.data.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-ink">
                EDHREC <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
      </div>
      {view === 'spot' && (
        <div className="min-w-0 flex-1">
          <SignatureCards name={c.name} variant={variant} n={12} cols={6} />
        </div>
      )}
      {view === 'deck' && (
        <div className="min-w-0 flex-1">
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="text-sm text-muted">{deck.data ? `${deck.data.total} Karten` : 'Lade Deckliste …'}</span>
            <PerRowSlider value={perRow} onChange={setPerRow} min={3} max={12} />
          </div>
          {deck.error ? (
            <p className="text-sm text-muted">Für diesen Commander gibt es keine Deckliste – einfach nochmal würfeln.</p>
          ) : !deck.data ? (
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0,1fr))` }}>
              {Array.from({ length: perRow * 2 }, (_, i) => (
                <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
              ))}
            </div>
          ) : (
            <DeckImageList groups={deck.data.groups} perRow={perRow} />
          )}
        </div>
      )}
    </div>
  )
}
