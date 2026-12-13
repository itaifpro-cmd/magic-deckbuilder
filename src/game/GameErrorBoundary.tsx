/**
 * Keeps a single failing part of the game screen from blanking the whole page: shows a small
 * notice instead and tries again with the next game state (`resetKey`) or on request.
 */
import { Component, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'

interface Props {
  /** changes with every game state – a new state gets a fresh attempt */
  resetKey: unknown
  children: ReactNode
}

interface State {
  error: Error | null
  key: unknown
}

export class GameErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.key) return { key: props.resetKey, error: null }
    return null
  }

  componentDidCatch(error: Error) {
    console.error('Spielansicht:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    const retry = () => this.setState({ error: null })
    return (
      <div className="grid h-dvh place-items-center bg-bg p-6 text-center">
        <div className="space-y-3">
          <p className="text-ink-2">Die Anzeige ist kurz durcheinandergeraten. Die Partie ist gespeichert.</p>
          <button onClick={retry} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold px-4 py-2 text-sm font-semibold text-on-gold">
            <RefreshCw size={15} /> Weiter spielen
          </button>
        </div>
      </div>
    )
  }
}
