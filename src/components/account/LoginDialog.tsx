/**
 * Sign-in dialog, opened by `requireAccount()` when an action needs an account (saving a deck,
 * favourite prints, own artworks, AI players, playing). Closes by itself once signed in.
 */
import { useEffect } from 'react'
import { UserRound } from 'lucide-react'
import { Sheet } from '@/components/ui/Sheet'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'
import { AccountPanel } from './Account'

export function LoginDialog() {
  const reason = useUi((s) => s.loginReason)
  const close = useUi((s) => s.closeLogin)
  const user = useAuth((s) => s.user)
  useEffect(() => {
    if (user && reason) close()
  }, [user, reason, close])
  return (
    <Sheet open={!!reason && !user} onClose={close} title="Anmelden" side="center">
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl bg-gold/10 p-3 text-sm ring-1 ring-gold/30">
          <UserRound size={18} className="mt-0.5 shrink-0 text-gold" />
          <span>{reason}</span>
        </div>
        <AccountPanel />
      </div>
    </Sheet>
  )
}
