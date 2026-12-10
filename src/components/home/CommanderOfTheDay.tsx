/**
 * Start page hero: "Commander des Tages" – a different commander every day.
 * With saved decks (local or synced via login) the pick comes from the commanders that match
 * the user's taste, and a side list shows more of those suggestions.
 */
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, CalendarDays, Crown, Plus, Sparkles } from 'lucide-react'
import { ColorPips } from '@/components/cards/ColorPips'
import { ManaCost, OracleText } from '@/components/cards/ManaCost'
import { CardImage } from '@/components/cards/CardImage'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { useDecks, toDeckCard } from '@/store/decks'
import { edhrecSlug, getTopCommanders } from '@/lib/edhrec'
import { getCardById, getCardByName, imageById, type Color } from '@/lib/scryfall'
import { formatDecks } from '@/pages/discover/shared'
import { useTaste } from '@/pages/discover/ForYou'

interface Pick {
  name: string
  id?: string
  numDecks?: number
  percent?: number
  reason?: string
}

/** Local calendar day → stable, well-spread index. */
function dayIndex(len: number, salt = 0) {
  const d = new Date()
  const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
  return ((day + salt) * 2654435761) % 4294967296 % len
}

export function useDailyCommander() {
  const decks = useDecks((s) => s.decks)
  const hasDecks = decks.some((d) => d.commanders.length)
  const taste = useTaste(decks, hasDecks)
  const top = useAsync(() => getTopCommanders('year'), [])

  return useMemo(() => {
    const own = new Set(decks.flatMap((d) => d.commanders.map((c) => c.name)))
    const matches: Pick[] = (taste.result?.matches ?? [])
      .filter((m) => !m.rough && !own.has(m.name))
      .slice(0, 12)
      .map((m) => ({ name: m.name, id: m.id, numDecks: m.numDecks, percent: m.percent, reason: m.reasons[0] }))
    const pool: Pick[] = (top.data ?? []).filter((c) => !own.has(c.name)).slice(0, 100).map((c) => ({ name: c.name, id: c.id, numDecks: c.numDecks }))
    const personal = matches.length >= 3
    const list = personal ? matches : pool
    const pick = list.length ? list[dayIndex(list.length)] : undefined
    const others = personal ? matches.filter((m) => m !== pick).slice(0, 4) : []
    return { pick, personal, others, hasDecks, loading: !pick && (top.loading || (hasDecks && !taste.result && !taste.error)) }
  }, [decks, taste.result, taste.error, top.data, top.loading, hasDecks])
}

export function CommanderOfTheDay({ daily }: { daily: ReturnType<typeof useDailyCommander> }) {
  const { pick, personal, loading } = daily
  const navigate = useNavigate()
  const card = useAsync(() => (pick ? (pick.id ? getCardById(pick.id) : getCardByName(pick.name)) : Promise.resolve(undefined)), [pick?.name])
  const c = card.data
  const id = pick?.id ?? c?.id
  const href = pick ? `/commander/${edhrecSlug(pick.name)}?name=${encodeURIComponent(pick.name)}` : '/discover'

  const build = () => {
    if (!c) return
    const d = useDecks.getState().createDeck({ name: c.name.split(',')[0].split(' // ')[0], commanders: [toDeckCard(c)], source: 'manual' })
    toast.success('Deck erstellt')
    navigate(`/decks/${d.id}`)
  }

  if (!pick)
    return (
      <div className="relative min-h-[300px] overflow-hidden rounded-3xl border border-line bg-surface">
        {loading ? <div className="skeleton absolute inset-0" /> : (
          <div className="grid h-full min-h-[300px] place-items-center p-6 text-center text-sm text-muted">
            <div>
              Commander des Tages gerade nicht verfügbar.{' '}
              <Link to="/discover" className="text-gold hover:underline">Commander entdecken</Link>
            </div>
          </div>
        )}
      </div>
    )

  const face = c?.card_faces?.[0]
  return (
    <section aria-label="Commander des Tages" className="relative overflow-hidden rounded-3xl border border-line bg-surface">
      {id && <img src={imageById(id, 'art_crop')} alt="" className="absolute inset-0 h-full w-full scale-105 object-cover object-[center_30%] opacity-60" />}
      <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/85 to-bg/30" />
      <div className="absolute inset-0 bg-gradient-to-t from-bg/80 via-transparent to-transparent" />
      <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center md:p-7">
        <div className="mx-auto w-32 shrink-0 sm:mx-0 sm:w-40 md:w-48">
          <CardImage card={{ name: pick.name, id, image: id ? imageById(id, 'normal') : undefined, scryfall: c }} onClick={() => navigate(href)} eager />
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gold">
            {personal ? <Sparkles size={14} /> : <CalendarDays size={14} />}
            {personal ? 'Dein Commander des Tages' : 'Commander des Tages'}
            {personal && pick.percent != null && <span className="rounded-full bg-gold/15 px-2 py-0.5 normal-case tracking-normal text-gold-2 ring-1 ring-gold/30">{pick.percent} % Match</span>}
          </div>
          <h2 className="text-2xl font-semibold leading-tight tracking-tight md:text-3xl">
            <Link to={href} className="hover:text-gold-2">{pick.name}</Link>
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            {c && <ManaCost cost={face?.mana_cost ?? c.mana_cost} size={16} />}
            {c && <span className="truncate">{face?.type_line ?? c.type_line}</span>}
          </div>
          {c && (
            <div className="mt-3 line-clamp-3 max-w-xl sm:line-clamp-4 text-sm leading-relaxed text-ink-2">
              <OracleText text={face?.oracle_text ?? c.oracle_text} />
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            {c && <ColorPips colors={c.color_identity as Color[]} size={15} />}
            {pick.numDecks ? <span>{formatDecks(pick.numDecks)}</span> : null}
            {personal && pick.reason && <span className="text-ink-2">· {pick.reason}</span>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link to={href} className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold px-4 text-sm font-semibold text-on-gold">
              <Crown size={16} /> Decks & Karten ansehen
            </Link>
            <button type="button" disabled={!c} onClick={build} className="inline-flex h-10 items-center gap-2 rounded-xl bg-surface-3/90 px-4 text-sm font-medium ring-1 ring-white/10 backdrop-blur transition hover:bg-surface-3 disabled:opacity-50">
              <Plus size={16} /> Deck bauen
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Side list: more commanders that fit the user's decks. */
export function MatchList({ daily }: { daily: ReturnType<typeof useDailyCommander> }) {
  if (!daily.personal || !daily.others.length) return null
  return (
    <div className="rounded-2xl border border-line bg-surface p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles size={14} className="text-gold" /> Passt auch zu dir
        </div>
        <Link to="/discover?tab=foryou" className="flex items-center gap-1 text-xs text-gold hover:underline">
          Mehr <ArrowRight size={12} />
        </Link>
      </div>
      <ul className="space-y-1">
        {daily.others.map((m) => (
          <li key={m.name}>
            <Link to={`/commander/${edhrecSlug(m.name)}?name=${encodeURIComponent(m.name)}`} className="group flex items-center gap-3 rounded-xl p-1.5 hover:bg-white/5">
              {m.id ? (
<img src={imageById(m.id, 'art_crop')} alt="" loading="lazy" className="h-10 w-14 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="h-10 w-14 shrink-0 rounded-lg bg-surface-3" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium group-hover:text-gold-2">{m.name}</span>
                {m.reason && <span className="block truncate text-[11px] text-muted">{m.reason}</span>}
              </span>
              {m.percent != null && <span className="shrink-0 text-xs font-semibold text-gold-2">{m.percent} %</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
