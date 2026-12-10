/**
 * "Verlauf": finished matches, win rates per player and per commander.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Clock, Crown, Eye, History as HistoryIcon, RotateCcw, Trophy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState, Segmented } from '@/components/ui/controls'
import { listVariants, itemVariants } from '@/components/ui/motion'
import { useGames, type MatchRecord } from '@/store/games'
import { usePlayers } from '@/store/players'
import { useDecks } from '@/store/decks'
import { useSetups, type LobbySetup } from '@/game/setups'
import { ProfileAvatar, formatDuration, namedImage, pct, relativeTime } from './common'

export function HistorySection({ onRematch }: { onRematch: (s: LobbySetup) => void }) {
  const history = useGames((s) => s.history)
  const saves = useGames((s) => s.saves)
  const me = usePlayers((s) => s.me)
  const roster = usePlayers((s) => s.players)
  const decks = useDecks((s) => s.decks)
  const byGame = useSetups((s) => s.byGame)
  const [view, setView] = useState<'games' | 'players' | 'commanders'>('games')

  const profiles = useMemo(() => [me, ...roster], [me, roster])
  const stats = useMemo(() => {
    const mine = history.filter((h) => h.players.some((p) => p.profileId === 'me'))
    const myWins = mine.filter((h) => h.winnerProfileId === 'me').length
    const players = new Map<string, { name: string; games: number; wins: number; placeSum: number }>()
    const commanders = new Map<string, { games: number; wins: number; mine: number }>()
    for (const h of history) {
      for (const p of h.players) {
        const e = players.get(p.profileId) ?? { name: p.name, games: 0, wins: 0, placeSum: 0 }
        e.games++
        e.placeSum += p.placement
        if (h.winnerProfileId === p.profileId) e.wins++
        players.set(p.profileId, e)
        if (p.commander) {
          const c = commanders.get(p.commander) ?? { games: 0, wins: 0, mine: 0 }
          c.games++
          if (h.winnerProfileId === p.profileId) c.wins++
          if (p.profileId === 'me') c.mine++
          commanders.set(p.commander, c)
        }
      }
    }
    return {
      total: history.length,
      myGames: mine.length,
      myWins,
      avgTurns: history.length ? Math.round(history.reduce((s, h) => s + h.turns, 0) / history.length) : 0,
      avgMs: history.length ? history.reduce((s, h) => s + h.durationMs, 0) / history.length : 0,
      players: [...players].map(([id, v]) => ({ id, ...v })).sort((a, b) => b.games - a.games),
      commanders: [...commanders].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.games - a.games || b.wins - a.wins),
    }
  }, [history])

  const rematchSetup = (h: MatchRecord): LobbySetup | undefined => {
    const s = byGame[h.id]
    if (!s) return undefined
    const ok = s.seats.every((seat) => decks.some((d) => d.id === seat.deckId) && (seat.profileId === 'me' || roster.some((r) => r.id === seat.profileId)))
    return ok ? s : undefined
  }

  if (!history.length) {
    return (
      <EmptyState
        icon={<HistoryIcon size={24} />}
        title="Noch keine beendeten Partien"
        text="Sobald du ein Spiel zu Ende gespielt hast, findest du hier Ergebnisse, Siegquoten und deine erfolgreichsten Commander."
      />
    )
  }

  return (
    <section aria-label="Verlauf">
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="Partien" value={stats.total} />
        <Kpi label="Deine Siege" value={`${stats.myWins}`} sub={stats.myGames ? `${pct(stats.myWins, stats.myGames)}% Siegquote` : undefined} accent />
        <Kpi label="Ø Züge" value={stats.avgTurns} />
        <Kpi label="Ø Dauer" value={formatDuration(stats.avgMs)} />
      </div>

      <Segmented
        value={view}
        onChange={setView}
        layoutId="history-view"
        className="mb-4"
        options={[
          { value: 'games', label: 'Partien' },
          { value: 'players', label: 'Spieler' },
          { value: 'commanders', label: 'Commander' },
        ]}
      />

      {view === 'games' && (
        <motion.ul variants={listVariants} initial="hidden" animate="show" className="flex flex-col gap-2">
          {history.slice(0, 60).map((h) => {
            const winner = h.players.find((p) => p.profileId === h.winnerProfileId)
            const won = h.winnerProfileId === 'me'
            const rs = rematchSetup(h)
            const save = saves.find((s) => s.id === h.id)
            return (
              <motion.li key={h.id} variants={itemVariants} className="flex flex-col gap-3 rounded-2xl bg-surface p-3 ring-1 ring-line sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', won ? 'bg-gold/15 text-gold-2' : 'bg-surface-3 text-muted')}>
                    <Trophy size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{won ? 'Sieg!' : winner ? `${winner.name} gewinnt` : 'Unentschieden'}</div>
                    <div className="flex items-center gap-2 text-xs text-muted">
                      <span>{relativeTime(h.date)}</span>
                      <span>· {h.turns} Züge</span>
                      <span className="flex items-center gap-0.5">
                        · <Clock size={11} /> {formatDuration(h.durationMs)}
                      </span>
                    </div>
                  </div>
                </div>
                <ol className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {h.players.map((p) => {
                    const prof = profiles.find((x) => x.id === p.profileId)
                    return (
                      <li
                        key={p.profileId}
                        title={`${p.placement}. ${p.name}${p.commander ? ` – ${p.commander}` : ''}`}
                        className={clsx('flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 text-xs ring-1', p.placement === 1 ? 'bg-gold/10 text-gold-2 ring-gold/40' : 'bg-surface-2 text-ink-2 ring-line')}
                      >
                        {p.commander ? (
                          <img src={namedImage(p.commander)} alt="" loading="lazy" className="h-6 w-6 rounded-full object-cover" />
                        ) : prof ? (
                          <ProfileAvatar profile={prof} size={24} />
                        ) : null}
                        <span className="font-semibold tabular-nums">{p.placement}.</span>
                        <span className="max-w-[7rem] truncate">{p.name}</span>
                      </li>
                    )
                  })}
                </ol>
                <div className="flex shrink-0 gap-1.5">
                  {save && (
                    <Link to={`/play/game/${h.id}`}>
                      <Button size="sm" variant="ghost" icon={<Eye size={14} />}>
                        Ansehen
                      </Button>
                    </Link>
                  )}
                  {rs && (
                    <Button size="sm" variant="secondary" icon={<RotateCcw size={14} />} onClick={() => onRematch(rs)}>
                      Revanche
                    </Button>
                  )}
                </div>
              </motion.li>
            )
          })}
        </motion.ul>
      )}

      {view === 'players' && (
        <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
          {stats.players.map((p, i) => {
            const prof = profiles.find((x) => x.id === p.id)
            const rate = pct(p.wins, p.games)
            return (
              <div key={p.id} className={clsx('flex items-center gap-3 px-3 py-2.5', i > 0 && 'border-t border-line')}>
                {prof ? <ProfileAvatar profile={prof} size={34} /> : <span className="h-[34px] w-[34px] rounded-full bg-surface-3" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.id === 'me' ? 'Du' : p.name}</div>
                  <div className="text-xs text-muted">
                    {p.games} Partien · Ø Platz {(p.placeSum / p.games).toFixed(1)}
                  </div>
                </div>
                <div className="hidden w-40 sm:block">
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                    <div className="h-full rounded-full" style={{ width: `${rate}%`, background: prof?.color ?? 'var(--color-gold)' }} />
                  </div>
                </div>
                <div className="w-20 text-right text-sm tabular-nums">
                  <span className="font-semibold">{rate}%</span>
                  <span className="ml-1 text-xs text-muted">
                    {p.wins}/{p.games}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {view === 'commanders' && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {stats.commanders.slice(0, 30).map((c) => (
            <div key={c.name} className="flex items-center gap-3 overflow-hidden rounded-2xl bg-surface p-2 pr-3 ring-1 ring-line">
              <img src={namedImage(c.name)} alt="" loading="lazy" className="h-12 w-16 shrink-0 rounded-lg bg-surface-3 object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 truncate text-sm font-medium">
                  {c.mine > 0 && <Crown size={12} className="shrink-0 text-gold" />}
                  <span className="truncate">{c.name}</span>
                </div>
                <div className="text-xs text-muted">
                  {c.games} Partien · {c.wins} Siege
                </div>
              </div>
              <div className="text-sm font-semibold tabular-nums">{pct(c.wins, c.games)}%</div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Kpi({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent?: boolean }) {
  return (
    <div className={clsx('rounded-2xl p-3 ring-1', accent ? 'bg-gradient-to-br from-gold/15 to-surface ring-gold/30' : 'bg-surface ring-line')}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-ink-2">{sub}</div>}
    </div>
  )
}
