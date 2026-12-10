/**
 * /play – continue saved games, set up a new game against the AI, manage AI players,
 * match history. Query params: ?deck=<id>&opponentDeck=<id>&opponents=<1-3>&tab=<spielen|spieler|verlauf>
 */
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Eye, History as HistoryIcon, Swords, Users, Zap } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/controls'
import { useGames } from '@/store/games'
import { useSetups, type LobbySetup } from '@/game/setups'
import { ContinueGames } from './hub/ContinueGames'
import { Lobby } from './hub/Lobby'
import { RosterSection } from './hub/Roster'
import { HistorySection } from './hub/History'
import { StartOverlay, useGameStarter } from './hub/StartOverlay'
import { fillProfiles, initialLobby } from './hub/lobby'

type Tab = 'spielen' | 'spieler' | 'verlauf'

export default function PlayHub() {
  const [params, setParams] = useSearchParams()
  const tab = (['spielen', 'spieler', 'verlauf'].includes(params.get('tab') ?? '') ? params.get('tab') : 'spielen') as Tab
  const [setup, setSetup] = useState<LobbySetup>(() => initialLobby(params))
  const starter = useGameStarter({ onSetup: setSetup })
  const historyCount = useGames((s) => s.history.length)

  // make sure every opponent seat has a (possibly auto-created) AI player
  useEffect(() => {
    setSetup((s) => ({ ...s, seats: fillProfiles(s.seats) }))
  }, [])
  // remember the draft so the lobby is pre-filled next time
  useEffect(() => {
    useSetups.getState().setLast(setup)
  }, [setup])

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params)
    if (t === 'spielen') next.delete('tab')
    else next.set('tab', t)
    setParams(next, { replace: true })
  }

  return (
    <Page>
      <PageTitle
        eyebrow="Commander gegen die KI"
        title="Spielen"
        subtitle="Wähle dein Deck, stell dir bis zu drei Gegner zusammen und los geht’s – alles per Drag & Drop."
        action={
          <div className="flex flex-wrap gap-2">
            <Link to="/play/game/demo">
              <Button variant="ghost" icon={<Eye size={16} />}>
                Demo-Brett
              </Button>
            </Link>
            <Button variant="primary" icon={<Zap size={16} />} onClick={() => starter.quick(setup)}>
              Schnelles Spiel
            </Button>
          </div>
        }
      />

      <Segmented
        value={tab}
        onChange={setTab}
        layoutId="play-tab"
        className="mb-6"
        options={[
          { value: 'spielen', label: 'Spielen', icon: <Swords size={14} /> },
          { value: 'spieler', label: 'Spieler', icon: <Users size={14} /> },
          { value: 'verlauf', label: historyCount ? `Verlauf (${historyCount})` : 'Verlauf', icon: <HistoryIcon size={14} /> },
        ]}
      />

      {tab === 'spielen' && (
        <>
          <ContinueGames />
          <Lobby setup={setup} onChange={setSetup} onStart={(s) => starter.start(s)} onQuick={() => starter.quick(setup)} />
        </>
      )}
      {tab === 'spieler' && <RosterSection />}
      {tab === 'verlauf' && <HistorySection onRematch={(s) => starter.start(s)} />}

      <StartOverlay status={starter.status} onClose={starter.close} />
    </Page>
  )
}
