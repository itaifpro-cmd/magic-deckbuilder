/**
 * Page guard: pages that only make sense with an account (playing, own artworks, favourites) show
 * the sign-in panel instead while nobody is signed in.
 */
import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { Page } from '@/components/layout/AppShell'
import { useHasAccount } from '@/lib/account/gate'
import { AccountPanel } from './Account'

export function NeedsAccount({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const ok = useHasAccount()
  if (ok) return <>{children}</>
  return (
    <Page>
      <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-dashed border-line-strong px-6 py-10">
        <div className="mb-5 flex flex-col items-center gap-3 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-gold ring-1 ring-line">
            <Lock size={24} />
          </div>
          <div className="text-base font-semibold">{title}</div>
          <p className="max-w-sm text-sm text-muted">{text}</p>
        </div>
        <AccountPanel />
      </div>
    </Page>
  )
}
