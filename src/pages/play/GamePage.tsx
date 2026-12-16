import { useEffect } from 'react'
import { useParams, Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { useGameController, type GameController } from '@/game/useGameController'
import { useForgeController } from '@/forge/useForgeController'
import { isForgeGame } from '@/forge/store'
import { Board } from '@/game/board/Board'
import { ResultScreen } from '@/game/ResultScreen'
import { GameErrorBoundary } from '@/game/GameErrorBoundary'
import { Spinner } from '@/components/ui/controls'
import type { GameState } from '@/engine/types'
import '@/game/game.css'

export default function GamePage() {
  const { id = '' } = useParams()

  // no text selection / touch callouts while the game screen is open (Android long-press)
  useEffect(() => {
    document.body.classList.add('mf-game')
    return () => document.body.classList.remove('mf-game')
  }, [])

  return isForgeGame(id) ? <ForgeGame key={id} id={id} /> : <LocalGame key={id} id={id} />
}

function LocalGame({ id }: { id: string }) {
  return <GameView ctrl={useGameController(id)} />
}

function ForgeGame({ id }: { id: string }) {
  return <GameView ctrl={useForgeController(id)} loading="Verbinde mit Forge…" />
}

function GameView({ ctrl, loading = 'Lade Partie…' }: { ctrl: GameController; loading?: string }) {
  if (!ctrl.state) {
    return (
      <div className="game-root grid h-dvh select-none place-items-center bg-bg p-6 text-center">
        {ctrl.error ? (
          <div className="space-y-3">
            <p className="text-ink-2">{ctrl.error}</p>
            <Link to="/play" className="inline-flex items-center gap-2 text-gold-2 hover:underline">
              <ArrowLeft size={16} /> Zur Spielübersicht
            </Link>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-sm text-muted">
            <Spinner />
            {loading}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="game-root select-none">
      <GameErrorBoundary resetKey={ctrl.state}>
        <Board ctrl={ctrl as typeof ctrl & { state: GameState }} />
      </GameErrorBoundary>
      {ctrl.state.finished && <ResultScreen state={ctrl.state} />}
    </div>
  )
}
