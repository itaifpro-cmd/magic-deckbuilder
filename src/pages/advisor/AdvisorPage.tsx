/**
 * /advisor – KI-Deckberater. Tile wizard (play style, priorities, aesthetics/franchise, colours,
 * budget & bracket; optional free text on every step) → local recommender (always works),
 * then optionally "Mit Claude verfeinern" (user's own API key) or "In Claude öffnen" (claude.ai).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { ArrowLeft, ArrowRight, Bot, Check, ClipboardCopy, Download, ExternalLink, KeyRound, Printer, RotateCcw, Sparkles, Square, Wand2 } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Chip, Segmented, Spinner, Toggle } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { toast } from '@/components/ui/toast'
import { CardImage, cardLikeFromScryfall } from '@/components/cards/CardImage'
import { CardTile } from '@/components/cards/CardTile'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ManaSymbol } from '@/components/cards/ManaCost'
import { FranchisePicker } from '@/components/search/FilterPanel'
import { useAsync } from '@/hooks/useAsync'
import { useDecks } from '@/store/decks'
import { EDHREC_BRACKETS, edhrecSlug } from '@/lib/edhrec'
import { getCardsByNames, type Color, type ScryfallCard } from '@/lib/scryfall'
import { getFranchise } from '@/lib/franchises'
import { ArtScope } from '@/components/cards/artDisplay'
import { AiError, askClaude, claudeAiUrl, parseJsonAnswer, useAiSettings, AI_MODELS } from '@/lib/ai'
import {
  BUDGETS, PLAY_STYLES, PRIORITIES, TRIBES, describeAnswers, emptyAnswers, recommendCommanders, type AdvisorAnswers, type Recommendation,
} from '@/lib/recommend'
import { useEdhrecDeckCreate, formatDecks } from '@/pages/discover/shared'

const STORE = 'mf-advisor'
const STEPS = [
  { id: 'style', label: 'Spielstil' },
  { id: 'prio', label: 'Prioritäten' },
  { id: 'look', label: 'Ästhetik' },
  { id: 'colors', label: 'Farben' },
  { id: 'power', label: 'Budget & Power' },
] as const

function loadAnswers(): AdvisorAnswers {
  try {
    return { ...emptyAnswers(), ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }
  } catch {
    return emptyAnswers()
  }
}

export default function AdvisorPage() {
  const [a, setA] = useState<AdvisorAnswers>(loadAnswers)
  const [step, setStep] = useState(0)
  const [done, setDone] = useState(false)
  const patch = (p: Partial<AdvisorAnswers>) => setA((x) => ({ ...x, ...p }))
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(a))
    } catch {
      /* ignore */
    }
  }, [a])
  const next = () => (step < STEPS.length - 1 ? setStep(step + 1) : setDone(true))

  return (
    <Page>
      <PageTitle
        eyebrow={
          <span className="flex items-center gap-1.5">
            <Wand2 size={15} /> KI-Deckberater
          </span>
        }
        title={done ? 'Deine Commander-Vorschläge' : 'Welcher Commander passt zu dir?'}
        subtitle={done ? 'Lokal berechnet aus EDHREC-Daten – auf Wunsch von Claude verfeinert.' : 'Fünf kurze Fragen, alles optional. Tippe an, was dir gefällt – oder schreib frei dazu.'}
        action={
          done ? (
            <div className="flex items-center gap-2">
              <ArtModeMenu align="right" />
              <Button variant="secondary" icon={<RotateCcw size={16} />} onClick={() => (setDone(false), setStep(0))}>
                Antworten ändern
              </Button>
            </div>
          ) : undefined
        }
      />
      {done ? (
        <Results a={a} />
      ) : (
        <div className="mx-auto max-w-4xl">
          <Stepper step={step} onStep={setStep} />
          <AnimatePresence mode="wait">
            <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
              {step === 0 && <StyleStep a={a} patch={patch} />}
              {step === 1 && <PrioStep a={a} patch={patch} />}
              {step === 2 && <LookStep a={a} patch={patch} />}
              {step === 3 && <ColorStep a={a} patch={patch} />}
              {step === 4 && <PowerStep a={a} patch={patch} />}
              <Notes id={STEPS[step].id} a={a} patch={patch} />
            </motion.div>
          </AnimatePresence>
          <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+72px)] z-10 mt-6 flex items-center gap-2 rounded-2xl border border-line bg-bg/90 p-2 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
            <Button variant="ghost" icon={<ArrowLeft size={16} />} disabled={step === 0} onClick={() => setStep(step - 1)}>
              Zurück
            </Button>
            <button type="button" onClick={() => setDone(true)} className="ml-auto text-sm text-muted hover:text-ink">
              Direkt zum Ergebnis
            </button>
            <Button variant="primary" iconRight={step === STEPS.length - 1 ? <Sparkles size={16} /> : <ArrowRight size={16} />} onClick={next}>
              {step === STEPS.length - 1 ? 'Vorschläge zeigen' : 'Weiter'}
            </Button>
          </div>
        </div>
      )}
    </Page>
  )
}

function Stepper({ step, onStep }: { step: number; onStep: (i: number) => void }) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex gap-1.5">
        {STEPS.map((s, i) => (
          <button key={s.id} type="button" onClick={() => onStep(i)} className="group flex-1" aria-label={s.label}>
            <div className={clsx('h-1.5 rounded-full transition', i <= step ? 'bg-gold' : 'bg-surface-3 group-hover:bg-line-strong')} />
            <div className={clsx('mt-1.5 hidden text-left text-xs sm:block', i === step ? 'font-medium text-ink' : 'text-muted')}>{s.label}</div>
          </button>
        ))}
      </div>
      <div className="text-xs text-muted sm:hidden">
        Schritt {step + 1} von {STEPS.length} · {STEPS[step].label}
      </div>
    </div>
  )
}

function Tile({ active, onClick, title, desc, icon }: { active: boolean; onClick: () => void; title: ReactNode; desc?: ReactNode; icon?: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={clsx(
        'relative flex min-h-[76px] flex-col items-start justify-center gap-0.5 rounded-2xl border p-3.5 text-left transition active:scale-[0.98]',
        active ? 'border-gold/60 bg-gold/10 shadow-[0_0_0_1px_rgb(var(--acc-rgb)/.25)]' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
      )}
    >
      <span className="flex items-center gap-2 text-[15px] font-medium">
        {icon}
        {title}
      </span>
      {desc && <span className="text-xs leading-snug text-muted">{desc}</span>}
      {active && (
        <span className="absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-gold text-on-gold">
          <Check size={13} strokeWidth={3} />
        </span>
      )}
    </button>
  )
}

const toggle = (list: string[], v: string, max = 99) => (list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? [...list.slice(1), v] : [...list, v])

type StepProps = { a: AdvisorAnswers; patch: (p: Partial<AdvisorAnswers>) => void }

function StepHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
    </div>
  )
}

function StyleStep({ a, patch }: StepProps) {
  return (
    <div>
      <StepHead title="Wie spielst du am liebsten?" hint="Mehrfachauswahl möglich." />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {PLAY_STYLES.map((s) => (
          <Tile key={s.id} active={a.styles.includes(s.id)} onClick={() => patch({ styles: toggle(a.styles, s.id) })} title={s.label} desc={s.desc} />
        ))}
      </div>
      {a.styles.includes('tribal') && (
        <div className="mt-4">
          <div className="mb-2 text-sm font-medium">Welcher Kreaturentyp?</div>
          <div className="flex flex-wrap gap-1.5">
            {TRIBES.map((t) => (
              <Chip key={t.id} active={a.tribe === t.id} onClick={() => patch({ tribe: a.tribe === t.id ? undefined : t.id })}>
                {t.label}
              </Chip>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function PrioStep({ a, patch }: StepProps) {
  return (
    <div>
      <StepHead title="Was ist dir wichtig?" hint="Bis zu drei." />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {PRIORITIES.map((p) => (
          <Tile key={p.id} active={a.priorities.includes(p.id)} onClick={() => patch({ priorities: toggle(a.priorities, p.id, 3) })} title={p.label} desc={p.desc} />
        ))}
      </div>
    </div>
  )
}

function LookStep({ a, patch }: StepProps) {
  const f = a.franchise ? getFranchise(a.franchise) : undefined
  return (
    <div>
      <StepHead title="Welche Welt soll es sein?" hint="Wähle ein Franchise für Look & Story – oder lass es offen." />
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <Tile active={!a.franchise} onClick={() => patch({ franchise: '' })} title="Egal" desc="Alle Commander" />
        {f && <Tile active title={f.name} desc={f.kind === 'universes-beyond' ? 'Universes Beyond' : 'Magic-Welt'} onClick={() => patch({ franchise: '' })} />}
      </div>
      <div className="rounded-2xl border border-line bg-surface p-3">
        <FranchisePicker fill columns={3} value={a.franchise} onChange={(v) => patch({ franchise: v })} />
      </div>
    </div>
  )
}

function ColorStep({ a, patch }: StepProps) {
  const set = (c: Color) => {
    const colors = a.colors.includes(c) ? a.colors.filter((x) => x !== c) : [...a.colors, c]
    patch({ colors, colorMode: colors.length ? (a.colorMode === 'any' ? 'atMost' : a.colorMode) : 'any' })
  }
  return (
    <div>
      <StepHead title="Welche Farben?" hint="Leer lassen = alle Farben sind okay." />
      <div className="mb-5 flex flex-wrap gap-3">
        {(['W', 'U', 'B', 'R', 'G'] as Color[]).map((c) => (
          <button key={c} type="button" onClick={() => set(c)} aria-pressed={a.colors.includes(c)} className={clsx('grid h-16 w-16 place-items-center rounded-2xl border transition', a.colors.includes(c) ? 'border-gold/60 bg-gold/10' : 'border-line bg-surface opacity-70 hover:opacity-100')}>
            <ManaSymbol symbol={`{${c}}`} size={38} />
          </button>
        ))}
      </div>
      <Segmented<AdvisorAnswers['colorMode']>
        value={a.colorMode}
        onChange={(v) => patch({ colorMode: v })}
        layoutId="adv-colormode"
        options={[
          { value: 'any', label: 'Egal' },
          { value: 'atMost', label: 'Höchstens diese' },
          { value: 'exact', label: 'Genau diese' },
        ]}
      />
    </div>
  )
}

function PowerStep({ a, patch }: StepProps) {
  const decks = useDecks((s) => s.decks)
  return (
    <div>
      <StepHead title="Budget & Spielstärke" />
      <div className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {BUDGETS.map((b) => (
          <Tile key={b.id} active={a.budget === b.id} onClick={() => patch({ budget: b.id })} title={b.label} desc={b.desc} />
        ))}
      </div>
      <div className="mb-2 text-sm font-medium">Bracket (Spielstärke)</div>
      <div className="mb-6 flex flex-wrap gap-1.5">
        <Chip active={!a.bracket} onClick={() => patch({ bracket: '' })}>
          Egal
        </Chip>
        {EDHREC_BRACKETS.map((b) => (
          <Chip key={b.value} active={a.bracket === b.value} onClick={() => patch({ bracket: b.value })} title={b.hint}>
            {b.n} · {b.label}
          </Chip>
        ))}
      </div>
      {decks.length > 0 && <Toggle checked={a.useDecks} onChange={(v) => patch({ useDecks: v })} label="Meine gespeicherten Decks berücksichtigen" description={`${decks.length} Deck(s) – bereits gebaute Commander werden nicht nochmal vorgeschlagen.`} />}
    </div>
  )
}

function Notes({ id, a, patch }: StepProps & { id: string }) {
  const [open, setOpen] = useState(!!a.notes[id])
  return (
    <div className="mt-5">
      {open ? (
        <textarea
          autoFocus
          value={a.notes[id] ?? ''}
          onChange={(e) => patch({ notes: { ...a.notes, [id]: e.target.value } })}
          rows={2}
          placeholder="Optional: erzähl mehr – z. B. „Ich mag Drachen und will meine Gegner nicht nerven“"
          className="w-full resize-y rounded-xl bg-surface-2 px-3.5 py-2.5 text-[15px] outline-none ring-1 ring-line transition placeholder:text-muted focus:ring-gold/50"
        />
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-sm text-gold hover:underline">
          + Eigene Worte hinzufügen (optional)
        </button>
      )}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ results

function Results({ a }: { a: AdvisorAnswers }) {
  const decks = useDecks((s) => s.decks)
  const own = a.useDecks ? decks.flatMap((d) => d.commanders.map((c) => c.name)) : []
  const [stepMsg, setStepMsg] = useState('Analysiere …')
  const rec = useAsync(() => recommendCommanders(a, own, setStepMsg), [JSON.stringify(a)])
  const summary = describeAnswers(a)

  return (
    <ArtScope franchise={a.franchise ? getFranchise(a.franchise) : null}>
    <div className="space-y-10">
      {summary.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {summary.map((s) => (
            <span key={s} className="rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2 ring-1 ring-line">
              {s}
            </span>
          ))}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-center gap-2">
          <Sparkles size={18} className="text-gold" />
          <h2 className="text-lg font-semibold">Lokale Empfehlung</h2>
          <span className="text-xs text-muted">sofort, ohne Konto – aus EDHREC-Daten</span>
        </div>
        {rec.error ? (
          <ErrorState error={rec.error} onRetry={rec.reload} />
        ) : rec.loading || !rec.data ? (
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-6 text-sm text-muted">
            <Spinner className="h-4 w-4" /> {stepMsg}
          </div>
        ) : rec.data.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong p-8 text-center text-sm text-muted">Keine passenden Commander gefunden – lockere die Farben oder das Franchise.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rec.data.slice(0, 9).map((r, i) => (
              <RecCard key={r.card.id} r={r} index={i} />
            ))}
          </div>
        )}
      </section>

      <ClaudePanel a={a} candidates={rec.data ?? []} />
    </div>
    </ArtScope>
  )
}

function RecCard({ r, index }: { r: Recommendation; index: number }) {
  const navigate = useNavigate()
  const { create, isBusy } = useEdhrecDeckCreate()
  const slug = edhrecSlug(r.card.name)
  const href = `/commander/${slug}${r.variant ? `?v=${r.variant}` : ''}`
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.04 }} className="flex gap-3 rounded-2xl border border-line bg-surface p-3">
      <div className="w-28 shrink-0 sm:w-32">
        <CardImage card={cardLikeFromScryfall(r.card)} onClick={() => navigate(href)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-1.5">
          <span className="mt-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-gold/15 px-1 text-[11px] font-bold text-gold-2">{index + 1}</span>
          <Link to={href} className="line-clamp-2 font-semibold leading-snug hover:text-gold-2">
            {r.card.name}
          </Link>
        </div>
        <div className="mt-1 flex items-center gap-1">
          {(r.card.color_identity.length ? r.card.color_identity : ['C']).map((c) => (
            <ManaSymbol key={c} symbol={`{${c}}`} size={14} />
          ))}
          {r.edhrec && <span className="ml-1 text-xs text-muted">{formatDecks(r.edhrec.numDecks)}</span>}
        </div>
        <ul className="mt-2 space-y-0.5 text-xs text-ink-2">
          {r.reasons.slice(0, 4).map((x) => (
            <li key={x} className="flex gap-1.5">
              <Check size={12} className="mt-0.5 shrink-0 text-success" />
              {x}
            </li>
          ))}
        </ul>
        <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
          <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(r.card.name, r.variant, 'open')} onClick={() => create(r.card.name, r.variant, r.variantLabel, 'open')}>
            Übernehmen
          </Button>
          <Button size="sm" variant="secondary" icon={<Printer size={14} />} loading={isBusy(r.card.name, r.variant, 'print')} onClick={() => create(r.card.name, r.variant, r.variantLabel, 'print')}>
            Drucken
          </Button>
        </div>
      </div>
    </motion.div>
  )
}

interface ClaudeAnswer {
  summary: string
  picks: { commander: string; why: string; theme: string; keyCards: string[] }[]
  tips: string[]
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'picks', 'tips'],
  properties: {
    summary: { type: 'string', description: 'Kurze Einschätzung (2–3 Sätze, Deutsch)' },
    picks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['commander', 'why', 'theme', 'keyCards'],
        properties: {
          commander: { type: 'string', description: 'Exakter englischer Kartenname' },
          why: { type: 'string', description: '1–2 Sätze Begründung auf Deutsch' },
          theme: { type: 'string', description: 'Passendes Deck-Thema' },
          keyCards: { type: 'array', items: { type: 'string' }, description: '4–6 exakte englische Kartennamen' },
        },
      },
    },
    tips: { type: 'array', items: { type: 'string' } },
  },
} as const

const SYSTEM =
  'Du bist ein erfahrener Magic: The Gathering Commander-Deckbauer und berätst auf Deutsch, freundlich und konkret. ' +
  'Empfiehl nur Karten, die es wirklich gibt und die im Commander-Format legal sind. Nenne Kartennamen immer exakt mit ihrem englischen Oracle-Namen. ' +
  'Beachte Farbidentität, Budget und Bracket des Spielers.'

function buildPrompt(a: AdvisorAnswers, candidates: Recommendation[], decks: { name: string; commanders: string[] }[], markdown: boolean) {
  const lines = [
    'Ich suche einen neuen Commander für mein nächstes Commander-Deck.',
    '',
    'Meine Wünsche:',
    ...(describeAnswers(a).map((s) => `- ${s}`) || []),
  ]
  if (!describeAnswers(a).length) lines.push('- keine besonderen Vorgaben')
  if (candidates.length) {
    lines.push('', 'Vorauswahl aus einer lokalen Analyse mit EDHREC-Daten (darfst du ergänzen oder verwerfen):')
    for (const c of candidates.slice(0, 12)) lines.push(`- ${c.card.name} (${c.card.color_identity.join('') || 'C'}${c.edhrec ? `, ${c.edhrec.numDecks} Decks` : ''}): ${c.reasons.slice(0, 3).join('; ')}`)
  }
  if (a.useDecks && decks.length) {
    lines.push('', 'Diese Decks habe ich schon (bitte nicht dieselben Commander vorschlagen, gern aber etwas Ergänzendes):')
    for (const d of decks.slice(0, 15)) lines.push(`- ${d.name}${d.commanders.length ? ` (Commander: ${d.commanders.join(' + ')})` : ''}`)
  }
  lines.push(
    '',
    'Wähle die 5 besten Commander für mich, begründe jeden in 1–2 Sätzen, nenne ein passendes Deck-Thema und 4–6 Schlüsselkarten. Gib zum Schluss 2–4 kurze Tipps zum Deckbau.',
  )
  if (markdown) lines.push('Antworte auf Deutsch in übersichtlichem Markdown.')
  return lines.join('\n')
}

function ClaudePanel({ a, candidates }: { a: AdvisorAnswers; candidates: Recommendation[] }) {
  const { hasKey, model } = useAiSettings()
  const decks = useDecks((s) => s.decks)
  const deckInfo = useMemo(() => decks.map((d) => ({ name: d.name, commanders: d.commanders.map((c) => c.name) })), [decks])
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [chars, setChars] = useState(0)
  const [answer, setAnswer] = useState<ClaudeAnswer | null>(null)
  const [cards, setCards] = useState<Map<string, ScryfallCard>>(new Map())
  const [err, setErr] = useState<string>()
  const abort = useRef<AbortController | null>(null)
  const prompt = buildPrompt(a, candidates, deckInfo, false)
  const mdPrompt = buildPrompt(a, candidates, deckInfo, true)

  const run = async () => {
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    setState('running')
    setErr(undefined)
    setAnswer(null)
    setChars(0)
    try {
      const res = await askClaude({ system: SYSTEM, prompt, schema: SCHEMA as unknown as Record<string, unknown>, signal: ctl.signal, onText: (t) => setChars(t.length) })
      const parsed = parseJsonAnswer<ClaudeAnswer>(res.text)
      const names = parsed.picks.flatMap((p) => [p.commander, ...p.keyCards])
      const found = await getCardsByNames(names).catch(() => ({ found: [] as ScryfallCard[], missing: [] }))
      const map = new Map<string, ScryfallCard>()
      for (const c of found.found) {
        map.set(c.name.toLowerCase(), c)
        map.set(c.name.split(' // ')[0].toLowerCase(), c)
      }
      setCards(map)
      setAnswer(parsed)
      setState('done')
    } catch (e) {
      if ((e as Error).name === 'AbortError') return setState('idle')
      setErr(e instanceof AiError || e instanceof Error ? e.message : 'Unbekannter Fehler')
      setState('error')
    }
  }
  useEffect(() => () => abort.current?.abort(), [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mdPrompt)
      toast.success('Prompt kopiert')
    } catch {
      toast.error('Kopieren nicht möglich')
    }
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-gold/25 bg-gradient-to-br from-gold/10 via-surface to-surface p-4 md:p-6">
      <div className="flex flex-wrap items-start gap-4">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gold/15 text-gold ring-1 ring-gold/30">
          <Bot size={24} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Mit Claude verfeinern</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-muted">
            Claude liest deine Antworten, freien Text{a.useDecks && decks.length ? ' und deine gespeicherten Decks' : ''} sowie die lokale Vorauswahl – und schlägt dir fünf Commander mit Begründung und Schlüsselkarten vor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasKey ? (
            state === 'running' ? (
              <Button variant="secondary" icon={<Square size={14} />} onClick={() => abort.current?.abort()}>
                Abbrechen
              </Button>
            ) : (
              <Button variant="primary" icon={<Wand2 size={16} />} onClick={run}>
                {state === 'done' ? 'Nochmal fragen' : 'Mit Claude verfeinern'}
              </Button>
            )
          ) : (
            <>
              <a href={claudeAiUrl(mdPrompt)} target="_blank" rel="noreferrer">
                <Button variant="primary" icon={<ExternalLink size={16} />}>
                  In Claude öffnen
                </Button>
              </a>
              <Button variant="secondary" icon={<ClipboardCopy size={16} />} onClick={copy}>
                Prompt kopieren
              </Button>
            </>
          )}
        </div>
      </div>
      {!hasKey && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
          <KeyRound size={13} /> Für Antworten direkt hier: eigenen Anthropic-API-Key in den <Link to="/settings#ai" className="text-gold hover:underline">Einstellungen</Link> hinterlegen (bleibt nur in diesem Browser).
        </p>
      )}
      {hasKey && <p className="mt-3 text-xs text-muted">Modell: {AI_MODELS.find((m) => m.id === model)?.label} · über deinen eigenen API-Key (kostet ein paar Cent)</p>}

      {state === 'running' && (
        <div className="mt-5 flex items-center gap-3 text-sm text-ink-2">
          <Spinner className="h-4 w-4" />
          {chars === 0 ? 'Claude denkt nach …' : `Claude schreibt … (${chars.toLocaleString('de-DE')} Zeichen)`}
        </div>
      )}
      {state === 'error' && err && <ErrorState error={err} onRetry={run} compact className="mt-4" />}
      {answer && (
        <div className="mt-6">
          <p className="max-w-3xl text-[15px] leading-relaxed text-ink-2">{answer.summary}</p>
          <div className="mt-5 space-y-4">
            {answer.picks.map((p, i) => (
              <ClaudePick key={p.commander + i} p={p} index={i} card={cards.get(p.commander.toLowerCase())} keyCards={p.keyCards.map((n) => cards.get(n.toLowerCase())).filter(Boolean) as ScryfallCard[]} />
            ))}
          </div>
          {answer.tips.length > 0 && (
            <div className="mt-6 rounded-2xl border border-line bg-bg/50 p-4">
              <div className="mb-2 text-sm font-semibold">Tipps</div>
              <ul className="space-y-1.5 text-sm text-ink-2">
                {answer.tips.map((t) => (
                  <li key={t} className="flex gap-2">
                    <Sparkles size={14} className="mt-0.5 shrink-0 text-gold" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function ClaudePick({ p, index, card, keyCards }: { p: ClaudeAnswer['picks'][number]; index: number; card?: ScryfallCard; keyCards: ScryfallCard[] }) {
  const { create, isBusy } = useEdhrecDeckCreate()
  const name = card?.name ?? p.commander
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.05 }} className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-3 sm:flex-row">
      <div className="w-32 shrink-0">{card ? <CardTile card={card} /> : <CardImage card={{ name: p.commander }} />}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <Link to={`/commander/${edhrecSlug(name)}`} className="text-base font-semibold hover:text-gold-2">
            {name}
          </Link>
          <span className="rounded-full bg-gold/12 px-2 py-0.5 text-[11px] text-gold-2 ring-1 ring-gold/25">{p.theme}</span>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">{p.why}</p>
        {keyCards.length > 0 && (
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5 sm:max-w-md">
            {keyCards.map((c) => (
              <CardImage key={c.id} detail card={cardLikeFromScryfall(c)} />
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button size="sm" variant="primary" icon={<Download size={14} />} loading={isBusy(name, undefined, 'open')} onClick={() => create(name, undefined, undefined, 'open')}>
            Übernehmen
          </Button>
          <Link to={`/commander/${edhrecSlug(name)}`}>
            <Button size="sm" variant="secondary" iconRight={<ArrowRight size={14} />}>
              Commander-Seite
            </Button>
          </Link>
        </div>
      </div>
    </motion.div>
  )
}
