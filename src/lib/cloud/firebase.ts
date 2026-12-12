/**
 * Lazy Firebase access: the SDK (~150 KB gz) is only loaded when cloud features are used
 * (login, sync, shared decks), never for purely local use.
 */
import { firebaseConfig, firebaseConfigured } from '@/firebase.config'

export type FbApp = Awaited<ReturnType<typeof load>>

async function load() {
  const [{ initializeApp }, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')])
  const app = initializeApp(firebaseConfig)
  // the login lives in localStorage (reliable, also in the installed app); IndexedDB only so a login
  // an older version kept there is still found and moved over. Set once at start – switching the
  // storage on every start (setPersistence) could lose the login with several tabs open.
  const a = auth.initializeAuth(app, {
    persistence: [auth.browserLocalPersistence, auth.indexedDBLocalPersistence],
    popupRedirectResolver: auth.browserPopupRedirectResolver,
  })
  a.languageCode = 'de'
  // local development / tests against the Firebase emulators (never in a production build)
  const emulator = import.meta.env.DEV && !!import.meta.env.VITE_FIREBASE_EMULATOR
  if (emulator) auth.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true })
  const db = fs.initializeFirestore(app, { ignoreUndefinedProperties: true })
  if (emulator) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080)
  return { app, auth: a, db, authMod: auth, fs }
}

let p: Promise<FbApp> | null = null

export function firebase(): Promise<FbApp> {
  if (!firebaseConfigured) return Promise.reject(new Error('Firebase ist nicht eingerichtet'))
  p ??= load().catch((e) => {
    p = null
    throw e
  })
  return p
}

export { firebaseConfigured }
