/**
 * Below the deck editor grid: what EDHREC suggests for this commander and is not in the deck yet
 * (by category, optionally for one theme), missing combo pieces, and cards that are candidates
 * to cut (rarely played with this commander, or against the deck's bracket).
 * Bracket aware: suggestions that would lift the deck above its bracket are marked or hidden.
 */
import { useEffect, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { ArchiveRestore, Bookmark, Check, Infinity as InfinityIcon, Lightbulb, Plus, Scissors, Trash2, TriangleAlert } from 'lucide-react'
import { Carousel } from '@/components/ui/Carousel'
import { Chip, Spinner } from '@/components/ui/controls'
import { ChipScroller } from '@/components/ui/ChipScroller'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { commanderCardLists, getCommanderPageForDeck, EDHREC_BRACKETS, type EdhrecListCard } from '@/lib/edhrec'
import { getCardById } from '@/lib/scryfall'
import { cardStatusOf, normName } from '@/lib/cardStatus'
import { bracketInfo, combosCompletedBy, isFastManaGameChanger, useBracketLists, type useDeckBracket } from '@/lib/bracket'
import { isBasicLand, useDecks, type Board, type Deck, type DeckCard } from '@/store/decks'
import { InView, ListCardTile } from '@/pages/discover/shared'
import { ArtScope } from '@/components/cards/artDisplay'
import { SetIcon } from '@/components/cards/SetIcon'
import { getFranchise, type Franchise } from '@/lib/franchises'
import { loadPool, type PoolPrint } from '@/lib/artPool'

/** Which of the names exist in the franchise (its print, or null) – undefined while checking. */
function useFranchiseAvailability(names: string[], f: Franchise | undefined) {
  const [found, setFound] = useState<Record<string, PoolPrint | null>>({})
  const key = f ? `${f.id}|${names.join('|')}` : ''
  useEffect(() => {
    if (!f) return
    let alive = true
    const todo = names.filter((n) => !(n in found))
    if (!todo.length) return
    void Promise.all(todo.map((n) => loadPool(`fr:${f.id}`, n).then((l) => [n, l[0] ?? null] as const))).then((res) => alive && setFound((m) => ({ ...m, ...Object.fromEntries(res) })))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const pending = !!f && names.some((n) => !(n in found))
  return { found, pending }
}

type BracketState = ReturnType<typeof useDeckBracket>

/** Theme of an EDHREC average deck the deck was created from (`…/average-decks/<slug>/<theme>`). */
function themeFromSource(url?: string): string {
  const m = url?.match(/edhrec\.com\/average-decks\/[^/]+\/([^/?#]+)/)
  if (!m) return ''
  const v = m[1]
  return v === 'budget' || v === 'expensive' || EDHREC_BRACKETS.some((b) => b.value === v) ? '' : v
}

export function DeckSuggestions({ deck, bracket, onJump }: { deck: Deck; bracket: BracketState; onJump: (c: DeckCard) => void }) {
  const names = deck.commanders.map((c) => c.name)
  return (
    <section className="mt-10 border-t border-line pt-6" aria-labelledby="deck-sugg-h">
      <h2 id="deck-sugg-h" className="flex items-center gap-2 text-lg font-semibold">
        <Lightbulb size={18} className="text-gold" /> Empfehlungen für dein Deck
      </h2>
      {!names.length ? (
        <p className="mt-1 text-sm text-muted">Wähle einen Commander – dann zeigen wir hier passende Karten, Combos und Kandidaten zum Rausnehmen.</p>
      ) : (
        <InView placeholder={<div className="skeleton mt-4 h-72 rounded-2xl" />} rootMargin="600px">
          <Body deck={deck} names={names} bracket={bracket} onJump={onJump} />
        </InView>
      )}
    </section>
  )
}

interface Suggestion extends EdhrecListCard {
  /** why it would break the bracket (if it would) */
  breaks?: string
  /** 2-card combo partner(s) already in the deck */
  comboWith?: string[]
  inMaybe?: boolean
}

function Body({ deck, names, bracket, onJump }: { deck: Deck; names: string[]; bracket: BracketState; onJump: (c: DeckCard) => void }) {
  const key = names.join('|')
  const base = useAsync(() => getCommanderPageForDeck(names), [key])
  const [theme, setTheme] = useState(() => themeFromSource(deck.sourceUrl))
  const themed = useAsync(() => getCommanderPageForDeck(names, theme), [key, theme], !!theme)
  const page = theme ? themed.data : base.data
  const lists = useBracketLists()
  const target = deck.bracket ?? bracket.estimate.bracket
  const [onlyFitting, setOnlyFitting] = useState(!!deck.bracket)
  const [cat, setCat] = useState('all')
  const franchise = deck.franchise ? getFranchise(deck.franchise) : undefined
  const [onlyFranchise, setOnlyFranchise] = useState(true)
  const fr = franchise && onlyFranchise ? franchise : undefined
  const short = names.map((n) => n.split(',')[0].split(' // ')[0]).join(' & ')

  const deckNames = useMemo(() => [...deck.commanders, ...deck.cards].map((c) => c.name), [deck.commanders, deck.cards])
  const inDeck = useMemo(() => new Set(deckNames.map(normName)), [deckNames])
  const inMaybe = useMemo(() => new Set(deck.maybe.map((c) => normName(c.name))), [deck.maybe])

  /** reason why adding a card would lift the deck above `target` */
  const breaks = (name: string, comboWith: string[]): string | undefined => {
    if (target >= 5) return undefined
    const n = normName(name)
    const { gcLimit, fastManaLimit } = bracketInfo(target)
    const gc = bracket.signals.gameChangers.length
    const isGc = cardStatusOf(name) === 'gc'
    if (isGc && gc + 1 > gcLimit) return target <= 2 ? 'Game Changer' : `wäre Game Changer Nr. ${gc + 1}`
    if (isGc && isFastManaGameChanger(name) && bracket.signals.fastMana.length + 1 > fastManaLimit) return fastManaLimit ? `wäre Fast Mana Nr. ${bracket.signals.fastMana.length + 1}` : 'Fast Mana (erst ab Bracket 4)'
    if (lists.mld.has(n)) return 'Massen-Landzerstörung'
    if (target <= 3 && lists.turns.has(n) && bracket.signals.extraTurns.length + 1 >= 3) return 'zu viele Extra-Züge'
    if (target <= 3 && comboWith.length) return '2-Karten-Combo'
    return undefined
  }

  const comboPartners = (name: string): string[] =>
    bracket.allCombos ? combosCompletedBy(name, deckNames, bracket.allCombos).map((c) => c.cards.find((x) => normName(x) !== normName(name)) ?? '') .filter(Boolean) : []

  const categories = useMemo(() => {
    if (!page) return []
    const decorate = (c: EdhrecListCard): Suggestion => {
      const comboWith = comboPartners(c.name)
      return { ...c, comboWith, breaks: breaks(c.name, comboWith), inMaybe: inMaybe.has(normName(c.name)) }
    }
    const raw = commanderCardLists(page)
    const notIn = (c: EdhrecListCard) => !inDeck.has(normName(c.name))
    const seen = new Map<string, EdhrecListCard>()
    for (const l of raw) for (const c of l.cards) if (notIn(c) && !seen.has(c.name)) seen.set(c.name, c)
    const score = (c: EdhrecListCard) => (c.inclusion ?? 0) + 100 * Math.max(0, c.synergy ?? 0)
    const all = [...seen.values()].sort((a, b) => score(b) - score(a)).slice(0, 60)
    // combo pieces: 2-card combos of the deck's colours where one half is already in the deck
    const combos: Suggestion[] = []
    for (const cb of bracket.allCombos ?? []) {
      if (cb.cards.length !== 2) continue
      const missing = cb.cards.map((n, i) => ({ n, id: cb.ids[i] })).filter((x) => !inDeck.has(normName(x.n)))
      if (missing.length !== 1 || combos.some((c) => c.name === missing[0].n)) continue
      combos.push(decorate({ name: missing[0].n, id: missing[0].id, slug: '', numDecks: cb.count, rank: combos.length + 1 }))
    }
    const out: { tag: string; header: string; cards: Suggestion[] }[] = [{ tag: 'all', header: 'Empfohlen', cards: all.map(decorate) }]
    if (combos.length) out.push({ tag: 'combos', header: 'Combo-Teile', cards: combos.slice(0, 40) })
    for (const l of raw) {
      const cards = l.cards.filter(notIn).map(decorate)
      if (cards.length) out.push({ tag: l.tag, header: l.header, cards })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, inDeck, inMaybe, bracket.allCombos, bracket.signals, target, lists.updatedAt])

  const allNames = useMemo(() => [...new Set(categories.flatMap((c) => c.cards.map((x) => x.name)))], [categories])
  const avail = useFranchiseAvailability(fr ? allNames : [], fr)
  const visibleCats = fr ? categories.map((c) => ({ ...c, cards: c.cards.filter((x) => avail.found[x.name]) })).filter((c) => c.cards.length || c.tag === 'all') : categories
  const current = visibleCats.find((c) => c.tag === cat) ?? visibleCats[0]
  const shown = current ? current.cards.filter((c) => !onlyFitting || !c.breaks) : []
  const hidden = current ? current.cards.length - shown.length : 0

  if (base.error && !page)
    return <p className="mt-2 text-sm text-muted">Für {short} hat EDHREC (noch) keine Daten – neue oder sehr seltene Commander haben oft noch keine Seite.</p>

  const themes = (base.data?.tags ?? []).slice(0, 10)
  const count = deck.commanders.reduce((s, c) => s + c.qty, 0) + deck.cards.reduce((s, c) => s + c.qty, 0)

  return (
    <div className="mt-1 space-y-8">
      <p className="text-sm text-muted">
        Aus den Decks mit {short} auf EDHREC{theme ? ` (Thema: ${themes.find((t) => t.slug === theme)?.value ?? theme})` : ''}.
        {count < 100 && ` Dir fehlen noch ${100 - count} Karten.`}
        {count > 100 && ` Du hast ${count - 100} Karte${count - 100 > 1 ? 'n' : ''} zu viel – siehe „Kandidaten zum Rausnehmen“.`}
      </p>

      {/* ------------------------------------------------ suggestions */}
      <div>
        {themes.length > 0 && (
          <ChipScroller className="mb-2" label={<span className="mr-1 shrink-0 text-xs font-medium uppercase tracking-wider text-muted">Thema</span>}>
            <Chip active={!theme} onClick={() => setTheme('')}>
              Alle Decks
            </Chip>
            {themes.map((t) => (
              <Chip key={t.slug} active={theme === t.slug} onClick={() => setTheme(theme === t.slug ? '' : t.slug)} title={`${t.count.toLocaleString('de-DE')} Decks`}>
                {t.value}
              </Chip>
            ))}
          </ChipScroller>
        )}
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
          <ChipScroller className="w-full md:w-auto md:flex-1">
            {visibleCats.map((c) => (
              <Chip key={c.tag} active={current?.tag === c.tag} onClick={() => setCat(c.tag)}>
                {c.tag === 'combos' && <InfinityIcon size={13} />}
                {c.header}
                <span className="text-[11px] text-muted">{c.cards.length}</span>
              </Chip>
            ))}
          </ChipScroller>
          {franchise && (
            <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-ink-2" title={`Nur Karten, die es als ${franchise.name}-Druck gibt`}>
              <input type="checkbox" checked={onlyFranchise} onChange={(e) => setOnlyFranchise(e.target.checked)} className="accent-[var(--color-gold)]" />
              <SetIcon code={franchise.icon} rarity="mythic" size={13} />
              Nur {franchise.name}
            </label>
          )}
          <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-ink-2" title="Karten ausblenden, die das Deck über sein Bracket heben würden">
            <input type="checkbox" checked={onlyFitting} onChange={(e) => setOnlyFitting(e.target.checked)} className="accent-[var(--color-gold)]" />
            Nur passend zu Bracket {target}
            {!deck.bracket && <span className="text-muted">(geschätzt)</span>}
          </label>
        </div>

        {!page || (fr && avail.pending) ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted">
            <Spinner className="h-4 w-4" /> {page ? `Prüfe, welche Empfehlungen es in ${fr!.name} gibt …` : 'Lade Empfehlungen …'}
          </div>
        ) : !shown.length ? (
          <p className="py-4 text-sm text-muted">{hidden ? `Alle ${hidden} Vorschläge würden das Deck über Bracket ${target} heben.` : fr ? `Keine weiteren Empfehlungen aus ${fr.name}.` : 'Hier ist schon alles im Deck.'}</p>
        ) : (
          <ArtScope franchise={fr}>
            <Carousel itemClassName="w-[38%] sm:w-[150px]">
              {shown.map((c, i) => (
                <SuggestionTile key={c.name} deck={deck} c={c} index={i} target={target} printId={fr ? avail.found[c.name]?.id : undefined} />
              ))}
            </Carousel>
          </ArtScope>
        )}
        {hidden > 0 && shown.length > 0 && (
          <p className="mt-2 text-xs text-muted">
            {hidden} Vorschläge ausgeblendet, weil sie das Deck über Bracket {target} heben würden.{' '}
            <button type="button" onClick={() => setOnlyFitting(false)} className="text-gold hover:underline">
              Trotzdem zeigen
            </button>
          </p>
        )}
      </div>

      {/* ------------------------------------------------ cuts */}
      {page && <CutCandidates deck={deck} page={page} bracket={bracket} short={short} onJump={onJump} />}
    </div>
  )
}

function SuggestionTile({ deck, c, index, target, printId }: { deck: Deck; c: Suggestion; index: number; target: number; /** add this print (franchise deck) */ printId?: string }) {
  const [busy, setBusy] = useState<Board | null>(null)
  const add = async (board: Board) => {
    const { addCard, removeCard, moveCard } = useDecks.getState()
    // already in the maybe board → move it over instead of loading it again
    if (board === 'main' && c.inMaybe) {
      const entry = deck.maybe.find((m) => normName(m.name) === normName(c.name))
      if (entry) {
        moveCard(deck.id, entry.id, 'maybe', 'main')
        toast.success(`${c.name} → Deck`, { label: 'Rückgängig', onClick: () => moveCard(deck.id, entry.id, 'main', 'maybe') })
        return
      }
    }
    if (!c.id && !printId) return
    setBusy(board)
    try {
      const card = await getCardById((printId ?? c.id)!)
      const res = addCard(deck.id, card, { board })
      toast.success(`${c.name} → ${board === 'main' ? 'Deck' : 'Vielleicht'}`, res.entryId ? { label: 'Rückgängig', onClick: () => removeCard(deck.id, res.entryId!, board) } : undefined)
      navigator.vibrate?.(8)
    } catch {
      toast.error(`${c.name} konnte nicht geladen werden`)
    } finally {
      setBusy(null)
    }
  }
  return (
    <ListCardTile
      card={c}
      index={index}
      stat={
        c.comboWith?.length ? (
          <span className="text-gold-2" title={`2-Karten-Combo mit ${c.comboWith.join(', ')}`}>
            <InfinityIcon size={11} className="mr-0.5 inline" />
            mit {c.comboWith[0]}
          </span>
        ) : (
          <>
            {c.inclusion != null && `${c.inclusion} % der Decks`}
            {c.synergy != null && c.synergy > 0.01 && <span className="ml-1 text-success">+{Math.round(c.synergy * 100)} %</span>}
            {c.inclusion == null && c.numDecks > 0 && `${c.numDecks.toLocaleString('de-DE')} Decks`}
          </>
        )
      }
      sub={
        c.breaks ? (
          <span className="flex items-center gap-1 text-[#ffb3a8]" title={`Würde das Deck über Bracket ${target} heben`}>
            <TriangleAlert size={11} className="shrink-0" />
            <span className="truncate">{c.breaks}</span>
          </span>
        ) : c.inMaybe ? (
          <span className="text-muted">im Vielleicht-Board</span>
        ) : undefined
      }
      action={
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            aria-label={`${c.name} ins Deck`}
            title="Ins Deck"
            onClick={() => add('main')}
            disabled={!!busy}
            className="grid h-9 w-9 place-items-center rounded-full bg-gold text-on-gold shadow-lg transition hover:brightness-110 active:scale-90 disabled:opacity-60"
          >
            {busy === 'main' ? <Spinner className="h-4 w-4" /> : <Plus size={18} />}
          </button>
          {!c.inMaybe && (
            <button
              type="button"
              aria-label={`${c.name} ins Vielleicht-Board`}
              title="Ins Vielleicht-Board"
              onClick={() => add('maybe')}
              disabled={!!busy}
              className="grid h-8 w-8 place-items-center self-center rounded-full bg-black/70 text-ink shadow-lg ring-1 ring-white/15 backdrop-blur transition hover:text-gold-2 active:scale-90 disabled:opacity-60"
            >
              {busy === 'maybe' ? <Spinner className="h-3.5 w-3.5" /> : <Bookmark size={15} />}
            </button>
          )}
        </div>
      }
    />
  )
}

// ------------------------------------------------------------------ cut candidates

interface Cut {
  card: DeckCard
  reason: string
  /** 0 = against the bracket, 1 = rarely played spell, 2 = low inclusion + negative synergy, 3 = rarely played land */
  rank: number
  score: number
}

function CutCandidates({ deck, page, bracket, short, onJump }: { deck: Deck; page: Parameters<typeof commanderCardLists>[0]; bracket: BracketState; short: string; onJump: (c: DeckCard) => void }) {
  const cuts = useMemo(() => {
    const stats = new Map<string, EdhrecListCard>()
    for (const l of commanderCardLists(page)) for (const c of l.cards) if (!stats.has(normName(c.name))) stats.set(normName(c.name), c)
    const conflict = new Map(bracket.conflicts.map((c) => [normName(c.card.name), c.reason]))
    const seen = new Set<string>()
    const out: Cut[] = []
    for (const c of deck.cards) {
      const n = normName(c.name)
      if (seen.has(n) || isBasicLand(c.name)) continue
      seen.add(n)
      const why = conflict.get(n)
      if (why) {
        out.push({ card: c, reason: why, rank: 0, score: 0 })
        continue
      }
      const st = stats.get(n)
      const land = /\bLand\b/.test(c.typeLine) && !/\/\//.test(c.typeLine)
      if (!st) out.push({ card: c, reason: `Selten mit ${short} gespielt`, rank: land ? 3 : 1, score: -c.cmc })
      else if ((st.inclusion ?? 100) < 15 && (st.synergy ?? 0) < -0.02)
        out.push({ card: c, reason: `Nur in ${st.inclusion} % der Decks · Synergie ${Math.round((st.synergy ?? 0) * 100)} %`, rank: 2, score: st.inclusion ?? 0 })
    }
    return out.sort((a, b) => a.rank - b.rank || a.score - b.score)
  }, [deck.cards, page, bracket.conflicts, short])

  const over = deck.commanders.reduce((s, c) => s + c.qty, 0) + deck.cards.reduce((s, c) => s + c.qty, 0) - 100
  const { moveCard, removeCard, addCard } = useDecks.getState()
  const toMaybe = (c: DeckCard) => {
    moveCard(deck.id, c.id, 'main', 'maybe')
    toast.success(`${c.name} → Vielleicht`, { label: 'Rückgängig', onClick: () => moveCard(deck.id, c.id, 'maybe', 'main') })
  }
  const remove = (c: DeckCard) => {
    removeCard(deck.id, c.id, 'main')
    toast.info(`${c.name} entfernt`, { label: 'Rückgängig', onClick: () => addCard(deck.id, c, { board: 'main', explicitPrint: true }) })
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Scissors size={16} className="text-gold" /> Kandidaten zum Rausnehmen
            <span className="rounded-full bg-white/5 px-2 py-0.5 text-xs font-medium text-muted ring-1 ring-line">{cuts.length}</span>
          </h3>
          <p className="text-xs text-muted">
            {over > 0 ? `${over} Karte${over > 1 ? 'n' : ''} zu viel. ` : ''}
            {bracket.conflicts.length > 0 ? `Zuerst, was nicht zu Bracket ${deck.bracket} passt, dann ` : 'Karten, '}die mit {short} selten gespielt werden. Lieblingskarten dürfen natürlich bleiben.
          </p>
        </div>
      </div>
      {!cuts.length ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Check size={15} className="text-success" /> Alles im Deck ist mit {short} üblich.
        </p>
      ) : (
        <Carousel itemClassName="w-[38%] sm:w-[150px]">
          {cuts.map((x, i) => (
            <ListCardTile
              key={x.card.id}
              card={x.card}
              index={i}
              onClick={() => onJump(x.card)}
              stat={<span className={clsx(x.rank === 0 && 'text-gold-2')} title={x.reason}>{x.reason}</span>}
              sub={x.rank === 0 ? <span className="flex items-center gap-1 text-[#ffb3a8]"><TriangleAlert size={11} className="shrink-0" /> passt nicht zum Bracket</span> : undefined}
              action={
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => remove(x.card)}
                    title="Aus dem Deck entfernen"
                    aria-label={`${x.card.name} entfernen`}
                    className="grid h-9 w-9 place-items-center rounded-full bg-danger text-white shadow-lg transition hover:brightness-110 active:scale-90"
                  >
                    <Trash2 size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={() => toMaybe(x.card)}
                    title="Ins Vielleicht-Board"
                    aria-label={`${x.card.name} ins Vielleicht-Board`}
                    className="grid h-8 w-8 place-items-center self-center rounded-full bg-black/70 text-ink shadow-lg ring-1 ring-white/15 backdrop-blur transition hover:text-gold-2 active:scale-90"
                  >
                    <ArchiveRestore size={15} />
                  </button>
                </div>
              }
            />
          ))}
        </Carousel>
      )}
    </div>
  )
}
