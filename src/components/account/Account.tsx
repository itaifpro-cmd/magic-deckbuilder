/**
 * Account UI: sign-in (Google / e-mail), sync status, sign-out – plus the small avatar button
 * for the navigation bars. Everything degrades gracefully when Firebase isn't configured.
 */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { Cloud, CloudOff, LogOut, Mail, RefreshCw, Settings, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner, TextInput } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAuth, type SyncStatus } from '@/store/auth'
import { usePlayers } from '@/store/players'

const SYNC_LABEL: Record<SyncStatus, string> = {
  off: 'Nicht synchronisiert',
  syncing: 'Synchronisiere …',
  ok: 'Synchronisiert',
  error: 'Fehler beim Synchronisieren',
  offline: 'Offline – wird nachgeholt',
}

export function SyncDot({ status, className }: { status: SyncStatus; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-block h-2.5 w-2.5 rounded-full ring-2 ring-bg',
        status === 'ok' && 'bg-success',
        status === 'syncing' && 'animate-pulse bg-gold',
        status === 'error' && 'bg-danger',
        status === 'offline' && 'bg-muted',
        status === 'off' && 'hidden',
        className,
      )}
      title={SYNC_LABEL[status]}
    />
  )
}

/** Avatar / settings button for the top bars. */
export function AccountButton({ mobile = false }: { mobile?: boolean }) {
  const user = useAuth((s) => s.user)
  const sync = useAuth((s) => s.sync)
  const me = usePlayers((s) => s.me)
  const photo = user?.photo ?? me.avatar
  const size = mobile ? 'h-7 w-7' : 'h-8 w-8'
  return (
    <Link
      to="/settings"
      title={user ? `${user.name} · ${SYNC_LABEL[sync]}` : 'Profil & Einstellungen'}
      aria-label="Profil & Einstellungen"
      className={clsx('relative grid place-items-center rounded-xl text-ink-2 hover:bg-white/8 hover:text-ink', mobile ? 'h-10 w-10' : 'h-10 px-2')}
    >
      {photo ? (
        <img src={photo} alt="" referrerPolicy="no-referrer" className={clsx(size, 'rounded-full object-cover ring-2')} style={{ ['--tw-ring-color' as string]: me.color }} />
      ) : user ? (
        <span className={clsx(size, 'grid place-items-center rounded-full bg-gold/20 text-sm font-semibold text-gold-2')}>{user.name.slice(0, 1).toUpperCase()}</span>
      ) : (
        <Settings size={mobile ? 20 : 18} />
      )}
      {user && <SyncDot status={sync} className="absolute bottom-1 right-1" />}
    </Link>
  )
}

/** Full account panel (Settings → Konto). */
export function AccountPanel() {
  const { configured, ready, user, busy, error, sync, syncError, lastSync } = useAuth()
  const signInGoogle = useAuth((s) => s.signInGoogle)
  const signOut = useAuth((s) => s.signOut)
  const [emailMode, setEmailMode] = useState(false)

  if (!configured)
    return (
      <div className="flex gap-3 rounded-xl bg-surface-2 p-4 text-sm text-ink-2 ring-1 ring-line">
        <CloudOff size={20} className="mt-0.5 shrink-0 text-muted" />
        <div>
          <p className="font-medium text-ink">Konten sind noch nicht eingerichtet</p>
          <p className="mt-1">
            Die Cloud (Firebase) ist für diese Installation noch nicht verbunden. Bis dahin bleiben alle Daten auf diesem Gerät – über „Daten & Backup“ kannst du sie trotzdem auf ein anderes Gerät mitnehmen.
          </p>
        </div>
      </div>
    )

  if (!ready)
    return (
      <div className="flex items-center gap-2 text-sm text-muted">
        <Spinner className="h-4 w-4" /> Konto wird geladen …
      </div>
    )

  if (user)
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          {user.photo ? (
            <img src={user.photo} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover ring-2 ring-gold/40" />
          ) : (
            <span className="grid h-12 w-12 place-items-center rounded-full bg-gold/20 text-lg font-semibold text-gold-2">{user.name.slice(0, 1).toUpperCase()}</span>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{user.name}</div>
            <div className="truncate text-xs text-muted">
              {user.email ?? ''} · {user.provider === 'google.com' ? 'Google' : 'E-Mail'}
            </div>
          </div>
          <Button size="sm" variant="ghost" icon={busy ? <Spinner className="h-3.5 w-3.5" /> : <LogOut size={15} />} onClick={() => signOut().catch(() => undefined)} disabled={busy}>
            Abmelden
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-2 p-3 text-sm ring-1 ring-line">
          <Cloud size={18} className={sync === 'error' ? 'text-danger' : 'text-gold'} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-medium">
              <SyncDot status={sync} /> {SYNC_LABEL[sync]}
            </div>
            <div className="text-xs text-muted">
              {sync === 'error' && syncError ? syncError : lastSync ? `Zuletzt: ${new Date(lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : 'Decks, Lieblingsdrucke, Favoriten, KI-Spieler und Einstellungen'}
            </div>
          </div>
          <Button
            size="sm"
            icon={<RefreshCw size={14} />}
            onClick={async () => {
              const { flushSync } = await import('@/lib/cloud/sync')
              await flushSync()
              toast.success('Synchronisiert')
            }}
          >
            Jetzt
          </Button>
        </div>
        <p className="text-xs text-muted">Spielstände bleiben auf dem jeweiligen Gerät. Beim Abmelden bleiben deine Daten auf diesem Gerät erhalten.</p>
      </div>
    )

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Melde dich an, um deine Decks, Lieblingsdrucke und Einstellungen auf allen Geräten zu haben und Decks per Link zu teilen. Ohne Konto funktioniert weiterhin alles lokal – beim ersten Login werden deine vorhandenen Decks übernommen.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => signInGoogle().catch(() => undefined)} disabled={busy} icon={busy ? <Spinner className="h-4 w-4" /> : <GoogleIcon />}>
          Mit Google anmelden
        </Button>
        <Button variant={emailMode ? 'outline' : 'ghost'} icon={<Mail size={16} />} onClick={() => setEmailMode((v) => !v)}>
          Mit E-Mail
        </Button>
      </div>
      {emailMode && <EmailForm />}
      {error && <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger ring-1 ring-danger/30">{error}</p>}
    </div>
  )
}

function EmailForm() {
  const { busy, signInEmail, signUpEmail, resetPassword } = useAuth()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      if (mode === 'in') await signInEmail(email, password)
      else await signUpEmail(email, password, name)
    } catch {
      /* shown via store error */
    }
  }
  return (
    <form onSubmit={submit} className="space-y-2 rounded-xl bg-surface-2 p-3 ring-1 ring-line sm:max-w-sm">
      <div className="flex gap-1 text-sm">
        {(['in', 'up'] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} className={clsx('rounded-lg px-3 py-1.5', mode === m ? 'bg-white/10 text-ink' : 'text-muted hover:text-ink-2')}>
            {m === 'in' ? 'Anmelden' : 'Konto erstellen'}
          </button>
        ))}
      </div>
      {mode === 'up' && <TextInput placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />}
      <TextInput type="email" required placeholder="E-Mail" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <TextInput type="password" required minLength={6} placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
      <div className="flex items-center justify-between gap-2 pt-1">
        <Button type="submit" variant="primary" size="sm" disabled={busy} icon={busy ? <Spinner className="h-3.5 w-3.5" /> : <UserRound size={15} />}>
          {mode === 'in' ? 'Anmelden' : 'Registrieren'}
        </Button>
        {mode === 'in' && (
          <button
            type="button"
            className="text-xs text-muted hover:text-ink-2"
            onClick={async () => {
              if (!email) return toast.info('Bitte zuerst die E-Mail eingeben')
              try {
                await resetPassword(email)
                toast.success('E-Mail zum Zurücksetzen verschickt')
              } catch {
                /* shown via store error */
              }
            }}
          >
            Passwort vergessen?
          </button>
        )}
      </div>
    </form>
  )
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z" />
    </svg>
  )
}
