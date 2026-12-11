/**
 * "Neues Spiel": seats (you + 1–3 AI opponents), decks, starting player, options.
 */
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { clsx } from 'clsx'
import { Dices, Pencil, Play, Plus, Shuffle, Sparkles, UserRound, Users, Zap } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner, Toggle } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/Sheet'
import { toast } from '@/components/ui/toast'
import { ColorPips } from '@/components/cards/ColorPips'
import { CardImage } from '@/components/cards/CardImage'
import { deckColorIdentity, deckCount, useDecks, type Deck } from '@/store/decks'
import { DIFFICULTIES, PERSONALITIES, usePlayers, type PlayerProfile } from '@/store/players'
import { useSettings } from '@/store/settings'
import type { LobbySetup, SeatSetup } from '@/game/setups'
import { DeckLinksButton, ProfileAvatar, deckArt } from './common'
import { DeckPicker } from './DeckPicker'
import { PlayerEditor } from './Roster'
import { createAiPlayer, ensureRoster, fillProfiles, generateDeck, resizeSeats } from './lobby'

export function Lobby({
  setup,
  onChange,
  onStart,
  onQuick,
}: {
  setup: LobbySetup
  onChange: (s: LobbySetup) => void
  onStart: (s: LobbySetup) => void
  onQuick: () => void
}) {
  const decks = useDecks((s) => s.decks)
  const me = usePlayers((s) => s.me)
  const roster = usePlayers((s) => s.players)
  const speed = useSettings((s) => s.gameSpeed)
  const setSettings = useSettings((s) => s.set)
  const [picker, setPicker] = useState<number | null>(null)
  const [playerPick, setPlayerPick] = useState<number | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [busySeat, setBusySeat] = useState<number | null>(null)
  const [starterBusy, setStarterBusy] = useState(false)

  const seats = setup.seats
  const profileOf = (id: string): PlayerProfile | undefined => (id === 'me' ? me : roster.find((p) => p.id === id))
  const deckOf = (id: string): Deck | undefined => decks.find((d) => d.id === id)
  const setSeat = (i: number, patch: Partial<SeatSetup>) => onChange({ ...setup, seats: seats.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  const usedCommanders = seats.map((s) => deckOf(s.deckId)?.commanders[0]?.name).filter(Boolean) as string[]

  const problems = useMemo(() => {
    const out: string[] = []
    seats.forEach((s, i) => {
      const p = i === 0 ? me : roster.find((r) => r.id === s.profileId)
      if (!p) out.push(`Platz ${i + 1}: Spieler fehlt`)
      else if (!deckOf(s.deckId)) out.push(`${i === 0 ? 'Du brauchst' : `${p.name} braucht`} ein Deck`)
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seats, decks, roster, me])

  const setOpponents = (n: number) => {
    ensureRoster(n)
    onChange({ ...setup, seats: fillProfiles(resizeSeats(seats, n)), startingSeat: setup.startingSeat > n ? -1 : setup.startingSeat })
  }

  const randomDeck = async (i: number) => {
    setBusySeat(i)
    try {
      const deck = await generateDeck(undefined, usedCommanders)
      setSeat(i, { deckId: deck.id })
      toast.success(`„${deck.name}“ erstellt`)
    } catch (e) {
      toast.error(`EDHREC-Deck fehlgeschlagen: ${e instanceof Error ? e.message : e}`)
    } finally {
      setBusySeat(null)
    }
  }

  const starter = async () => {
    setStarterBusy(true)
    try {
      const deck = await generateDeck()
      setSeat(0, { deckId: deck.id })
      toast.success(`Starterdeck „${deck.name}“ ist bereit`)
    } catch (e) {
      toast.error(`Starterdeck fehlgeschlagen: ${e instanceof Error ? e.message : e}`)
    } finally {
      setStarterBusy(false)
    }
  }

  return (
    <section aria-labelledby="lobby-title">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="lobby-title" className="text-xl font-semibold tracking-tight md:text-2xl">
            Neues Spiel
          </h2>
          <p className="mt-0.5 text-sm text-muted">Commander, bis zu vier Spieler – du gegen die KI.</p>
        </div>
        <Segmented
          value={String(seats.length - 1)}
          onChange={(v) => setOpponents(Number(v))}
          layoutId="lobby-opps"
          options={[
            { value: '1', label: '1 Gegner' },
            { value: '2', label: '2 Gegner' },
            { value: '3', label: '3 Gegner' },
          ]}
        />
      </div>

      {decks.length === 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-4 flex flex-col items-start gap-3 overflow-hidden rounded-2xl bg-gradient-to-br from-gold/15 via-surface to-surface p-4 ring-1 ring-gold/30 sm:flex-row sm:items-center"
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gold/20 text-gold-2">
            <Sparkles size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-semibold">Noch kein Deck? Kein Problem.</div>
            <p className="text-sm text-muted">Hol dir mit einem Klick die Durchschnittsliste eines beliebten Commanders von EDHREC – oder baue dein eigenes Deck.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<Sparkles size={16} />} loading={starterBusy} onClick={starter}>
              Starterdeck von EDHREC holen
            </Button>
            <Link to="/decks">
              <Button variant="ghost">Deck bauen</Button>
            </Link>
          </div>
        </motion.div>
      )}

      <div className={clsx('grid gap-3', seats.length === 2 ? 'sm:grid-cols-2' : seats.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-4')}>
        <AnimatePresence initial={false}>
          {seats.map((seat, i) => (
            <motion.div key={i} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.18 }}>
              <SeatCard
                index={i}
                profile={profileOf(seat.profileId)}
                deck={deckOf(seat.deckId)}
                starting={setup.startingSeat === i}
                busy={busySeat === i}
                onPickDeck={() => setPicker(i)}
                onRandomDeck={() => randomDeck(i)}
                onPickPlayer={i > 0 ? () => setPlayerPick(i) : undefined}
                onEditPlayer={() => setEditing(i === 0 ? 'me' : seat.profileId)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
          <div>
            <div className="mb-2 text-xs font-medium text-muted">Wer beginnt?</div>
            <div className="flex flex-wrap gap-1.5">
              <StartChip active={setup.startingSeat < 0} onClick={() => onChange({ ...setup, startingSeat: -1 })}>
                <Shuffle size={13} /> Zufall
              </StartChip>
              {seats.map((s, i) => {
                const p = profileOf(s.profileId)
                return (
                  <StartChip key={i} active={setup.startingSeat === i} onClick={() => onChange({ ...setup, startingSeat: i })}>
                    {p && <ProfileAvatar profile={p} size={18} />}
                    {i === 0 ? 'Du' : (p?.name ?? `Platz ${i + 1}`)}
                  </StartChip>
                )
              })}
            </div>
          </div>
          <div className="grid gap-x-6 sm:grid-cols-2">
            <Toggle
              checked={setup.autoPass}
              onChange={(v) => onChange({ ...setup, autoPass: v })}
              label="Automatisch weiter"
              description="Du bekommst Priorität nur, wenn du etwas tun kannst."
            />
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5">
              <span>
                <span className="block text-sm font-medium">Tempo der KI</span>
                <span className="block text-xs text-muted">Wie schnell Gegner ihre Züge spielen.</span>
              </span>
              <Segmented
                size="sm"
                value={speed}
                onChange={(v) => setSettings({ gameSpeed: v })}
                layoutId="lobby-speed"
                options={[
                  { value: 'slow', label: 'Ruhig' },
                  { value: 'normal', label: 'Normal' },
                  { value: 'fast', label: 'Schnell' },
                ]}
              />
            </div>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-2 rounded-2xl bg-surface p-4 ring-1 ring-line lg:w-72">
          <Button variant="primary" size="lg" icon={<Play size={18} />} disabled={problems.length > 0} onClick={() => onStart(setup)} className="w-full">
            Spiel starten
          </Button>
          {problems.length > 0 ? (
            <p className="text-center text-xs text-muted">{problems[0]}</p>
          ) : (
            <p className="text-center text-xs text-muted">
              {seats.length} Spieler · {setup.startingSeat < 0 ? 'zufälliger Start' : `${setup.startingSeat === 0 ? 'du beginnst' : `${profileOf(seats[setup.startingSeat]?.profileId)?.name} beginnt`}`}
            </p>
          )}
          <Button variant="ghost" size="sm" icon={<Zap size={14} />} onClick={onQuick}>
            Schnelles Spiel – alles automatisch
          </Button>
        </div>
      </div>

      <DeckPicker
        open={picker !== null}
        onClose={() => setPicker(null)}
        value={picker !== null ? seats[picker]?.deckId : undefined}
        title={picker === 0 ? 'Dein Deck' : `Deck für ${profileOf(seats[picker ?? 0]?.profileId)?.name ?? 'Gegner'}`}
        avoidCommanders={usedCommanders}
        onPick={(id) => picker !== null && setSeat(picker, { deckId: id })}
      />
      <PlayerPickSheet
        open={playerPick !== null}
        onClose={() => setPlayerPick(null)}
        current={playerPick !== null ? seats[playerPick]?.profileId : undefined}
        taken={seats.map((s) => s.profileId)}
        onPick={(p) => {
          if (playerPick === null) return
          const decksNow = useDecks.getState().decks
          const keepDeck = seats[playerPick].deckId
          setSeat(playerPick, { profileId: p.id, deckId: p.deckId && decksNow.some((d) => d.id === p.deckId) ? p.deckId : keepDeck })
          setPlayerPick(null)
        }}
      />
      <PlayerEditor profileId={editing} onClose={() => setEditing(null)} />
    </section>
  )
}

function StartChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        'flex h-8 items-center gap-1.5 rounded-full px-3 text-sm transition',
        active ? 'bg-gold/15 text-gold-2 ring-1 ring-gold/50' : 'bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

function SeatCard({
  index,
  profile,
  deck,
  starting,
  busy,
  onPickDeck,
  onRandomDeck,
  onPickPlayer,
  onEditPlayer,
}: {
  index: number
  profile?: PlayerProfile
  deck?: Deck
  starting: boolean
  busy: boolean
  onPickDeck: () => void
  onRandomDeck: () => void
  onPickPlayer?: () => void
  onEditPlayer: () => void
}) {
  const art = deckArt(deck)
  const isMe = index === 0
  return (
    <div
      className="relative flex h-full min-h-[176px] flex-col overflow-hidden rounded-2xl bg-surface ring-1 ring-line sm:min-h-[214px]"
      style={profile ? { boxShadow: `inset 0 2px 0 ${profile.color}aa` } : undefined}
    >
      {art && <img src={art} alt="" className="absolute inset-0 h-full w-full object-cover opacity-35" />}
      <div className="absolute inset-0 bg-gradient-to-b from-surface/40 via-surface/80 to-surface" />
      <div className="relative flex items-center gap-3 p-3">
        {profile ? <ProfileAvatar profile={profile} size={44} ring /> : <span className="grid h-11 w-11 place-items-center rounded-full bg-surface-3 text-muted"><UserRound size={18} /></span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold">{isMe ? `${profile?.name && profile.name !== 'Du' ? profile.name : 'Du'}` : (profile?.name ?? 'Spieler wählen')}</span>
            {starting && <span className="rounded-full bg-gold/20 px-1.5 text-[10px] font-semibold text-gold-2">beginnt</span>}
          </div>
          <div className="truncate text-xs text-muted">
            {isMe ? 'Mensch' : profile ? `${PERSONALITIES[profile.personality].label} · ${DIFFICULTIES[profile.difficulty].label}` : 'KI-Gegner'}
          </div>
        </div>
        <div className="flex shrink-0">
          {onPickPlayer && (
            <button onClick={onPickPlayer} title="Anderen Spieler wählen" aria-label="Anderen Spieler wählen" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink">
              <Users size={15} />
            </button>
          )}
          {profile && (
            <button onClick={onEditPlayer} title="Spieler bearbeiten" aria-label="Spieler bearbeiten" className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-white/8 hover:text-ink">
              <Pencil size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="relative mt-auto flex flex-col gap-2 p-3 pt-0">
        {deck ? (
          <div className="group flex min-w-0 items-end gap-2.5 rounded-xl text-left">
            {deck.commanders[0]?.image && (
              <CardImage
                favArt={false}
                card={{ name: deck.commanders[0].name, image: deck.commanders[0].image, backImage: deck.commanders[0].backImage, id: deck.commanders[0].id, typeLine: deck.commanders[0].typeLine, custom: deck.commanders[0].custom }}
                className="w-14 shrink-0"
              />
            )}
            <button onClick={onPickDeck} className="min-w-0 pb-0.5 text-left">
              <span className="block truncate text-sm font-semibold group-hover:text-gold-2">{deck.name}</span>
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <ColorPips colors={deckColorIdentity(deck)} size={12} />
                <span className="tabular-nums">{deckCount(deck)} Karten</span>
              </span>
            </button>
          </div>
        ) : (
          <button
            onClick={onPickDeck}
            className="flex h-[78px] items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-sm text-ink-2 transition hover:border-gold/50 hover:bg-gold/5 hover:text-ink"
          >
            <Plus size={16} /> Deck wählen
          </button>
        )}
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={onPickDeck} className="flex-1">
            {deck ? 'Deck ändern' : 'Auswählen'}
          </Button>
          <Button size="sm" variant="secondary" onClick={onRandomDeck} disabled={busy} title="Zufälliges Top-Deck von EDHREC generieren" aria-label="Zufälliges EDHREC-Deck">
            {busy ? <Spinner className="h-4 w-4" /> : <Dices size={15} />}
          </Button>
          {deck && <DeckLinksButton deck={deck} />}
        </div>
      </div>
    </div>
  )
}

function PlayerPickSheet({
  open,
  onClose,
  current,
  taken,
  onPick,
}: {
  open: boolean
  onClose: () => void
  current?: string
  taken: string[]
  onPick: (p: PlayerProfile) => void
}) {
  const roster = usePlayers((s) => s.players)
  const decks = useDecks((s) => s.decks)
  return (
    <Sheet open={open} onClose={onClose} title="Gegner wählen" side="center">
      <div className="flex flex-col gap-1">
        {roster
          .filter((p) => p.kind === 'ai')
          .map((p) => {
            const busy = taken.includes(p.id) && p.id !== current
            const pref = decks.find((d) => d.id === p.deckId)
            return (
              <button
                key={p.id}
                disabled={busy}
                onClick={() => onPick(p)}
                className={clsx('flex items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/5 disabled:opacity-40', p.id === current && 'bg-gold/10 ring-1 ring-gold/40')}
              >
                <ProfileAvatar profile={p} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {PERSONALITIES[p.personality].label} · {DIFFICULTIES[p.difficulty].label}
                    {pref ? ` · ${pref.name}` : ''}
                  </span>
                </span>
                {busy && <span className="text-xs text-muted">spielt schon</span>}
              </button>
            )
          })}
        <button
          onClick={() => onPick(createAiPlayer())}
          className="mt-1 flex items-center gap-3 rounded-xl border border-dashed border-line-strong p-2 text-left text-sm text-ink-2 transition hover:border-gold/50 hover:text-ink"
        >
          <span className="grid h-10 w-10 place-items-center rounded-full bg-surface-3">
            <Plus size={16} />
          </span>
          Neuen KI-Spieler anlegen
        </button>
      </div>
    </Sheet>
  )
}
