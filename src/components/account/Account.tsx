/**
 * Account UI: sign-in (Google / e-mail) and sign-out – plus the small avatar button for the
 * navigation bars. Decks, favourites, AI players and playing need an account (lib/account).
 */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { clsx } from 'clsx'
import { CloudOff, LogOut, Mail, Settings, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner, TextInput } from '@/components/ui/controls'
import { toast } from '@/components/ui/toast'
import { useAuth } from '@/store/auth'
import { usePlayers } from '@/store/players'

/** Avatar / settings button for the top bars. */
export function AccountButton({ mobile = false }: { mobile?: boolean }) {
  const user = useAuth((s) => s.user)
  const me = usePlayers((s) => s.me)
  const photo = user?.photo ?? me.avatar
  const size = mobile ? 'h-7 w-7' : 'h-8 w-8'
  return (
    <Link
      to="/settings"
      title={user ? `${user.name} · Profil & Einstellungen` : 'Anmelden & Einstellungen'}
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
    </Link>
  )
}

/** Full account panel (Settings → Konto). */
export function AccountPanel() {
  const { configured, ready, user, busy, error } = useAuth()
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
            Die Cloud (Firebase) ist für diese Installation noch nicht verbunden. Ohne Konto lassen sich keine Decks, Favoriten oder Spielstände speichern.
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
        <p className="text-sm text-ink-2">
          Deine Decks, Lieblingsdrucke, Favoriten und KI-Spieler sind nur in deinem Konto gespeichert, nicht auf dem Gerät – auf jedem Gerät, auf dem du angemeldet bist, siehst du denselben Stand. Jede Änderung wird sofort gespeichert.
        </p>
        <p className="text-xs text-muted">Spielstände und eigene Artworks liegen auf diesem Gerät und werden beim Abmelden hier entfernt.</p>
      </div>
    )

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        Mit Konto speicherst du Decks, Lieblingsdrucke und Favoriten, spielst gegen die KI, erstellst eigene Artworks und teilst Decks per Link – auf allen Geräten. Ohne Konto kannst du alles ansehen und Decks ausprobieren, gespeichert wird aber nichts.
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
