import { RefreshCw, WifiOff } from 'lucide-react'
import { clsx } from 'clsx'
import { Button } from './Button'

export function ErrorState({ error, onRetry, className, compact = false }: { error?: Error | string; onRetry?: () => void; className?: string; compact?: boolean }) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine
  const msg = offline ? 'Du bist offline. Sobald du wieder Internet hast, geht es weiter.' : 'Die Daten konnten gerade nicht geladen werden.'
  return (
    <div className={clsx('flex items-center gap-4 rounded-2xl border border-danger/25 bg-danger/5 text-sm', compact ? 'px-4 py-3' : 'flex-col px-6 py-10 text-center', className)}>
      <WifiOff size={compact ? 18 : 28} className="shrink-0 text-[#ff8a87]" />
      <div className={clsx(!compact && 'space-y-1')}>
        <div className="font-medium">{msg}</div>
        {error && !compact && <div className="text-xs text-muted">{typeof error === 'string' ? error : error.message}</div>}
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" icon={<RefreshCw size={14} />} onClick={onRetry} className={compact ? 'ml-auto' : ''}>
          Nochmal
        </Button>
      )}
    </div>
  )
}
