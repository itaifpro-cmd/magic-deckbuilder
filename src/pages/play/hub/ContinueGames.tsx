/**
 * "Weiterspielen": saved, unfinished games (metadata from useGames, state in IndexedDB).
 */
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Play, Skull, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { useGames, type SavedGameMeta } from '@/store/games'
import { relativeTime } from './common'

export function ContinueGames() {
  const saves = useGames((s) => s.saves)
  const active = saves.filter((s) => s.status === 'active')
  if (!active.length) return null
  return (
    <section aria-labelledby="continue-title" className="mb-8">
      <div className="mb-3 flex items-end justify-between">
        <h2 id="continue-title" className="text-xl font-semibold tracking-tight md:text-2xl">
          Weiterspielen
        </h2>
        <span className="text-xs text-muted">{active.length === 1 ? '1 laufende Partie' : `${active.length} laufende Partien`}</span>
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 xl:grid-cols-3">
        <AnimatePresence initial={false}>
          {active.slice(0, 9).map((g) => (
            <SaveCard key={g.id} game={g} />
          ))}
        </AnimatePresence>
      </div>
    </section>
  )
}

function SaveCard({ game }: { game: SavedGameMeta }) {
  const nav = useNavigate()
  const remove = useGames((s) => s.removeSave)
  const [confirm, setConfirm] = useState(false)
  const arts = game.players.map((p) => p.commanderArt).filter(Boolean) as string[]
  const me = game.players.find((p) => p.isHuman)
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="relative flex w-[82vw] max-w-[360px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-surface ring-1 ring-line md:w-auto md:max-w-none"
    >
      <button onClick={() => nav(`/play/game/${game.id}`)} className="group relative h-28 overflow-hidden text-left" aria-label={`${game.title} fortsetzen`}>
        <div className="absolute inset-0 flex">
          {arts.length ? (
            arts.map((a, i) => <img key={i} src={a} alt="" loading="lazy" className="h-full min-w-0 flex-1 object-cover transition duration-500 group-hover:scale-105" />)
          ) : (
            <div className="flex-1 bg-gradient-to-br from-gold/20 to-surface" />
          )}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/40 to-transparent" />
        <div className="absolute bottom-2 left-3 right-3">
          <div className="truncate text-sm font-semibold">{game.title}</div>
          <div className="text-xs text-ink-2">
            Zug {game.turn} · {relativeTime(game.updatedAt)}
          </div>
        </div>
      </button>
      <div className="flex flex-wrap gap-1.5 px-3 pt-2">
        {game.players.map((p) => (
          <span
            key={p.profileId}
            className={clsx('flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 text-xs ring-1', p.isHuman ? 'bg-gold/10 ring-gold/30' : 'bg-surface-2 ring-line', p.eliminated && 'opacity-45')}
            title={`${p.name}${p.commander ? ` – ${p.commander}` : ''}`}
          >
            <span className="relative grid h-5 w-5 place-items-center overflow-hidden rounded-full text-[10px] font-bold text-[#0b0d12]" style={{ background: p.color }}>
              {p.avatar ? <img src={p.avatar} alt="" className="absolute inset-0 h-full w-full object-cover" /> : p.name.slice(0, 1)}
            </span>
            <span className="max-w-[5.5rem] truncate">{p.isHuman ? 'Du' : p.name}</span>
            {p.eliminated ? <Skull size={11} /> : <span className={clsx('font-semibold tabular-nums', p.life <= 10 && 'text-[#ff8a87]')}>{p.life}</span>}
          </span>
        ))}
      </div>
      <div className="mt-auto flex items-center gap-2 p-3">
        <Button variant="primary" size="sm" icon={<Play size={14} />} className="flex-1" onClick={() => nav(`/play/game/${game.id}`)}>
          Fortsetzen{me && !me.eliminated ? ` · ${me.life} Leben` : ''}
        </Button>
        {confirm ? (
          <>
            <Button variant="danger" size="sm" onClick={() => remove(game.id)}>
              Löschen
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
              Nein
            </Button>
          </>
        ) : (
          <button onClick={() => setConfirm(true)} aria-label="Partie löschen" title="Partie löschen" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink">
            <Trash2 size={15} />
          </button>
        )}
      </div>
    </motion.article>
  )
}
