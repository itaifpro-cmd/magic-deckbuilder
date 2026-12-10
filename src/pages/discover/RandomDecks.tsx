/**
 * "Zufall" – random deck inspiration as a list: several random commanders (optionally within
 * chosen colours), each with a random theme variant of its EDHREC average deck. "Neu würfeln"
 * replaces the list, "Mehr würfeln" appends more. All three discover views work here.
 */
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { Dices, Plus } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/controls'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { edhrecSlug, getCommanderList, getCommanderPage, type EdhrecListCard } from '@/lib/edhrec'
import { ListCardTile, PerRowSlider, formatDecks, usePerRow } from './shared'
import { CommanderDeckRow, CommanderSpotlight, SpotlightGrid, ViewToggle, parseView, type DiscoverView } from './views'

const COLORS = ['W', 'U', 'B', 'R', 'G'] as const
const BATCH = 6

interface Roll {
  c: EdhrecListCard
  variant?: string
  label: string
}

/** Fisher–Yates on a copy, first n. */
function sample<T>(list: T[], n: number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, n)
}

/** A random theme (weighted towards popular ones) – sometimes just the plain average deck. */
async function withTheme(c: EdhrecListCard): Promise<Roll> {
  try {
    const page = await getCommanderPage(c.name)
    const themes = (page.tags ?? []).filter((t) => t.count >= 30).slice(0, 12)
    if (themes.length && Math.random() < 0.75) {
      const t = themes[Math.floor(Math.random() * themes.length)]
      return { c, variant: t.slug, label: t.value }
    }
  } catch {
    /* no page → plain average */
  }
  return { c, label: 'Durchschnittsdeck' }
}

async function rollDecks(colors: string[], n: number, avoid: Set<string>): Promise<Roll[]> {
  const pool = (await getCommanderList(colors.length ? { colors } : { timeframe: 'year' })).filter((c) => !avoid.has(c.name) && c.numDecks >= 50)
  if (!pool.length) throw new Error(avoid.size ? 'Keine weiteren Commander in dieser Farbkombination' : 'Keine Commander in dieser Farbkombination gefunden')
  return Promise.all(sample(pool, n).map(withTheme))
}

export function RandomDecks() {
  const navigate = useNavigate()
  const [colors, setColors] = useState<string[]>([])
  const [rolls, setRolls] = useState<Roll[]>([])
  const [busy, setBusy] = useState<'new' | 'more' | null>(null)
  const [err, setErr] = useState<string>()
  const [perRow, setPerRow] = usePerRow('random', 10)
  const [imgPerRow, setImgPerRow] = usePerRow('random-img', 6)
  const [params, setParams] = useSearchParams()
  const view = parseView(params.get('view'), 'deck')
  const setView = (v: DiscoverView) => {
    const next = new URLSearchParams(params)
    if (v === 'deck') next.delete('view')
    else next.set('view', v)
    setParams(next, { replace: true })
  }
  const narrow = typeof window !== 'undefined' && window.innerWidth < 768
  const run = useRef(0)

  const dice = async (mode: 'new' | 'more') => {
    const id = ++run.current
    setBusy(mode)
    setErr(undefined)
    try {
      const avoid = new Set(mode === 'more' ? rolls.map((r) => r.c.name) : [])
      const next = await rollDecks(colors, BATCH, avoid)
      if (id !== run.current) return
      setRolls((r) => (mode === 'more' ? [...r, ...next] : next))
    } catch (e) {
      if (id === run.current) setErr(e instanceof Error ? e.message : 'Fehler')
    } finally {
      if (id === run.current) setBusy(null)
    }
  }
  // first roll on open and whenever the colours change
  useEffect(() => {
    void dice('new')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors.join('')])

  const toggle = (k: string) => setColors((cs) => (cs.includes(k) ? cs.filter((x) => x !== k) : [...cs, k]))
  const href = (r: Roll) => `/commander/${r.c.slug || edhrecSlug(r.c.name)}${r.variant ? `?v=${r.variant}` : ''}`
  const themeChip = (r: Roll) => <span className="inline-flex rounded-full bg-gold/10 px-2 py-0.5 text-xs font-medium text-gold-2 ring-1 ring-gold/30">{r.label}</span>

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3 md:p-4">
        <div className="mr-auto">
          <div className="text-sm font-semibold">Zufällige Deck-Inspiration</div>
          <div className="text-xs text-muted">Zufällige Commander mit je einem zufälligen Thema – neu würfeln oder weitere dazuwürfeln, bis etwas zündet.</div>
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
        {view === 'deck' && <PerRowSlider value={perRow} onChange={setPerRow} min={6} max={16} />}
        {view === 'img' && <PerRowSlider value={imgPerRow} onChange={setImgPerRow} min={2} max={10} />}
        <Button variant="primary" icon={busy === 'new' ? <Spinner className="h-4 w-4" /> : <Dices size={17} />} onClick={() => dice('new')} disabled={!!busy}>
          Neu würfeln
        </Button>
      </div>

      {err && <p className="mb-4 rounded-xl bg-danger/10 p-3 text-sm text-[#ff8a87] ring-1 ring-danger/30">{err}</p>}

      {!rolls.length ? (
        !err && (
          <div className="space-y-4">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="skeleton h-56 rounded-2xl" />
            ))}
          </div>
        )
      ) : (
        <motion.div key={rolls[0]?.c.name} initial={{ opacity: 0.4 }} animate={{ opacity: busy === 'new' ? 0.5 : 1 }} transition={{ duration: 0.2 }}>
          {view === 'img' ? (
            <div className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(${narrow ? Math.min(imgPerRow, 3) : imgPerRow}, minmax(0,1fr))` }}>
              {rolls.map((r, i) => (
                <ListCardTile key={r.c.name} card={r.c} index={i} onClick={() => navigate(href(r))} stat={formatDecks(r.c.numDecks)} sub={themeChip(r)} />
              ))}
            </div>
          ) : view === 'spot' ? (
            <SpotlightGrid>
              {rolls.map((r, i) => (
                <CommanderSpotlight key={r.c.name} c={{ ...r.c, rank: undefined }} variant={r.variant} variantLabel={r.variant ? r.label : undefined} index={i} badge={<Dices size={15} />} extra={themeChip(r)} />
              ))}
            </SpotlightGrid>
          ) : (
            <div className="space-y-4">
              {rolls.map((r) => (
                <CommanderDeckRow key={r.c.name} c={{ ...r.c, rank: undefined }} perRow={narrow ? Math.min(perRow, 6) : perRow} variant={r.variant} variantLabel={r.variant ? r.label : undefined} extra={themeChip(r)} />
              ))}
            </div>
          )}
          <div className="mt-6 flex justify-center">
            <Button icon={busy === 'more' ? <Spinner className="h-4 w-4" /> : <Plus size={16} />} onClick={() => dice('more')} disabled={!!busy}>
              {BATCH} weitere würfeln
            </Button>
          </div>
        </motion.div>
      )}
    </div>
  )
}
