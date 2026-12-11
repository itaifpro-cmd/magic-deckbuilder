import { useMemo } from 'react'
import { DeckCardImg } from '@/components/deck/DeckCardImg'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Sparkles } from 'lucide-react'
import news from '@/data/news.json'
import { COLORS } from '@/lib/scryfall'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { colorHex } from '@/components/cards/ColorPips'
import { useSettings } from '@/store/settings'
import { deckPrice, type Deck } from '@/store/decks'
import { price, primaryType, TYPE_ORDER } from './grouping'
import { Link } from 'react-router'
import { cardStatusOf } from '@/lib/cardStatus'
import { formatMoney } from '@/pages/decks/DeckEditor'
import { bracketInfo, rangeLabel, useDeckBracket } from '@/lib/bracket'

const GC = new Set<string>((news as { banlist?: { gameChangers?: string[] } }).banlist?.gameChangers ?? [])

export function gameChangers(deck: Deck) {
  return [...deck.commanders, ...deck.cards].filter((c, i, arr) => (c.gameChanger || GC.has(c.name) || cardStatusOf(c.name, undefined, c) === 'gc') && arr.findIndex((x) => x.name === c.name) === i)
}

export function DeckStats({ deck }: { deck: Deck }) {
  const currency = useSettings((s) => s.currency)
  const all = useMemo(() => [...deck.commanders, ...deck.cards], [deck])
  const stats = useMemo(() => {
    const curve = new Array(8).fill(0) as number[]
    const types: Record<string, number> = {}
    const pips: Record<string, number> = {}
    const sources: Record<string, number> = {}
    let lands = 0
    let mvSum = 0
    let mvN = 0
    for (const c of all) {
      const t = primaryType(c.typeLine)
      types[t] = (types[t] ?? 0) + c.qty
      if (t === 'Länder') {
        lands += c.qty
        for (const col of c.colorIdentity) sources[col] = (sources[col] ?? 0) + c.qty
        continue
      }
      curve[Math.min(7, Math.floor(c.cmc))] += c.qty
      mvSum += c.cmc * c.qty
      mvN += c.qty
      for (const m of (c.manaCost ?? '').match(/\{[^}]+\}/g) ?? []) for (const col of COLORS) if (m.includes(col)) pips[col] = (pips[col] ?? 0) + c.qty
    }
    return { curve, types, pips, sources, lands, avg: mvN ? mvSum / mvN : 0 }
  }, [all])
  const maxCurve = Math.max(1, ...stats.curve)
  const gc = gameChangers(deck)
  const { estimate, target } = useDeckBracket(deck)
  const brName = estimate.range.map((n) => bracketInfo(n).name).filter((n, i, a) => a.indexOf(n) === i).join(' / ')
  const top = [...all].sort((a, b) => price(b, currency) - price(a, currency)).slice(0, 6)
  const pipTotal = Object.values(stats.pips).reduce((a, b) => a + b, 0) || 1
  const landAdvice = stats.lands < 33 ? 'eher wenig – üblich sind 35–38 (mit viel Ramp ca. 33)' : stats.lands > 40 ? 'eher viel – prüfe, ob du Länder gegen Spells tauschen willst' : 'im üblichen Bereich'

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Karten', String(all.reduce((s, c) => s + c.qty, 0))],
          ['Ø Manawert', stats.avg.toFixed(2).replace('.', ',')],
          ['Länder', String(stats.lands)],
          ['Preis', formatMoney(deckPrice(deck, currency), currency)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            <div className="text-xs text-muted">{k}</div>
            <div className="text-lg font-semibold tabular-nums">{v}</div>
          </div>
        ))}
      </div>

      <section>
        <h4 className="mb-2 text-sm font-semibold">Manakurve <span className="font-normal text-muted">(ohne Länder)</span></h4>
        <div className="flex h-36 items-end gap-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
          {stats.curve.map((n, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs tabular-nums text-ink-2">{n || ''}</span>
              <motion.div className="w-full rounded-t-md bg-gradient-to-t from-gold-deep to-gold-2" initial={{ height: 0 }} animate={{ height: n ? Math.max(4, (n / maxCurve) * 88) : 0 }} transition={{ duration: 0.4, delay: i * 0.03 }} />
              <span className="text-[11px] text-muted">{i === 7 ? '7+' : i}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="mb-2 text-sm font-semibold">Farben: Symbole vs. Länderquellen</h4>
          <div className="space-y-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            {COLORS.filter((c) => stats.pips[c] || stats.sources[c]).map((c) => (
              <div key={c} className="flex items-center gap-2 text-xs">
                <ManaSymbol symbol={`{${c}}`} size={16} />
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/30">
                  <div className="h-full rounded-full" style={{ width: `${((stats.pips[c] ?? 0) / pipTotal) * 100}%`, background: colorHex(c) }} />
                </div>
                <span className="w-24 text-right tabular-nums text-muted">
                  {stats.pips[c] ?? 0} Symb. · {stats.sources[c] ?? 0} Ld.
                </span>
              </div>
            ))}
            {!Object.keys(stats.pips).length && <div className="text-xs text-muted">Keine farbigen Kosten.</div>}
          </div>
          <p className="mt-2 text-xs text-muted">Länder: {stats.lands} – {landAdvice}.</p>
        </div>
        <div>
          <h4 className="mb-2 text-sm font-semibold">Kartentypen</h4>
          <div className="space-y-1.5 rounded-xl bg-surface-2 p-3 ring-1 ring-line">
            {TYPE_ORDER.filter((t) => stats.types[t]).map((t) => (
              <div key={t} className="flex items-center gap-2 text-xs">
                <span className="w-28 text-ink-2">{t}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/30">
                  <div className="h-full rounded-full bg-info/70" style={{ width: `${(stats.types[t] / Math.max(1, all.reduce((s, c) => s + c.qty, 0))) * 100}%` }} />
                </div>
                <span className="w-6 text-right tabular-nums">{stats.types[t]}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-xl bg-surface-2 p-4 ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-12 min-w-12 place-items-center rounded-xl bg-gold/15 px-1.5 text-lg font-bold text-gold-2 ring-1 ring-gold/30">{rangeLabel(estimate)}</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">
              Geschätztes Commander-Bracket: {brName}
              {target && <span className="ml-2 font-normal text-muted">· Ziel: Bracket {target}</span>}
            </div>
            <div className="text-xs text-muted">
              {estimate.reasons.map((r) => r.title).join(' · ')}. Geprüft werden Game Changer, Massen-Landzerstörung, Extra-Züge und die häufigsten 2-Karten-Combos.{' '}
              <Link to="/gamechangers" className="text-gold hover:underline">Alle Game Changer</Link>
            </div>
          </div>
        </div>
        {gc.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {gc.map((c) => (
              <div key={c.id} className="w-16" title={c.name}>
                <DeckCardImg card={c} alt={c.name} className="card-frame w-full rounded-[4.75%/3.5%]" />
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Sparkles size={14} className="text-gold" /> Teuerste Karten</h4>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {top.map((c) => (
            <div key={c.id} className="text-center">
              <DeckCardImg card={c} alt={c.name} className="card-frame w-full rounded-[4.75%/3.5%]" />
              <div className={clsx('mt-1 text-xs tabular-nums')}>{formatMoney(price(c, currency), currency)}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
