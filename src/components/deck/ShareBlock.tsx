/** "Per Link teilen" for a deck – publishes a read-only snapshot (needs an account). */
import { useState } from 'react'
import { Link } from 'react-router'
import { Check, Link2, Link2Off, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAuth } from '@/store/auth'
import type { Deck } from '@/store/decks'

export function shareUrl(id: string) {
  return `${location.origin}${location.pathname}#/s/${id}`
}

export function ShareBlock({ deck }: { deck: Deck }) {
  const configured = useAuth((s) => s.configured)
  const user = useAuth((s) => s.user)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  if (!configured) return null

  const copyLink = async (id: string) => {
    const url = shareUrl(id)
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: deck.name, url })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
        toast.success('Link kopiert')
      }
    } catch {
      /* share sheet closed */
    }
  }
  const share = async () => {
    setBusy(true)
    try {
      const { shareDeck } = await import('@/lib/cloud/sync')
      const id = await shareDeck(deck)
      await copyLink(id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Teilen fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }
  const unshare = async () => {
    setBusy(true)
    try {
      const { unshareDeck } = await import('@/lib/cloud/sync')
      await unshareDeck(deck)
      toast.success('Link deaktiviert')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
      <div className="mb-1 flex items-center gap-2 text-sm font-medium">
        <Share2 size={15} className="text-gold" /> Per Link teilen
      </div>
      {!user ? (
        <p className="text-sm text-ink-2">
          Zum Teilen brauchst du ein Konto.{' '}
          <Link to="/settings#konto" className="font-medium text-gold hover:underline">
            Anmelden
          </Link>
        </p>
      ) : deck.shareId ? (
        <div className="space-y-2">
          <p className="text-xs text-muted">Jeder mit dem Link kann das Deck ansehen und kopieren. Änderungen werden automatisch übernommen.</p>
          <div className="flex flex-wrap gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-3 px-2.5 py-2 text-xs">{shareUrl(deck.shareId)}</code>
            <Button size="sm" variant="primary" icon={copied ? <Check size={14} /> : <Link2 size={14} />} onClick={() => copyLink(deck.shareId!)}>
              {copied ? 'Kopiert' : 'Link kopieren'}
            </Button>
            <Button size="sm" variant="ghost" icon={busy ? <Spinner className="h-3.5 w-3.5" /> : <Link2Off size={14} />} onClick={unshare} disabled={busy}>
              Nicht mehr teilen
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-xs text-muted">Erstellt einen Link, über den andere das Deck mit deinen Drucken ansehen und übernehmen können.</p>
          <Button size="sm" variant="primary" icon={busy ? <Spinner className="h-3.5 w-3.5" /> : <Link2 size={14} />} onClick={share} disabled={busy}>
            Link erstellen
          </Button>
        </div>
      )}
    </div>
  )
}
