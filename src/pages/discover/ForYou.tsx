/**
 * "Für dich" – suggestions computed locally from the saved decks:
 *  - commanders similar to the ones you play (EDHREC "similar", weighted by how often they come up)
 *  - high-synergy / top cards your decks don't contain yet (one tap to add)
 * Works without any account or API key. The KI-Berater can refine this further.
 */
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Check, Plus, Sparkles, Wand2 } from 'lucide-react'
import { Carousel } from '@/components/ui/Carousel'
import { Spinner } from '@/components/ui/controls'
import { CardTile } from '@/components/cards/CardTile'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { useDecks, type Deck } from '@/store/decks'
import { commanderCardLists, edhrecSlug, getCommanderPage, getTopCommanders } from '@/lib/edhrec'
import { getCardById, getCardsByNames } from '@/lib/scryfall'
import { ListCardTile, formatDecks } from './shared'

export interface DeckSuggestion {
  deck: Deck
  cards: { id?: string; name: string; inclusion?: number; synergy?: number }[]
}

/** Load suggestions for the most recently edited decks (max 3 EDHREC requests). */
export async function suggestionsForDecks(decks: Deck[]) {
  const recent = [...decks].filter((d) => d.commanders.length).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  const own = new Set(decks.flatMap((d) => d.commanders.map((c) => c.name)))
  const similarScore = new Map<string, { score: number; because: string }>()
  const perDeck: DeckSuggestion[] = []
  await Promise.all(
    recent.map(async (deck) => {
      const cmd = deck.commanders[0].name
      try {
        const page = await getCommanderPage(cmd)
        page.similar.forEach((n, i) => {
          if (own.has(n)) return
          const prev = similarScore.get(n)
          similarScore.set(n, { score: (prev?.score ?? 0) + (10 - Math.min(i, 9)), because: prev?.because ?? cmd })
        })
        const inDeck = new Set([...deck.cards, ...deck.commanders].map((c) => c.name))
        const lists = commanderCardLists(page)
        const pick = [...(lists.find((l) => /highlift|highsynergy/.test(l.tag))?.cards ?? []), ...(lists.find((l) => l.tag === 'topcards')?.cards ?? []), ...(lists.find((l) => l.tag === 'newcards')?.cards ?? [])]
        const seen = new Set<string>()
        const cards = pick.filter((c) => !inDeck.has(c.name) && !seen.has(c.name) && seen.add(c.name)).slice(0, 12)
        if (cards.length) perDeck.push({ deck, cards })
      } catch {
        /* commander without EDHREC page */
      }
    }),
  )
  const similar = [...similarScore.entries()].sort((a, b) => b[1].score - a[1].score).slice(0, 12).map(([name, v]) => ({ name, because: v.because }))
  return { similar, perDeck: perDeck.sort((a, b) => b.deck.updatedAt - a.deck.updatedAt) }
}

export function ForYou({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate()
  const decks = useDecks((s) => s.decks)
  const key = decks
    .filter((d) => d.commanders.length)
    .map((d) => `${d.id}:${d.commanders[0].name}:${d.cards.length}`)
    .join('|')
  const sugg = useAsync(() => suggestionsForDecks(decks), [key], decks.some((d) => d.commanders.length))
  const similarCards = useAsync(() => getCardsByNames((sugg.data?.similar ?? []).map((s) => s.name)), [sugg.data?.similar.map((s) => s.name).join('|')], !!sugg.data?.similar.length)
  const top = useAsync(() => getTopCommanders('week'), [], !decks.some((d) => d.commanders.length))

  if (!decks.some((d) => d.commanders.length))
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface/50 p-4 text-sm text-ink-2">
          <Sparkles size={18} className="text-gold" />
          <span className="flex-1">Speichere oder importiere ein Deck – dann schlagen wir dir passende Commander und fehlende Karten vor.</span>
          <Link to="/decks?import=1" className="font-medium text-gold hover:underline">
            Deck importieren
          </Link>
          <Link to="/advisor" className="font-medium text-gold hover:underline">
            KI-Berater
          </Link>
        </div>
        {top.data && (
          <>
            <div className="mb-2 text-sm font-medium text-muted">Solange: die beliebtesten Commander dieser Woche</div>
            <Carousel itemClassName="w-[38%] sm:w-[160px]">
              {top.data.slice(0, 16).map((c, i) => (
                <ListCardTile key={c.name} card={c} rank={c.rank} index={i} stat={formatDecks(c.numDecks)} onClick={() => navigate(`/commander/${edhrecSlug(c.name)}`)} />
              ))}
            </Carousel>
          </>
        )}
      </div>
    )

  if (sugg.loading && !sugg.data)
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted">
        <Spinner className="h-4 w-4" /> Analysiere deine Decks …
      </div>
    )

  return (
    <div className="space-y-8">
      {(similarCards.data?.found.length ?? 0) > 0 && (
        <div>
          <div className="mb-3 flex items-end justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">Commander, die zu dir passen</h3>
              <p className="text-xs text-muted">Ähnlich zu den Commandern deiner Decks</p>
            </div>
            <Link to="/advisor" className="flex shrink-0 items-center gap-1 whitespace-nowrap text-sm text-gold hover:underline">
              <Wand2 size={14} /> <span className="max-sm:hidden">Mit KI verfeinern</span>
              <span className="sm:hidden">KI-Berater</span>
            </Link>
          </div>
          <Carousel itemClassName="w-[38%] sm:w-[160px]">
            {similarCards.data!.found.map((c, i) => {
              const because = sugg.data?.similar.find((s) => s.name === c.name)?.because
              return (
                <CardTile
                  key={c.id}
                  card={c}
                  index={i}
                  sub={
                    <Link to={`/commander/${edhrecSlug(c.name)}`} className="line-clamp-1 text-gold hover:underline" title={because ? `Weil du ${because} spielst` : undefined}>
                      {because ? `wie ${because.split(',')[0]}` : 'Commander-Seite'}
                    </Link>
                  }
                />
              )
            })}
          </Carousel>
        </div>
      )}
      {sugg.data?.perDeck.slice(0, compact ? 1 : 3).map((s) => <MissingCards key={s.deck.id} s={s} />)}
    </div>
  )
}

function MissingCards({ s }: { s: DeckSuggestion }) {
  const addCard = useDecks((st) => st.addCard)
  const [added, setAdded] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const add = async (id: string | undefined, name: string) => {
    if (!id) return
    setBusy(name)
    try {
      const card = await getCardById(id)
      addCard(s.deck.id, card)
      setAdded((a) => new Set(a).add(name))
      toast.success(`${name} → „${s.deck.name}“`)
    } catch {
      toast.error(`${name} konnte nicht geladen werden`)
    } finally {
      setBusy(null)
    }
  }
  const cards = useMemo(() => s.cards, [s.cards])
  return (
    <div>
      <div className="mb-3">
        <h3 className="text-base font-semibold">
          Fehlt in <Link to={`/decks/${s.deck.id}`} className="text-gold hover:underline">„{s.deck.name}“</Link>
        </h3>
        <p className="text-xs text-muted">Hohe Synergie mit {s.deck.commanders[0].name} laut EDHREC – tippe auf + zum Hinzufügen</p>
      </div>
      <Carousel itemClassName="w-[38%] sm:w-[150px]">
        {cards.map((c, i) => (
          <ListCardTile
            key={c.name}
            card={c}
            index={i}
            stat={
              <>
                {c.inclusion != null && `${c.inclusion} % der Decks`}
                {c.synergy != null && c.synergy > 0.01 && <span className="ml-1 text-success">+{Math.round(c.synergy * 100)} %</span>}
              </>
            }
            action={
              <button
                type="button"
                aria-label={`${c.name} hinzufügen`}
                onClick={() => add(c.id, c.name)}
                disabled={added.has(c.name) || busy === c.name}
                className={added.has(c.name) ? 'grid h-9 w-9 place-items-center rounded-full bg-success text-[#06251a] shadow-lg' : 'grid h-9 w-9 place-items-center rounded-full bg-gold text-[#1b1206] shadow-lg transition hover:brightness-110 active:scale-90'}
              >
                {busy === c.name ? <Spinner className="h-4 w-4" /> : added.has(c.name) ? <Check size={18} /> : <Plus size={18} />}
              </button>
            }
          />
        ))}
      </Carousel>
    </div>
  )
}
