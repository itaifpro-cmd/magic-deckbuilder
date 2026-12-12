/**
 * Account state (Firebase Auth). Not persisted itself – Firebase keeps the session; a small hint in
 * localStorage tells us to load the SDK on start only for people who actually signed in before.
 * Decks, favourites, AI players, games and own artworks need an account (see lib/account): signing
 * in switches the device cache to that account, signing out removes it.
 */
import { create } from 'zustand'
import { firebase, firebaseConfigured } from '@/lib/cloud/firebase'

export interface AccountUser {
  uid: string
  name: string
  email?: string
  photo?: string
  provider: string
}

export type SyncStatus = 'off' | 'syncing' | 'ok' | 'error' | 'offline'

interface AuthState {
  configured: boolean
  /** 'idle' until Firebase answered once */
  ready: boolean
  user: AccountUser | null
  busy: boolean
  error?: string
  sync: SyncStatus
  /** the account's data has arrived from the cloud (first snapshot after sign-in) */
  loaded: boolean
  syncError?: string
  lastSync?: number
  init: () => void
  signInGoogle: () => Promise<void>
  signInEmail: (email: string, password: string) => Promise<void>
  signUpEmail: (email: string, password: string, name?: string) => Promise<void>
  resetPassword: (email: string) => Promise<void>
  signOut: () => Promise<void>
  setSync: (s: SyncStatus, err?: string) => void
}

const HINT = 'mf-auth-hint'

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
  'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
  'auth/user-not-found': 'Kein Konto mit dieser E-Mail.',
  'auth/email-already-in-use': 'Für diese E-Mail gibt es schon ein Konto – melde dich an.',
  'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
  'auth/invalid-email': 'Die E-Mail-Adresse ist ungültig.',
  'auth/popup-closed-by-user': 'Anmeldung abgebrochen.',
  'auth/cancelled-popup-request': 'Anmeldung abgebrochen.',
  'auth/network-request-failed': 'Keine Verbindung – bist du online?',
  'auth/too-many-requests': 'Zu viele Versuche – bitte kurz warten.',
  'auth/unauthorized-domain': 'Diese Adresse ist in Firebase nicht für die Anmeldung freigegeben (Authentication → Einstellungen → Autorisierte Domains).',
  'auth/operation-not-allowed': 'Diese Anmeldeart ist in Firebase noch nicht aktiviert.',
}

export function authMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? ''
  return MESSAGES[code] ?? (e instanceof Error ? e.message : String(e))
}

let started = false

export const useAuth = create<AuthState>()((set, get) => {
  const attach = async () => {
    if (started) return
    started = true
    try {
      const fb = await firebase()
      // finish a redirect sign-in (used when popups aren't possible, e.g. installed app)
      fb.authMod.getRedirectResult(fb.auth).catch((e) => set({ error: authMessage(e) }))
      // one auth change at a time: a sign-in must not overtake the "signed out" answer before it
      let chain: Promise<void> = Promise.resolve()
      const onChange = async (u: import('firebase/auth').User | null) => {
        if (!u) {
          localStorage.removeItem(HINT)
          // stop sync before the data goes – it would read the emptied stores as deletions
          const { stopSync } = await import('@/lib/cloud/sync')
          stopSync()
          const { leaveAccount } = await import('@/lib/account/session')
          leaveAccount()
          set({ user: null, ready: true, sync: 'off', loaded: false })
          return
        }
        localStorage.setItem(HINT, '1')
        const user: AccountUser = {
          uid: u.uid,
          name: u.displayName || u.email?.split('@')[0] || 'Spieler',
          email: u.email ?? undefined,
          photo: u.photoURL ?? undefined,
          provider: u.providerData[0]?.providerId ?? 'password',
        }
        // drop another account's cache, keep decks tried out while signed out
        const { enterAccount } = await import('@/lib/account/session')
        if (get().user?.uid !== user.uid) set({ loaded: false })
        enterAccount(user.uid)
        set({ user, ready: true, error: undefined })
        const { startSync } = await import('@/lib/cloud/sync')
        await startSync(user).catch((e) => get().setSync('error', authMessage(e)))
      }
      fb.authMod.onAuthStateChanged(fb.auth, (u) => {
        chain = chain.then(() => onChange(u)).catch(() => undefined)
      })
    } catch (e) {
      started = false
      set({ ready: true, error: authMessage(e) })
    }
  }

  const run = async (fn: () => Promise<unknown>) => {
    set({ busy: true, error: undefined })
    try {
      await attach()
      await fn()
    } catch (e) {
      set({ error: authMessage(e) })
      throw e
    } finally {
      set({ busy: false })
    }
  }

  return {
    configured: firebaseConfigured,
    ready: !firebaseConfigured,
    user: null,
    busy: false,
    sync: 'off',
    loaded: false,
    init: () => {
      if (!firebaseConfigured) return
      if (localStorage.getItem(HINT)) attach()
      else {
        set({ ready: true })
        // no hint – but the login may still be there (hint lost): ask Firebase a little later
        const later = (fn: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 2000))
        later(() => void attach())
      }
    },
    signInGoogle: () =>
      run(async () => {
        const fb = await firebase()
        const provider = new fb.authMod.GoogleAuthProvider()
        provider.setCustomParameters({ prompt: 'select_account' })
        try {
          await fb.authMod.signInWithPopup(fb.auth, provider)
        } catch (e) {
          const code = (e as { code?: string }).code
          if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
            localStorage.setItem(HINT, '1')
            await fb.authMod.signInWithRedirect(fb.auth, provider)
          } else throw e
        }
      }),
    signInEmail: (email, password) =>
      run(async () => {
        const fb = await firebase()
        await fb.authMod.signInWithEmailAndPassword(fb.auth, email.trim(), password)
      }),
    signUpEmail: (email, password, name) =>
      run(async () => {
        const fb = await firebase()
        const cred = await fb.authMod.createUserWithEmailAndPassword(fb.auth, email.trim(), password)
        if (name?.trim()) {
          await fb.authMod.updateProfile(cred.user, { displayName: name.trim() })
          set((s) => (s.user ? { user: { ...s.user, name: name.trim() } } : {}))
        }
      }),
    resetPassword: (email) =>
      run(async () => {
        const fb = await firebase()
        await fb.authMod.sendPasswordResetEmail(fb.auth, email.trim())
      }),
    signOut: () =>
      run(async () => {
        const { flushSync, stopSync } = await import('@/lib/cloud/sync')
        await flushSync().catch(() => undefined)
        stopSync()
        const fb = await firebase()
        await fb.authMod.signOut(fb.auth)
        const { clearDeviceData } = await import('@/lib/account/session')
        await clearDeviceData()
      }),
    setSync: (sync, syncError) => set({ sync, syncError, ...(sync === 'ok' ? { lastSync: Date.now() } : {}) }),
  }
})
