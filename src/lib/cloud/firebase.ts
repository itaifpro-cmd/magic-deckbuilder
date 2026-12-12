/**
 * Lazy Firebase access: the SDK (~150 KB gz) is only loaded when cloud features are used
 * (login, sync, shared decks), never for purely local use.
 */
import { firebaseConfig, firebaseConfigured } from '@/firebase.config'

export type FbApp = Awaited<ReturnType<typeof load>>

async function load() {
  const [{ initializeApp }, auth, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')])
  const app = initializeApp(firebaseConfig)
  const a = auth.getAuth(app)
  a.languageCode = 'de'
  // local development / tests against the Firebase emulators (never in a production build)
  const emulator = import.meta.env.DEV && !!import.meta.env.VITE_FIREBASE_EMULATOR
  if (emulator) auth.connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true })
  // keep the login across reloads / app restarts
  await auth.setPersistence(a, auth.browserLocalPersistence).catch(() => undefined)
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
