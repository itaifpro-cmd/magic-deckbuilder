/**
 * Modal dialogs for engine decisions that are not handled directly on the board
 * (targets, attackers and blockers are board interactions).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ArrowDown, ArrowUp, Check, Eye, RotateCcw, Shuffle } from 'lucide-react'
import type { CardId, Decision, DecisionAnswer, ManaColor } from '@/engine/types'
import { Button } from '@/components/ui/Button'
import { SearchInput } from '@/components/ui/controls'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { useCardHover } from '@/components/cards/CardPreview'
import { cardImageOf, cardName, defOf } from '../engineSafe'
import { useBoard } from '../board/context'

function Shell({ title, eyebrow, sub, sourceCardId, children, footer, wide }: { title: string; eyebrow?: string; sub?: ReactNode; sourceCardId?: CardId; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const { state } = useBoard()
  const img = sourceCardId ? cardImageOf(state, sourceCardId, 'normal') : undefined
  const hover = useCardHover(img && sourceCardId ? { name: cardName(state, sourceCardId), image: cardImageOf(state, sourceCardId, 'large') } : null)
  return (
    <motion.div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/55 backdrop-blur-[3px] md:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div
        role="dialog"
        aria-modal="true"
        initial={{ y: 30, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 20, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
        className={clsx('glass safe-bottom flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-white/10 shadow-2xl md:rounded-3xl', wide ? 'md:w-[min(920px,94vw)]' : 'md:w-[520px]')}
      >
        <div className="flex items-start gap-3 px-5 pb-3 pt-5">
          {img && <img {...hover} src={img} alt="" className="w-14 shrink-0 rounded-[4.75%/3.5%] ring-1 ring-black/50 md:w-16" />}
          <div className="min-w-0">
            {eyebrow && <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-gold-2">{eyebrow}</div>}
            <h2 className="text-lg font-semibold leading-tight">{title}</h2>
            {sub && <div className="mt-1 text-sm text-ink-2">{sub}</div>}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </motion.div>
    </motion.div>
  )
}

function PickCard({ id, selected, onClick, badge }: { id: CardId; selected?: boolean; onClick?: () => void; badge?: ReactNode }) {
  const { state } = useBoard()
  const img = cardImageOf(state, id, 'normal')
  const hover = useCardHover({ name: cardName(state, id), image: cardImageOf(state, id, 'large') })
  return (
    <button type="button" onClick={onClick} data-pick={id} aria-pressed={selected} className="mf-card group relative text-left">
      <div
        {...hover}
        className={clsx(
          'card-frame relative w-full overflow-hidden rounded-[4.75%/3.5%] ring-1 transition',
          selected ? 'ring-[3px] ring-gold-2 shadow-[0_0_24px_-2px_rgb(var(--acc-rgb)/.8)]' : 'ring-black/40 group-hover:-translate-y-0.5',
        )}
      >
        {img ? <img src={img} alt={cardName(state, id)} className="h-full w-full object-cover" draggable={false} /> : <div className="grid h-full place-items-center bg-surface-3 p-2 text-xs">{cardName(state, id)}</div>}
        {selected && (
          <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-gold text-on-gold">
            <Check size={14} />
          </span>
        )}
        {badge}
      </div>
      <div className="mt-1 truncate text-[11px] text-ink-2">{cardName(state, id)}</div>
    </button>
  )
}

function useAnswer(d: Decision) {
  const b = useBoard()
  return (answer: DecisionAnswer) => b.dispatch({ type: 'answer', playerId: b.meId, decisionId: d.id, answer })
}

function MulliganDialog({ d }: { d: Extract<Decision, { kind: 'mulligan' }> }) {
  const b = useBoard()
  const answer = useAnswer(d)
  const free = b.state.rules.freeFirstMulligan && d.mulligansTaken === 0
  const lands = b.me.hand.filter((id) => defOf(b.state, id)?.types.includes('Land')).length
  return (
    <Shell
      wide
      title="Deine Starthand"
      sub={
        <>
          {lands} Länder · {b.me.hand.length} Karten.{' '}
          {d.mulligansTaken === 0 ? (free ? 'Der erste Mulligan ist kostenlos.' : '') : `Bereits ${d.mulligansTaken}× gemischt – du legst gleich ${d.mulligansTaken - (b.state.rules.freeFirstMulligan ? 1 : 0)} Karte(n) unter die Bibliothek.`}
        </>
      }
      footer={
        <>
          <Button variant="secondary" icon={<Shuffle size={16} />} onClick={() => answer({ kind: 'mulligan', keep: false })}>
            Mulligan
          </Button>
          <Button variant="primary" icon={<Check size={16} />} onClick={() => answer({ kind: 'mulligan', keep: true })}>
            Behalten
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {b.me.hand.map((id, i) => (
          <motion.div key={id} initial={{ opacity: 0, y: 14, rotate: -4 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: i * 0.05 }}>
            <PickCard id={id} />
          </motion.div>
        ))}
      </div>
      {(lands < 2 || lands > 5) && <p className="mt-3 text-sm text-[#ffcf7a]">Tipp: {lands < 2 ? 'Sehr wenige Länder – ein Mulligan lohnt sich oft.' : 'Sehr viele Länder – überlege einen Mulligan.'}</p>}
    </Shell>
  )
}

const PURPOSE = {
  search: { heading: 'Karte suchen', button: 'Nehmen' },
  discard: { heading: 'Abwerfen', button: 'Abwerfen' },
  sacrifice: { heading: 'Opfern', button: 'Opfern' },
  dig: { heading: 'Karten anschauen', button: 'Nehmen' },
  putBack: { heading: 'Zurücklegen', button: 'Zurücklegen' },
  exile: { heading: 'Exilieren', button: 'Exilieren' },
  return: { heading: 'Zurückholen', button: 'Zurückholen' },
  destroy: { heading: 'Zerstören', button: 'Zerstören' },
  other: { heading: undefined, button: 'Auswählen' },
} as const satisfies Record<string, { heading?: string; button: string }>

function ChooseCardsDialog({ d, title, count }: { d: Decision & { cardIds?: CardId[] }; title?: string; count?: { min: number; max: number } }) {
  const b = useBoard()
  const answer = useAnswer(d)
  const ids = (d as { cardIds?: CardId[] }).cardIds ?? (d.kind === 'discard' || d.kind === 'mulliganBottom' ? b.me.hand : [])
  const min = count?.min ?? (d as { min?: number }).min ?? 0
  const max = count?.max ?? (d as { max?: number }).max ?? ids.length
  const [sel, setSel] = useState<CardId[]>([])
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    if (!q.trim()) return ids
    const s = q.toLowerCase()
    return ids.filter((id) => cardName(b.state, id).toLowerCase().includes(s) || defOf(b.state, id)?.typeLine.toLowerCase().includes(s))
  }, [ids, q, b.state])
  const toggle = (id: CardId) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : max === 1 ? [id] : s.length >= max ? s : [...s, id]))
  const purpose = (d as { purpose?: keyof typeof PURPOSE }).purpose
  const p = purpose ? PURPOSE[purpose] : undefined
  const label = d.kind === 'discard' ? 'Abwerfen' : d.kind === 'mulliganBottom' ? 'Unter die Bibliothek' : p?.button ?? 'Auswählen'
  // only shown, nothing to pick (revealed cards)
  const showOnly = max === 0
  return (
    <Shell
      wide
      eyebrow={d.kind === 'discard' ? 'Abwerfen' : p?.heading}
      title={title ?? d.prompt}
      sourceCardId={d.sourceCardId}
      sub={showOnly ? undefined : min === max ? `Wähle genau ${min}.` : `Wähle ${min > 0 ? `${min} bis ${max}` : `bis zu ${max}`}.`}
      footer={
        <>
          {!showOnly && <span className="mr-auto text-sm text-muted">{sel.length} gewählt</span>}
          <Button variant="primary" disabled={sel.length < min || sel.length > max} onClick={() => answer({ kind: 'cards', cardIds: sel })}>
            {showOnly ? 'OK' : sel.length === 0 && min === 0 ? 'Nichts wählen' : label}
          </Button>
        </>
      }
    >
      {ids.length > 10 && <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Suchen…" wrapperClassName="mb-3" />}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2.5 md:grid-cols-[repeat(auto-fill,minmax(118px,1fr))]">
        {shown.map((id) => (
          <PickCard key={id} id={id} selected={sel.includes(id)} onClick={showOnly ? undefined : () => toggle(id)} />
        ))}
      </div>
      {!ids.length && <div className="py-8 text-center text-sm text-muted">Keine passenden Karten.</div>}
    </Shell>
  )
}

function ScryDialog({ d }: { d: Extract<Decision, { kind: 'scry' }> }) {
  const answer = useAnswer(d)
  const [top, setTop] = useState<CardId[]>(d.cardIds)
  const [bottom, setBottom] = useState<CardId[]>([])
  const move = (id: CardId) => {
    if (top.includes(id)) {
      setTop(top.filter((x) => x !== id))
      setBottom([...bottom, id])
    } else {
      setBottom(bottom.filter((x) => x !== id))
      setTop([...top, id])
    }
  }
  const up = (id: CardId) => {
    const i = top.indexOf(id)
    if (i <= 0) return
    const n = [...top]
    ;[n[i - 1], n[i]] = [n[i], n[i - 1]]
    setTop(n)
  }
  return (
    <Shell
      wide
      title={d.prompt || 'Hellsicht'}
      sourceCardId={d.sourceCardId}
      sub="Tippe eine Karte an, um sie zwischen oben und unten zu verschieben."
      footer={
        <>
          <Button variant="ghost" icon={<RotateCcw size={15} />} onClick={() => { setTop(d.cardIds); setBottom([]) }}>Zurücksetzen</Button>
          <Button variant="primary" onClick={() => answer({ kind: 'scry', top, bottom })}>Fertig</Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { title: 'Oben auf die Bibliothek', icon: <ArrowUp size={14} />, list: top },
          { title: 'Unter die Bibliothek', icon: <ArrowDown size={14} />, list: bottom },
        ].map((col) => (
          <div key={col.title} className="rounded-2xl bg-white/[.03] p-3 ring-1 ring-line">
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink-2">{col.icon}{col.title}</div>
            <div className="grid min-h-[120px] grid-cols-3 gap-2">
              {col.list.map((id, i) => (
                <div key={id} className="relative">
                  <PickCard id={id} onClick={() => move(id)} badge={col.list === top ? <span className="absolute left-1 top-1 rounded bg-black/80 px-1 text-[10px] font-bold">{i + 1}</span> : undefined} />
                  {col.list === top && i > 0 && (
                    <button onClick={() => up(id)} className="absolute -left-1 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-surface-3 text-ink ring-1 ring-line" aria-label="Nach oben">
                      <ArrowUp size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Shell>
  )
}

function OrderDialog({ d }: { d: Extract<Decision, { kind: 'orderCards' }> }) {
  const answer = useAnswer(d)
  const [order, setOrder] = useState(d.cardIds)
  return (
    <Shell wide title={d.prompt} sourceCardId={d.sourceCardId} sub="Tippe Karten in der gewünschten Reihenfolge an (erste = oben)." footer={<Button variant="primary" onClick={() => answer({ kind: 'cards', cardIds: order })}>Fertig</Button>}>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-2.5">
        {order.map((id, i) => (
          <PickCard
            key={id}
            id={id}
            onClick={() => setOrder((o) => [id, ...o.filter((x) => x !== id)])}
            badge={<span className="absolute left-1 top-1 rounded bg-black/80 px-1.5 text-[11px] font-bold">{i + 1}</span>}
          />
        ))}
      </div>
    </Shell>
  )
}

function ItemThumb({ id }: { id: CardId }) {
  const { state } = useBoard()
  const img = cardImageOf(state, id, 'small')
  const hover = useCardHover({ name: cardName(state, id), image: cardImageOf(state, id, 'large') })
  return img ? <img {...hover} src={img} alt="" className="h-14 w-10 shrink-0 rounded-[4px] object-cover ring-1 ring-black/40" draggable={false} /> : null
}

/** Simultaneous triggers and the like: bring them into order with the arrows (first = top of the list). */
function OrderItemsDialog({ d }: { d: Extract<Decision, { kind: 'orderItems' }> }) {
  const answer = useAnswer(d)
  const { state } = useBoard()
  const [order, setOrder] = useState(() => d.items.map((_, i) => i))
  const move = (pos: number, by: number) =>
    setOrder((o) => {
      const to = pos + by
      if (to < 0 || to >= o.length) return o
      const next = [...o]
      ;[next[pos], next[to]] = [next[to], next[pos]]
      return next
    })
  return (
    <Shell
      wide
      title={d.prompt || 'Reihenfolge festlegen'}
      sourceCardId={d.sourceCardId}
      sub="Bring die Effekte mit den Pfeilen in die gewünschte Reihenfolge."
      footer={<Button variant="primary" onClick={() => answer({ kind: 'modes', indices: order })}>Fertig</Button>}
    >
      {d.firstLabel && <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{d.firstLabel}</div>}
      <div className="space-y-2">
        {order.map((idx, pos) => {
          const it = d.items[idx]
          return (
            <div key={idx} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-2.5 ring-1 ring-line">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-black/40 text-xs font-bold">{pos + 1}</span>
              {it.cardId && <ItemThumb id={it.cardId} />}
              <div className="min-w-0 flex-1 text-sm leading-snug">
                {it.cardId && <div className="truncate text-xs font-semibold text-ink-2">{cardName(state, it.cardId)}</div>}
                <div className="line-clamp-3">{it.label}</div>
              </div>
              <div className="flex shrink-0 flex-col gap-1">
                <button type="button" aria-label="Nach oben" disabled={pos === 0} onClick={() => move(pos, -1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30">
                  <ArrowUp size={16} />
                </button>
                <button type="button" aria-label="Nach unten" disabled={pos === order.length - 1} onClick={() => move(pos, 1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30">
                  <ArrowDown size={16} />
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {d.lastLabel && <div className="mt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{d.lastLabel}</div>}
    </Shell>
  )
}

function ModeDialog({ d }: { d: Extract<Decision, { kind: 'chooseMode' }> }) {
  const answer = useAnswer(d)
  const [sel, setSel] = useState<number[]>([])
  const single = d.max === 1
  return (
    <Shell
      title={d.prompt || 'Modus wählen'}
      sourceCardId={d.sourceCardId}
      sub={single ? 'Wähle einen Modus.' : `Wähle ${d.min === d.max ? d.min : `${d.min}–${d.max}`} Modi.`}
      footer={!single ? <Button variant="primary" disabled={sel.length < d.min} onClick={() => answer({ kind: 'modes', indices: sel })}>Bestätigen</Button> : undefined}
    >
      <div className="space-y-2">
        {d.options.map((o, i) => (
          <button
            key={i}
            onClick={() => (single ? answer({ kind: 'modes', indices: [i] }) : setSel((s) => (s.includes(i) ? s.filter((x) => x !== i) : s.length < d.max ? [...s, i] : s)))}
            className={clsx('w-full rounded-2xl p-3.5 text-left text-sm ring-1 transition', sel.includes(i) ? 'bg-gold/15 ring-gold/60' : 'bg-surface-2 ring-line hover:ring-line-strong')}
          >
            {o}
          </button>
        ))}
      </div>
    </Shell>
  )
}

function OptionDialog({ d }: { d: Extract<Decision, { kind: 'chooseOption' }> }) {
  const answer = useAnswer(d)
  return (
    <Shell title={d.prompt} sourceCardId={d.sourceCardId}>
      <div className="space-y-2">
        {d.options.map((o, i) => (
          <button key={i} onClick={() => answer({ kind: 'option', index: i })} className="w-full rounded-2xl bg-surface-2 p-3.5 text-left text-sm ring-1 ring-line hover:ring-gold/50">
            {o}
          </button>
        ))}
      </div>
    </Shell>
  )
}

function YesNoDialog({ d }: { d: Extract<Decision, { kind: 'yesNo' }> }) {
  const answer = useAnswer(d)
  return (
    <Shell
      title={d.prompt}
      sourceCardId={d.sourceCardId}
      footer={
        <>
          <Button variant="secondary" onClick={() => answer({ kind: 'yesNo', yes: false })}>{d.noLabel ?? 'Nein'}</Button>
          <Button variant="primary" onClick={() => answer({ kind: 'yesNo', yes: true })}>{d.yesLabel ?? 'Ja'}</Button>
        </>
      }
    >
      <span />
    </Shell>
  )
}

export function NumberPicker({ min, max, onConfirm, onCancel, title, sourceCardId, initial }: { min: number; max: number; onConfirm: (n: number) => void; onCancel?: () => void; title: string; sourceCardId?: CardId; initial?: number }) {
  const [v, setV] = useState(Math.max(min, Math.min(max, initial ?? min)))
  return (
    <Shell
      title={title}
      sourceCardId={sourceCardId}
      footer={
        <>
          {onCancel && <Button variant="ghost" onClick={onCancel}>Abbrechen</Button>}
          <Button variant="primary" onClick={() => onConfirm(v)}>X = {v}</Button>
        </>
      }
    >
      <div className="flex items-center justify-center gap-4 py-3">
        <button onClick={() => setV((x) => Math.max(min, x - 1))} className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-3 text-xl ring-1 ring-line">−</button>
        <span className="w-16 text-center text-4xl font-semibold tabular-nums">{v}</span>
        <button onClick={() => setV((x) => Math.min(max, x + 1))} className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-3 text-xl ring-1 ring-line">+</button>
      </div>
      <input type="range" min={min} max={max} value={v} onChange={(e) => setV(Number(e.target.value))} className="w-full accent-gold" />
    </Shell>
  )
}

function ColorDialog({ d }: { d: Extract<Decision, { kind: 'chooseColor' }> }) {
  const answer = useAnswer(d)
  const names: Record<ManaColor, string> = { W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün', C: 'Farblos' }
  return (
    <Shell title={d.prompt || 'Farbe wählen'} sourceCardId={d.sourceCardId}>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {d.options.map((c) => (
          <button key={c} onClick={() => answer({ kind: 'color', color: c })} className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface-2 p-3 ring-1 ring-line hover:ring-gold/50">
            <ManaSymbol symbol={`{${c}}`} size={32} />
            <span className="text-xs text-ink-2">{names[c]}</span>
          </button>
        ))}
      </div>
    </Shell>
  )
}

/** Cards a remote engine (Forge) offers that are not on the board: library searches, graveyards, exile. */
function remotePickIds(b: ReturnType<typeof useBoard>): CardId[] {
  const rp = b.remote ? b.state.remote?.prompt : null
  if (!rp) return []
  return rp.selectable
    .filter((x) => x.startsWith('card:'))
    .map((x) => x.slice(5))
    .filter((id) => {
      const z = b.state.cards[id]?.zone
      return z === 'library' || z === 'graveyard' || z === 'exile'
    })
}

function RemotePickDialog({ ids }: { ids: CardId[] }) {
  const b = useBoard()
  const rp = b.state.remote!.prompt!
  const lines = rp.message.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    if (!q.trim()) return ids
    const s = q.toLowerCase()
    return ids.filter((id) => cardName(b.state, id).toLowerCase().includes(s) || defOf(b.state, id)?.typeLine.toLowerCase().includes(s))
  }, [ids, q, b.state])
  return (
    <Shell
      wide
      eyebrow="Karte wählen"
      title={lines[lines.length - 1] ?? 'Karte wählen'}
      sub={lines.length > 1 ? lines.slice(0, -1).join(' · ') : undefined}
      sourceCardId={rp.cardId}
      footer={
        <>
          {rp.cancel.enabled && (
            <Button variant="secondary" onClick={rp.cancel.endsTurn ? b.remote!.endTurn : b.remote!.cancel}>
              {rp.cancel.label || 'Abbrechen'}
            </Button>
          )}
          {rp.ok.enabled && (
            <Button variant="primary" icon={<Check size={16} />} onClick={b.remote!.ok}>
              {rp.ok.label || 'OK'}
            </Button>
          )}
        </>
      }
    >
      {ids.length > 10 && <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Suchen…" wrapperClassName="mb-3" />}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2.5 md:grid-cols-[repeat(auto-fill,minmax(118px,1fr))]">
        {shown.map((id) => (
          <PickCard key={id} id={id} selected={rp.highlighted.includes(`card:${id}`)} onClick={() => b.remote!.select({ kind: 'card', id })} />
        ))}
      </div>
    </Shell>
  )
}

export function DecisionLayer() {
  const b = useBoard()
  const d = b.myDecision
  const [hidden, setHidden] = useState(false)
  useEffect(() => setHidden(false), [d?.id])
  let content: ReactNode = null
  if (d && !hidden) {
    switch (d.kind) {
      case 'mulligan':
        content = <MulliganDialog d={d} />
        break
      case 'mulliganBottom':
        content = <ChooseCardsDialog d={d} title={`Lege ${d.count} Karte${d.count > 1 ? 'n' : ''} unter deine Bibliothek`} count={{ min: d.count, max: d.count }} />
        break
      case 'discard':
        content = <ChooseCardsDialog d={d} title={d.prompt || `Wirf ${d.count} Karte${d.count > 1 ? 'n' : ''} ab`} count={{ min: d.count, max: d.count }} />
        break
      case 'chooseCards':
        content = <ChooseCardsDialog d={d} />
        break
      case 'scry':
        content = <ScryDialog d={d} />
        break
      case 'orderCards':
        content = <OrderDialog d={d} />
        break
      case 'orderItems':
        content = <OrderItemsDialog d={d} />
        break
      case 'chooseMode':
        content = <ModeDialog d={d} />
        break
      case 'chooseOption':
        content = <OptionDialog d={d} />
        break
      case 'yesNo':
        content = <YesNoDialog d={d} />
        break
      case 'chooseNumber':
        content = <NumberPicker title={d.prompt || 'Zahl wählen'} min={d.min} max={d.max} sourceCardId={d.sourceCardId} onConfirm={(value) => b.dispatch({ type: 'answer', playerId: b.meId, decisionId: d.id, answer: { kind: 'number', value } })} />
        break
      case 'chooseColor':
        content = <ColorDialog d={d} />
        break
      default:
        content = null
    }
  }
  const remotePicks = !d && !hidden ? remotePickIds(b) : []
  if (remotePicks.length) content = <RemotePickDialog ids={remotePicks} />
  const peekable = d && d.kind !== 'priority' && d.kind !== 'chooseTargets' && d.kind !== 'declareAttackers' && d.kind !== 'declareBlockers'
  return (
    <>
      <AnimatePresence>{content && <motion.div key={d?.id ?? 'remote-pick'}>{content}</motion.div>}</AnimatePresence>
      {peekable && (
        <button
          onClick={() => setHidden((h) => !h)}
          className="glass fixed right-3 top-[calc(env(safe-area-inset-top)+10px)] z-[86] flex h-9 items-center gap-1.5 rounded-full border border-white/10 px-3.5 text-xs font-medium text-ink shadow-xl"
        >
          <Eye size={14} /> {hidden ? 'Entscheidung öffnen' : 'Brett ansehen'}
        </button>
      )}
      <AnimatePresence>
        {b.xPrompt && (
          <NumberPicker
            key="x"
            title="Wert für X wählen"
            min={0}
            max={b.xPrompt.max}
            initial={Math.min(b.xPrompt.max, 3)}
            sourceCardId={b.xPrompt.cardId}
            onConfirm={(n) => b.resolveX(n)}
            onCancel={() => b.resolveX(null)}
          />
        )}
      </AnimatePresence>
    </>
  )
}
