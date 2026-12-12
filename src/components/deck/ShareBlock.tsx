/**
 * Sichtbarkeit eines Decks: privat (nur du), mit Link (jeder mit dem Link) oder öffentlich (für alle
 * sichtbar, auch ohne Konto, und unter Entdecken → Community gelistet). Geteilt wird ein schreibgeschützter
 * Schnappschuss, der bei Änderungen automatisch aktualisiert wird.
 */
import { useState } from 'react'
import { Check, Globe, Link2, Lock } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAuth } from '@/store/auth'
import { deckVisibility, type Deck, type DeckVisibility } from '@/store/decks'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'

export function shareUrl(id: string) {
  return `${location.origin}${location.pathname}#/s/${id}`
}

export const VISIBILITY: Record<DeckVisibility, { label: string; icon: typeof Lock; hint: string }> = {
  private: { label: 'Privat', icon: Lock, hint: 'Nur du siehst das Deck.' },
  link: { label: 'Mit Link', icon: Link2, hint: 'Jeder mit dem Link kann das Deck ansehen und kopieren – auch ohne Konto. Es wird nirgends gelistet.' },
  public: { label: 'Öffentlich', icon: Globe, hint: 'Alle können das Deck ansehen und kopieren – auch ohne Konto. Es erscheint unter Entdecken → Community.' },
}

/** Change a deck's visibility (with account check, toasts and copying the link). */
export async function changeVisibility(deck: Deck, v: DeckVisibility): Promise<boolean> {
  if (v !== 'private' && !requireAccount(NEEDS_ACCOUNT.share)) return false
  try {
    const { setDeckVisibility } = await import('@/lib/cloud/sync')
    await setDeckVisibility(deck, v)
    toast.success(v === 'private' ? 'Deck ist jetzt privat' : v === 'public' ? 'Deck ist jetzt öffentlich' : 'Deck ist per Link sichtbar')
    return true
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Fehlgeschlagen')
    return false
  }
}

export function ShareBlock({ deck }: { deck: Deck }) {
  const configured = useAuth((s) => s.configured)
  const [busy, setBusy] = useState<DeckVisibility | null>(null)
  const [copied, setCopied] = useState(false)
  if (!configured) return null
  const vis = deckVisibility(deck)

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
  const change = async (v: DeckVisibility) => {
    if (v === vis) return
    setBusy(v)
    await changeVisibility(deck, v)
    setBusy(null)
  }

  return (
    <div className="rounded-xl bg-surface-2 p-3 ring-1 ring-line">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">Sichtbarkeit</span>
        <Segmented<DeckVisibility>
          size="sm"
          value={vis}
          onChange={change}
          layoutId="deck-visibility"
          options={(Object.keys(VISIBILITY) as DeckVisibility[]).map((k) => {
            const Icon = VISIBILITY[k].icon
            return { value: k, label: VISIBILITY[k].label, icon: busy === k ? <Spinner className="h-3 w-3" /> : <Icon size={13} /> }
          })}
        />
      </div>
      <p className="text-xs text-muted">{VISIBILITY[vis].hint}{vis !== 'private' && ' Änderungen werden automatisch übernommen.'}</p>
      {deck.shareId && (
        <div className="mt-2 flex flex-wrap gap-2">
          <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-3 px-2.5 py-2 text-xs">{shareUrl(deck.shareId)}</code>
          <Button size="sm" variant="primary" icon={copied ? <Check size={14} /> : <Link2 size={14} />} onClick={() => copyLink(deck.shareId!)}>
            {copied ? 'Kopiert' : 'Link kopieren'}
          </Button>
        </div>
      )}
    </div>
  )
}
