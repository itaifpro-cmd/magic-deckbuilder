/**
 * /commander/:slug – everything about one commander: EDHREC stats, average deck (with theme,
 * budget and bracket variants) as images, "Franchise-only" check, card recommendations,
 * similar commanders, combos and articles. One click to take the deck over or print it.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, Crown, Download, ExternalLink, Flame, Printer, Sparkles, Trophy, Wand2 } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Chip, Spinner } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { Carousel } from '@/components/ui/Carousel'
import { CardImage } from '@/components/cards/CardImage'
import { CardTile } from '@/components/cards/CardTile'
import { ArtModeMenu } from '@/components/search/ArtModeMenu'
import { ColorPips } from '@/components/cards/ColorPips'
import { SetIcon } from '@/components/cards/SetIcon'
import { ExternalLinks } from '@/components/ExternalLinks'
import { FranchisePicker } from '@/components/search/FilterPanel'
import { useAsync } from '@/hooks/useAsync'
import { EDHREC_BRACKETS, commanderCardLists, edhrecSlug, getAverageDeckDetailed, getCommanderPage, type EdhrecCommanderPage } from '@/lib/edhrec'
import { cardImage, getCardsByNames, imageById, type Color } from '@/lib/scryfall'
import { useFavArt } from '@/store/prints'
import { cardLinks, deckLinks, type ExternalLink as LinkItem } from '@/lib/links'
import { getFranchise } from '@/lib/franchises'
import { applyCoverageToDeck, franchiseCoverage, type Coverage } from '@/lib/franchiseCoverage'
import { commanderFranchise, createFranchiseDeck, planFranchiseDeck, type FranchiseDeckPlan } from '@/lib/franchiseDeck'
import { DeckImageList, ListCardTile, PerRowSlider, formatDecks, useEdhrecDeckCreate, usePerRow } from '@/pages/discover/shared'
import { CommanderUserDecks } from '@/components/deck/CommanderUserDecks'

interface Variant {
  value: string
  label: string
  group: 'base' | 'bracket' | 'theme'
}

export default function CommanderDetail() {
  const { slug = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const variant = params.get('v') ?? ''
  const setVariant = (v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set('v', v)
    else next.delete('v')
    setParams(next, { replace: true })
  }

  const pageQ = useAsync(() => getCommanderPage(slug), [slug])
  const page = pageQ.data
  const name = page?.header?.replace(/\s*\(Commander\)\s*$/i, '') ?? params.get('name') ?? slug.replace(/-/g, ' ')

  const variants = useMemo<Variant[]>(() => {
    const out: Variant[] = [
      { value: '', label: 'Durchschnitt', group: 'base' },
      { value: 'budget', label: 'Budget', group: 'base' },
      { value: 'expensive', label: 'High-End', group: 'base' },
    ]
    const bc = page?.bracketCounts ?? {}
    for (const b of EDHREC_BRACKETS) if ((bc[String(b.n)] ?? 0) >= 20) out.push({ value: b.value, label: `${b.n} · ${b.label}`, group: 'bracket' })
    for (const t of (page?.tags ?? []).slice(0, 10)) out.push({ value: t.slug, label: t.value, group: 'theme' })
    return out
  }, [page])
  const variantLabel = variants.find((v) => v.value === variant)?.label

  const deckQ = useAsync(() => getAverageDeckDetailed(slug, variant || undefined), [slug, variant])
  const deck = deckQ.data
  const [perRow, setPerRow] = usePerRow('commander', 8)
  const { create, isBusy } = useEdhrecDeckCreate()

  if (pageQ.error && !page)
    return (
      <Page>
        <BackLink />
        <ErrorState error={`Für „${name}“ gibt es (noch) keine EDHREC-Seite. Neue oder sehr seltene Commander haben oft noch keine Daten.`} onRetry={pageQ.reload} />
      </Page>
    )

  const cardId = page?.cardId ?? deck?.commanderIds[0]
  // the header image shows the favourite print (CardImage) – the blurred background follows it
  const favPrint = useFavArt(name, cardId)
  const identity = (page?.colorIdentity ?? []) as Color[]
  const bracketTotal = Object.values(page?.bracketCounts ?? {}).reduce((a, b) => a + b, 0)

  return (
    <Page>
      <BackLink />

      {/* ---------------------------------------------------------------- hero */}
      <header className="relative mb-8 overflow-hidden rounded-3xl border border-line bg-surface">
        {cardId && <img src={favPrint?.art ?? imageById(cardId, 'art_crop')} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-25 blur-2xl" />}
        <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/85 to-bg/40" />
        <div className="relative flex flex-col gap-6 p-5 md:flex-row md:p-8">
          <div className="mx-auto w-52 shrink-0 md:mx-0 md:w-60">
            {cardId ? <CardImage detail card={{ name, id: cardId, image: imageById(cardId, 'large') }} eager /> : <div className="card-frame skeleton rounded-[4.75%/3.5%]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-2 text-sm font-medium text-gold">
              <Crown size={15} /> Commander
            </div>
            <h1 className="text-[28px] font-semibold leading-tight tracking-tight md:text-4xl">{name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {identity.length > 0 && <ColorPips colors={identity} size={18} />}
              {page?.numDecks != null && <Stat icon={<Trophy size={13} />}>{formatDecks(page.numDecks)}</Stat>}
              {page?.rank != null && <Stat icon={<Sparkles size={13} />}>Rang #{page.rank}</Stat>}
              {page?.salt != null && (
                <Stat icon={<Flame size={13} />} title="Salt-Score: wie sehr Gegner diese Karte hassen (0–4)">
                  Salt {page.salt.toFixed(2)}
                </Stat>
              )}
            </div>

            {bracketTotal > 0 && (
              <div className="mt-4 max-w-md">
                <div className="mb-1 text-xs text-muted">Bracket-Verteilung der Decks</div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-3">
                  {EDHREC_BRACKETS.map((b, i) => {
                    const n = page!.bracketCounts[String(b.n)] ?? 0
                    return <div key={b.value} title={`${b.n} · ${b.label}: ${Math.round((100 * n) / bracketTotal)} %`} style={{ width: `${(100 * n) / bracketTotal}%`, opacity: 0.45 + i * 0.13 }} className="h-full bg-gold first:rounded-l-full last:rounded-r-full" />
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-muted">
                  {EDHREC_BRACKETS.map((b) => (
                    <span key={b.value}>{b.n}</span>
                  ))}
                </div>
              </div>
            )}

            {page && Object.keys(page.typeCounts).length > 0 && <DeckProfile page={page} />}

            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="primary" icon={<Download size={16} />} loading={isBusy(name, variant || undefined, 'open')} onClick={() => create(name, variant || undefined, variantLabel !== 'Durchschnitt' ? variantLabel : undefined, 'open')}>
                Als Deck übernehmen
              </Button>
              <Button variant="secondary" icon={<Printer size={16} />} loading={isBusy(name, variant || undefined, 'print')} onClick={() => create(name, variant || undefined, variantLabel !== 'Durchschnitt' ? variantLabel : undefined, 'print')}>
                Drucken
              </Button>
              <FranchiseCheck name={name} variant={variant} variantLabel={variantLabel} deckCards={deck?.groups.flatMap((g) => g.cards) ?? []} commanderIds={deck?.commanderIds ?? []} />
            </div>
            <ExternalLinks links={uniqueLinks([...deckLinks({ commanders: [{ name }], sourceUrl: deck?.sourceUrl, source: 'edhrec' }), ...cardLinks({ name, id: cardId }, { commander: true }).filter((l) => l.group === 'buy')])} compact className="mt-5" />
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------------- deck */}
      <section id="avg-deck" className="mb-12 scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Durchschnittsdeck{variantLabel && variant ? ` · ${variantLabel}` : ''}</h2>
            <p className="mt-0.5 text-sm text-muted">
              {deck ? `${deck.total} Karten, gemittelt aus den Decks auf EDHREC` : 'Wird geladen…'}
              {deckQ.loading && deck && <Spinner className="ml-2 inline h-3.5 w-3.5" />}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ArtModeMenu small align="right" />
            <PerRowSlider value={perRow} onChange={setPerRow} min={3} max={12} />
          </div>
        </div>
        <div className="no-scrollbar -mx-4 mb-5 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
          {variants.map((v, i) => (
            <Chip key={v.value || 'avg'} active={variant === v.value} onClick={() => setVariant(v.value)} className={clsx(i > 0 && variants[i - 1].group !== v.group && 'md:ml-3')}>
              {v.label}
            </Chip>
          ))}
        </div>
        {deckQ.error ? (
          <ErrorState error={`Diese Variante gibt es für ${name} nicht.`} onRetry={() => setVariant('')} compact />
        ) : !deck ? (
          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0,1fr))` }}>
            {Array.from({ length: perRow * 2 }, (_, i) => (
              <div key={i} className="card-frame skeleton rounded-[4.75%/3.5%]" />
            ))}
          </div>
        ) : (
          <div className={clsx('transition-opacity', deckQ.loading && 'opacity-50')}>
            <DeckImageList groups={deck.groups} perRow={perRow} />
          </div>
        )}
      </section>

      {page && (
        <CommanderUserDecks
          name={slug}
          numDecks={page.numDecks}
          bracketCounts={page.bracketCounts}
          tags={page.tags}
          onShowAverage={(v) => {
            setVariant(v)
            document.getElementById('avg-deck')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }}
        />
      )}
      {page && <Recommendations page={page} />}
      {page && page.similar.length > 0 && <Similar names={page.similar} />}
      {page && (page.combos.length > 0 || page.articles.length > 0) && <CombosArticles page={page} />}
    </Page>
  )
}

const PROFILE_TYPES: { key: string; label: string; color: string }[] = [
  { key: 'creature', label: 'Kreaturen', color: '#5fb57a' },
  { key: 'instant', label: 'Spontanzauber', color: '#5aa6e0' },
  { key: 'sorcery', label: 'Hexereien', color: '#d46a5a' },
  { key: 'artifact', label: 'Artefakte', color: '#a7a9ad' },
  { key: 'enchantment', label: 'Verzauberungen', color: '#d8b75a' },
  { key: 'planeswalker', label: 'Planeswalker', color: '#b07ad8' },
  { key: 'battle', label: 'Schlachten', color: '#e0975a' },
  { key: 'land', label: 'Länder', color: '#8a6d4f' },
]

/** "Typisches Deck": average card types and mana curve of all decks with this commander. */
function DeckProfile({ page }: { page: EdhrecCommanderPage }) {
  const types = PROFILE_TYPES.filter((t) => (page.typeCounts[t.key] ?? 0) > 0)
  const total = types.reduce((s, t) => s + (page.typeCounts[t.key] ?? 0), 0) || 1
  const curve = Object.entries(page.manaCurve)
    .map(([k, v]) => [Number(k), Number(v)] as const)
    .filter(([k]) => Number.isFinite(k))
    .sort((a, b) => a[0] - b[0])
  const max = Math.max(1, ...curve.map(([, v]) => v))
  return (
    <div className="mt-4 grid max-w-2xl gap-4 sm:grid-cols-[1fr_auto]">
      <div>
        <div className="mb-1 text-xs text-muted">Typisches Deck</div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-3">
          {types.map((t) => (
            <div key={t.key} title={`${page.typeCounts[t.key]} ${t.label}`} style={{ width: `${(100 * (page.typeCounts[t.key] ?? 0)) / total}%`, background: t.color }} className="h-full" />
          ))}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-ink-2">
          {types.map((t) => (
            <span key={t.key} className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
              {page.typeCounts[t.key]} {t.label}
            </span>
          ))}
        </div>
      </div>
      {curve.length > 0 && (
        <div title="Manakurve (ohne Länder) des Durchschnittsdecks">
          <div className="mb-1 text-xs text-muted">Manakurve</div>
          <div className="flex h-12 items-end gap-1">
            {curve.map(([k, v]) => (
              <div key={k} className="flex w-5 flex-col items-center gap-0.5">
                <div className="w-full rounded-t bg-gradient-to-t from-gold-deep to-gold-2" style={{ height: `${Math.max(2, (v / max) * 36)}px` }} title={`${v} Karten mit Manawert ${k}`} />
                <span className="text-[9px] leading-none text-muted">{k >= 7 ? '7+' : k}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Link to="/discover" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted transition hover:text-ink">
      <ArrowLeft size={15} /> Entdecken
    </Link>
  )
}

function Stat({ icon, children, title }: { icon: ReactNode; children: ReactNode; title?: string }) {
  return (
    <span title={title} className="flex items-center gap-1.5 rounded-full bg-surface-2/80 px-2.5 py-1 text-xs text-ink-2 ring-1 ring-line backdrop-blur">
      {icon}
      {children}
    </span>
  )
}

/**
 * "Franchise-Deck": the commander's franchise is preselected. Two ways to get a franchise deck:
 *  - build a deck that is 100 % from the franchise (most played cards of this commander that exist there)
 *  - honest check how much of the average deck exists in the franchise + one-click conversion
 */
function FranchiseCheck({ name, variant, variantLabel, deckCards, commanderIds }: { name: string; variant: string; variantLabel?: string; deckCards: { name: string; id?: string }[]; commanderIds: string[] }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [franchise, setFranchise] = useState('')
  const [touched, setTouched] = useState(false)
  const own = useAsync(() => commanderFranchise(name), [name], open)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [cov, setCov] = useState<Coverage | null>(null)
  const [err, setErr] = useState<string>()
  const { create } = useEdhrecDeckCreate()
  const [converting, setConverting] = useState(false)
  const [planStep, setPlanStep] = useState<string | null>(null)
  const [plan, setPlan] = useState<FranchiseDeckPlan | null>(null)

  // preselect the franchise the commander comes from
  useEffect(() => {
    if (!touched && own.data && !franchise) setFranchise(own.data.id)
  }, [own.data, touched, franchise])

  const pick = (id: string) => {
    setTouched(true)
    setFranchise(id)
    setCov(null)
    setPlan(null)
    setErr(undefined)
  }

  const check = async () => {
    const f = getFranchise(franchise)
    if (!f) return
    setCov(null)
    setErr(undefined)
    setProgress([0, 1])
    try {
      const list = [...commanderIds.map((cid) => ({ name, id: cid })), ...deckCards]
      setCov(await franchiseCoverage(list, f, (d, t) => setProgress([d, t])))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setProgress(null)
    }
  }

  const build = async () => {
    const f = getFranchise(franchise)
    if (!f) return
    setPlan(null)
    setErr(undefined)
    setPlanStep('Starte …')
    try {
      setPlan(await planFranchiseDeck(name, f, setPlanStep))
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Fehler')
    } finally {
      setPlanStep(null)
    }
  }

  const savePlan = () => {
    if (!plan) return
    const deck = createFranchiseDeck(plan)
    navigate(`/decks/${deck.id}`)
  }

  const convert = async () => {
    if (!cov) return
    setConverting(true)
    const deck = await create(name, variant || undefined, `${cov.franchise.name}${variantLabel && variant ? ` · ${variantLabel}` : ''}`, 'stay')
    if (deck) applyCoverageToDeck(deck, cov)
    setConverting(false)
  }

  const f = franchise ? getFranchise(franchise) : undefined
  const busy = !!planStep || !!progress

  return (
    <>
      <Button variant="ghost" icon={<Wand2 size={16} />} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Franchise-Deck
      </Button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="w-full overflow-hidden">
            <div className="mt-2 grid gap-4 rounded-2xl border border-line bg-bg/60 p-4 md:grid-cols-[280px_1fr]">
              <div>
                <div className="mb-2 text-sm font-medium">Franchise</div>
                {own.loading && !franchise && (
                  <div className="mb-2 flex items-center gap-2 text-xs text-muted">
                    <Spinner className="h-3.5 w-3.5" /> Suche das Franchise des Commanders …
                  </div>
                )}
                {own.data && (
                  <div className="mb-2 text-xs text-muted">
                    {name.split(',')[0]} stammt aus <b className="font-medium text-ink-2">{own.data.name}</b>
                    {franchise !== own.data.id && (
                      <>
                        {' · '}
                        <button type="button" className="text-gold hover:underline" onClick={() => pick(own.data!.id)}>
                          wieder wählen
                        </button>
                      </>
                    )}
                  </div>
                )}
                <FranchisePicker value={franchise} onChange={(v) => v && pick(v)} />
              </div>
              <div className="min-w-0 space-y-4">
                {!f ? (
                  <p className="text-sm text-muted">Wähle ein Franchise.</p>
                ) : (
                  <>
                    {/* ---- 100 % franchise deck */}
                    <div className="rounded-xl border border-line bg-surface/70 p-3.5">
                      <div className="flex items-center gap-2.5">
                        <SetIcon code={f.icon} rarity="mythic" size={24} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold">Reines {f.name}-Deck bauen</div>
                          <div className="text-xs text-muted">100 % aus {f.name}: die in Decks mit diesem Commander meistgespielten Karten, die es dort gibt – aufgefüllt mit den beliebtesten Karten des Franchise. Alles im {f.name}-Druck.</div>
                        </div>
                        {!plan && (
                          <Button variant="primary" size="sm" icon={<Sparkles size={15} />} loading={!!planStep} disabled={busy} onClick={build}>
                            Bauen
                          </Button>
                        )}
                      </div>
                      {planStep && (
                        <div className="mt-3 flex items-center gap-2 text-sm text-muted">
                          <Spinner className="h-4 w-4" /> {planStep}
                        </div>
                      )}
                      {plan && (
                        <div className="mt-3">
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                            <span><b className="font-semibold">{plan.fromEdhrec}</b> <span className="text-muted">aus den EDHREC-Decks</span></span>
                            <span><b className="font-semibold">{plan.filler}</b> <span className="text-muted">beliebte {f.name}-Karten</span></span>
                            <span><b className="font-semibold">{plan.basics}</b> <span className="text-muted">Standardländer</span></span>
                          </div>
                          {plan.poolSize < 120 && (
                            <p className="mt-1 text-xs text-muted">{f.name} hat in diesen Farben nur {plan.poolSize} Karten – das Deck enthält deshalb mehr Standardländer.</p>
                          )}
                          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
                            {[{ card: plan.commander, qty: 1 }, ...plan.picks].slice(0, 32).map((p) => (
                              <CardImage key={p.card.id} detail favArt={false} card={{ name: p.card.name, id: p.card.id, image: cardImage(p.card, 'small'), scryfall: p.card }} badge={p.qty > 1 ? <span className="rounded-full bg-black/75 px-1.5 text-[10px] font-bold text-gold-2">{p.qty}×</span> : undefined} />
                            ))}
                          </div>
                          {plan.picks.length > 31 && <div className="mt-1 text-xs text-muted">+ {plan.picks.length - 31} weitere Einträge</div>}
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <Button variant="primary" size="sm" icon={<Download size={15} />} onClick={savePlan}>
                              Franchise-Deck anlegen
                            </Button>
                            <Button variant="ghost" size="sm" onClick={build} disabled={busy}>
                              Neu bauen
                            </Button>
                            <span className="text-xs text-muted">Im Deck schlagen Suche und Empfehlungen dann nur {f.name}-Karten vor.</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ---- convert the average deck */}
                    <div className="rounded-xl border border-line bg-surface/70 p-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold">Durchschnittsdeck umstellen</div>
                          <div className="text-xs text-muted">Prüft Karte für Karte, wie viel des Durchschnittsdecks es als {f.name}-Druck gibt. Karten ohne Franchise-Druck bleiben drin.</div>
                        </div>
                        {!cov && (
                          <Button variant="secondary" size="sm" loading={!!progress} disabled={busy} onClick={check}>
                            Prüfen
                          </Button>
                        )}
                      </div>
                      {progress && (
                        <div className="mt-3 flex items-center gap-2 text-sm text-muted">
                          <Spinner className="h-4 w-4" /> Prüfe Drucke … {progress[1] > 1 ? `${progress[0]}/${progress[1]}` : ''}
                        </div>
                      )}
                      {cov && (
                        <div className="mt-3">
                          <div className="text-2xl font-semibold">
                            {cov.pct} %<span className="ml-2 text-sm font-normal text-muted">({cov.covered} von {cov.total} Karten gibt es als {cov.franchise.name}-Druck)</span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
                            <motion.div initial={{ width: 0 }} animate={{ width: `${cov.pct}%` }} className="h-full rounded-full bg-gradient-to-r from-gold to-gold-2" />
                          </div>
                          {cov.missing.length > 0 && (
                            <>
                              <div className="mt-4 mb-2 text-xs font-medium uppercase tracking-wider text-muted">Ohne {cov.franchise.name}-Druck ({cov.missing.length})</div>
                              <div className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
                                {cov.missing.slice(0, 40).map((c) => (
                                  <CardImage key={c.id} detail card={{ name: c.name, id: c.id, image: cardImage(c, 'small'), scryfall: c }} />
                                ))}
                              </div>
                              {cov.missing.length > 40 && <div className="mt-1 text-xs text-muted">+ {cov.missing.length - 40} weitere</div>}
                            </>
                          )}
                          <div className="mt-4">
                            <Button variant="secondary" size="sm" loading={converting} icon={<Download size={15} />} onClick={convert}>
                              Übernehmen & {cov.covered} Karten umstellen
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                    {err && <ErrorState error={err} compact />}
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

function Recommendations({ page }: { page: EdhrecCommanderPage }) {
  const lists = useMemo(() => commanderCardLists(page).filter((l) => l.cards.length), [page])
  const [tab, setTab] = useState(() => lists.find((l) => /synergy|highlift/i.test(l.tag))?.tag ?? lists[0]?.tag ?? '')
  const current = lists.find((l) => l.tag === tab) ?? lists[0]
  if (!current) return null
  return (
    <section className="mb-12">
      <h2 className="mb-1 text-xl font-semibold tracking-tight">Kartenempfehlungen</h2>
      <p className="mb-3 text-sm text-muted">Anteil der Decks mit dieser Karte · Synergie = wie viel häufiger als in anderen Decks dieser Farben.</p>
      <div className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {lists.map((l) => (
          <Chip key={l.tag} active={l.tag === current.tag} onClick={() => setTab(l.tag)}>
            {l.header === 'High Lift Cards' ? 'Hohe Synergie' : l.header}
          </Chip>
        ))}
      </div>
      <Carousel itemClassName="w-[38%] sm:w-[168px]">
        {current.cards.slice(0, 40).map((c, i) => (
          <ListCardTile
            key={c.name}
            card={c}
            index={i}
            stat={
              <>
                {c.inclusion != null && <span className="text-ink-2">{c.inclusion} %</span>}
                {c.synergy != null && Math.abs(c.synergy) >= 0.01 && <span className={clsx('ml-1.5', c.synergy > 0 ? 'text-success' : 'text-danger')}>{c.synergy > 0 ? '+' : ''}{Math.round(c.synergy * 100)} % Syn.</span>}
              </>
            }
          />
        ))}
      </Carousel>
    </section>
  )
}

function Similar({ names }: { names: string[] }) {
  const q = useAsync(() => getCardsByNames(names.slice(0, 12)), [names.join('|')])
  if (!q.data?.found.length) return null
  return (
    <section className="mb-12">
      <h2 className="mb-3 text-xl font-semibold tracking-tight">Ähnliche Commander</h2>
      <Carousel itemClassName="w-[38%] sm:w-[168px]">
        {q.data.found.map((c, i) => (
          <CardTile
            key={c.id}
            card={c}
            index={i}
            sub={
              <Link to={`/commander/${encodeURIComponent(edhrecSlug(c.name))}`} className="text-gold hover:underline">
                Commander-Seite
              </Link>
            }
          />
        ))}
      </Carousel>
    </section>
  )
}

function CombosArticles({ page }: { page: EdhrecCommanderPage }) {
  return (
    <section className="mb-12 grid gap-6 lg:grid-cols-2">
      {page.combos.length > 0 && (
        <div>
          <h2 className="mb-3 text-xl font-semibold tracking-tight">Combos</h2>
          <div className="space-y-1.5">
            {page.combos.slice(0, 8).map((c) => (
              <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink-2 transition hover:border-line-strong hover:text-ink">
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <ExternalLink size={13} className="shrink-0 text-muted" />
              </a>
            ))}
          </div>
        </div>
      )}
      {page.articles.length > 0 && (
        <div>
          <h2 className="mb-3 text-xl font-semibold tracking-tight">Artikel</h2>
          <div className="space-y-2">
            {page.articles.slice(0, 5).map((a) => (
              <a key={a.url} href={a.url.startsWith('http') ? a.url : `https://edhrec.com${a.url}`} target="_blank" rel="noreferrer" className="group flex gap-3 rounded-xl border border-line bg-surface p-2.5 transition hover:border-line-strong">
                {a.image && <img src={a.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} className="h-14 w-20 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0">
                  <div className="line-clamp-2 text-sm font-medium group-hover:text-gold-2">{a.title}</div>
                  <div className="mt-0.5 text-xs text-muted">
                    {a.author}
                    {a.date ? ` · ${a.date}` : ''}
                  </div>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** Drop links that point to the same page (e.g. "Quelle: EDHREC" = the average deck link); first wins. */
function uniqueLinks(links: LinkItem[]): LinkItem[] {
  const norm = (u: string) => u.replace(/\/+$/, '').toLowerCase()
  const seen = new Set<string>()
  return links.filter((l) => !seen.has(norm(l.url)) && !!seen.add(norm(l.url)))
}
