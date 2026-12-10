/**
 * "Spieler": your profile + AI opponents (name, avatar, colour, personality, difficulty,
 * preferred deck) with win statistics. PlayerEditor is also used from the lobby.
 */
import { useEffect, useState } from 'react'
import { clsx } from 'clsx'
import { motion } from 'motion/react'
import { Check, Dices, Plus, Trash2, Trophy, X } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { SearchInput, Segmented, Spinner, TextInput } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { listVariants, itemVariants } from '@/components/ui/motion'
import { cardImage, getRandomCard, searchCards, type ScryfallCard } from '@/lib/scryfall'
import { useDecks } from '@/store/decks'
import { DIFFICULTIES, PERSONALITIES, PLAYER_COLORS, usePlayers, type PlayerProfile } from '@/store/players'
import type { Difficulty, Personality } from '@/engine/types'
import { DeckRow, ProfileAvatar, pct } from './common'
import { DeckPicker } from './DeckPicker'
import { createAiPlayer } from './lobby'

export function RosterSection() {
  const me = usePlayers((s) => s.me)
  const players = usePlayers((s) => s.players)
  const decks = useDecks((s) => s.decks)
  const [editing, setEditing] = useState<string | null>(null)
  const all = [me, ...players.filter((p) => p.kind === 'ai')]

  return (
    <section aria-label="Spieler">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight md:text-2xl">Spieler</h2>
          <p className="mt-0.5 text-sm text-muted">Deine KI-Gegner – jeder mit eigenem Stil, Avatar und Lieblingsdeck.</p>
        </div>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing(createAiPlayer().id)}>
          Neuer Spieler
        </Button>
      </div>
      <motion.div variants={listVariants} initial="hidden" animate="show" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {all.map((p) => {
          const deck = decks.find((d) => d.id === p.deckId)
          const rate = pct(p.stats.wins, p.stats.games)
          return (
            <motion.button
              key={p.id}
              variants={itemVariants}
              onClick={() => setEditing(p.id)}
              className="group relative flex flex-col overflow-hidden rounded-2xl bg-surface text-left ring-1 ring-line transition hover:ring-line-strong"
            >
              <div className="relative h-24 overflow-hidden">
                {p.avatar ? (
                  <img src={p.avatar} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-70 transition duration-500 group-hover:scale-105" />
                ) : (
                  <div className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${p.color}55, transparent)` }} />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/30 to-transparent" />
                <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: p.color }} />
              </div>
              <div className="relative -mt-8 flex items-end gap-3 px-3">
                <ProfileAvatar profile={p} size={52} ring />
                <div className="min-w-0 pb-0.5">
                  <div className="truncate font-semibold">{p.kind === 'human' ? (p.name && p.name !== 'Du' ? `${p.name} (du)` : 'Du') : p.name}</div>
                  <div className="truncate text-xs text-muted">{p.kind === 'human' ? 'Mensch' : `${PERSONALITIES[p.personality].label} · ${DIFFICULTIES[p.difficulty].label}`}</div>
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-2 p-3">
                {deck ? (
                  <div className="truncate text-xs text-ink-2">Lieblingsdeck: {deck.name}</div>
                ) : (
                  <div className="text-xs text-muted">{p.kind === 'human' ? (p.bio ?? 'Bereit für die nächste Partie.') : 'Spielt jedes Deck.'}</div>
                )}
                <div className="mt-auto flex items-center gap-3 text-xs text-muted">
                  <span className="flex items-center gap-1">
                    <Trophy size={12} className="text-gold" /> {p.stats.wins}/{p.stats.games}
                  </span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                    <span className="block h-full rounded-full" style={{ width: `${rate}%`, background: p.color }} />
                  </span>
                  <span className="tabular-nums">{p.stats.games ? `${rate}%` : '–'}</span>
                </div>
              </div>
            </motion.button>
          )
        })}
        <motion.button
          variants={itemVariants}
          onClick={() => setEditing(createAiPlayer().id)}
          className="flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong text-ink-2 transition hover:border-gold/50 hover:bg-gold/5 hover:text-ink"
        >
          <Plus size={20} /> Neuer KI-Spieler
        </motion.button>
      </motion.div>
      <PlayerEditor profileId={editing} onClose={() => setEditing(null)} />
    </section>
  )
}

/** Edit sheet for a profile ('me' or a roster id). Changes apply immediately. */
export function PlayerEditor({ profileId, onClose }: { profileId: string | null; onClose: () => void }) {
  const me = usePlayers((s) => s.me)
  const players = usePlayers((s) => s.players)
  const update = usePlayers((s) => s.updatePlayer)
  const remove = usePlayers((s) => s.deletePlayer)
  const decks = useDecks((s) => s.decks)
  const profile = profileId === 'me' ? me : players.find((p) => p.id === profileId)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [deckOpen, setDeckOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setAvatarOpen(false)
    setConfirmDelete(false)
  }, [profileId])

  if (!profile) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const isAi = profile.kind === 'ai'
  const set = (patch: Partial<PlayerProfile>) => update(profile.id, patch)
  const deck = decks.find((d) => d.id === profile.deckId)

  return (
    <Sheet
      open={!!profileId}
      onClose={onClose}
      title={isAi ? 'KI-Spieler' : 'Dein Profil'}
      footer={
        <div className="flex items-center justify-between gap-2">
          {isAi ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  icon={<Trash2 size={14} />}
                  onClick={() => {
                    const copy = profile
                    remove(profile.id)
                    onClose()
                    toast.info(`${copy.name} entfernt`, { label: 'Rückgängig', onClick: () => usePlayers.setState((s) => ({ players: [...s.players, copy] })) })
                  }}
                >
                  Wirklich löschen
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Abbrechen
                </Button>
              </div>
            ) : (
              <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setConfirmDelete(true)}>
                Löschen
              </Button>
            )
          ) : (
            <span />
          )}
          <Button variant="primary" icon={<Check size={16} />} onClick={onClose}>
            Fertig
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          <button onClick={() => setAvatarOpen((o) => !o)} className="group relative rounded-full" aria-label="Avatar ändern">
            <ProfileAvatar profile={profile} size={76} ring />
            <span className="absolute inset-0 grid place-items-center rounded-full bg-black/55 text-xs font-medium opacity-0 transition group-hover:opacity-100">Ändern</span>
          </button>
          <div className="min-w-0 flex-1">
            <label className="mb-1 block text-xs font-medium text-muted" htmlFor="pe-name">
              Name
            </label>
            <TextInput id="pe-name" value={profile.name} maxLength={24} onChange={(e) => set({ name: e.target.value })} placeholder="Name" />
          </div>
        </div>

        {avatarOpen && (
          <AvatarPicker
            current={profile.avatar}
            onPick={(c) => {
              set({ avatar: cardImage(c, 'art_crop'), avatarCard: c.name })
              setAvatarOpen(false)
            }}
            onClear={() => {
              set({ avatar: undefined, avatarCard: undefined })
              setAvatarOpen(false)
            }}
          />
        )}

        <div>
          <div className="mb-2 text-xs font-medium text-muted">Farbe</div>
          <div className="flex flex-wrap gap-2">
            {PLAYER_COLORS.map((c) => (
              <button
                key={c}
                aria-label={`Farbe ${c}`}
                onClick={() => set({ color: c })}
                className={clsx('grid h-9 w-9 place-items-center rounded-full ring-2 transition', profile.color === c ? 'ring-white' : 'ring-transparent hover:ring-white/40')}
                style={{ background: c }}
              >
                {profile.color === c && <Check size={15} className="text-[#0b0d12]" />}
              </button>
            ))}
          </div>
        </div>

        {isAi && (
          <>
            <div>
              <div className="mb-2 text-xs font-medium text-muted">Persönlichkeit</div>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(PERSONALITIES) as Personality[]).map((k) => (
                  <button
                    key={k}
                    onClick={() => set({ personality: k })}
                    className={clsx(
                      'rounded-xl p-3 text-left ring-1 transition',
                      profile.personality === k ? 'bg-gold/10 ring-gold/50' : 'bg-surface-2 ring-line hover:ring-line-strong',
                    )}
                  >
                    <div className="text-sm font-semibold">{PERSONALITIES[k].label}</div>
                    <div className="mt-0.5 text-xs leading-snug text-muted">{PERSONALITIES[k].desc}</div>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-2 text-xs font-medium text-muted">Schwierigkeit</div>
              <Segmented
                value={profile.difficulty}
                onChange={(v: Difficulty) => set({ difficulty: v })}
                layoutId="pe-diff"
                className="w-full"
                options={(Object.keys(DIFFICULTIES) as Difficulty[]).map((k) => ({ value: k, label: DIFFICULTIES[k].label }))}
              />
              <p className="mt-1.5 text-xs text-muted">{DIFFICULTIES[profile.difficulty].desc}</p>
            </div>
          </>
        )}

        <div>
          <div className="mb-2 text-xs font-medium text-muted">{isAi ? 'Lieblingsdeck (wird in der Lobby vorgeschlagen)' : 'Bevorzugtes Deck'}</div>
          {deck ? (
            <DeckRow
              deck={deck}
              onClick={() => setDeckOpen(true)}
              className="bg-surface-2 ring-1 ring-line"
              right={
                <button
                  aria-label="Lieblingsdeck entfernen"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ deckId: undefined })
                  }}
                  className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink"
                >
                  <X size={15} />
                </button>
              }
            />
          ) : (
            <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={() => setDeckOpen(true)}>
              Deck festlegen
            </Button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 p-3 text-center ring-1 ring-line">
          <Stat label="Spiele" value={profile.stats.games} />
          <Stat label="Siege" value={profile.stats.wins} />
          <Stat label="Siegquote" value={profile.stats.games ? `${pct(profile.stats.wins, profile.stats.games)}%` : '–'} />
        </div>
      </div>
      <DeckPicker open={deckOpen} onClose={() => setDeckOpen(false)} value={profile.deckId} onPick={(id) => set({ deckId: id })} title={`Lieblingsdeck für ${profile.name}`} />
    </Sheet>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted">{label}</div>
    </div>
  )
}

const AVATAR_SUGGESTIONS = ['Planeswalker', 'Drache', 'Vampir', 'Elf', 'Engel', 'Zauberer']
const SUGGESTION_QUERY: Record<string, string> = {
  Planeswalker: 't:planeswalker',
  Drache: 't:dragon t:legendary',
  Vampir: 't:vampire t:legendary',
  Elf: 't:elf t:legendary',
  Engel: 't:angel t:legendary',
  Zauberer: 't:wizard t:legendary',
}

/** Search Scryfall art crops (any card name or Scryfall query). */
function AvatarPicker({ current, onPick, onClear }: { current?: string; onPick: (c: ScryfallCard) => void; onClear: () => void }) {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('t:planeswalker')
  const [cards, setCards] = useState<ScryfallCard[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [rolling, setRolling] = useState(false)

  useEffect(() => {
    const t = window.setTimeout(() => {
      const s = q.trim()
      if (s.length >= 2) setQuery(s)
    }, 350)
    return () => window.clearTimeout(t)
  }, [q])

  useEffect(() => {
    let alive = true
    setLoading(true)
    searchCards(`${query} has:art -is:digital`, { unique: 'art', order: 'edhrec' })
      .then((r) => alive && setCards(r.data.filter((c) => cardImage(c, 'art_crop')).slice(0, 30)))
      .catch(() => alive && setCards([]))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [query])

  const roll = async () => {
    setRolling(true)
    try {
      onPick(await getRandomCard('is:commander has:art'))
    } catch {
      toast.error('Kein Zufallsbild erhalten')
    } finally {
      setRolling(false)
    }
  }

  return (
    <div className="rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
      <div className="mb-2 flex items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Karte suchen, z. B. „Liliana“" wrapperClassName="flex-1" />
        <Button variant="secondary" size="md" onClick={roll} loading={rolling} icon={!rolling ? <Dices size={16} /> : undefined} aria-label="Zufälliger Avatar" title="Zufälliger Avatar" />
      </div>
      <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
        {AVATAR_SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => {
              setQ('')
              setQuery(SUGGESTION_QUERY[s])
            }}
            className={clsx('h-7 shrink-0 rounded-full px-3 text-xs ring-1 transition', query === SUGGESTION_QUERY[s] ? 'bg-gold/15 text-gold-2 ring-gold/40' : 'text-ink-2 ring-line hover:text-ink')}
          >
            {s}
          </button>
        ))}
        {current && (
          <button onClick={onClear} className="h-7 shrink-0 rounded-full px-3 text-xs text-muted ring-1 ring-line hover:text-ink">
            Kein Bild
          </button>
        )}
      </div>
      {loading && !cards ? (
        <div className="grid place-items-center py-8">
          <Spinner />
        </div>
      ) : cards && cards.length ? (
        <div className={clsx('grid max-h-72 grid-cols-4 gap-2 overflow-y-auto pr-1 transition sm:grid-cols-5', loading && 'opacity-60')}>
          {cards.map((c) => {
            const art = cardImage(c, 'art_crop')!
            return (
              <button
                key={c.id}
                title={c.name}
                onClick={() => onPick(c)}
                className={clsx('relative aspect-square overflow-hidden rounded-full ring-2 transition hover:scale-105', current === art ? 'ring-gold' : 'ring-transparent hover:ring-white/40')}
              >
                <img src={art} alt={c.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              </button>
            )
          })}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted">Nichts gefunden.</p>
      )}
    </div>
  )
}
