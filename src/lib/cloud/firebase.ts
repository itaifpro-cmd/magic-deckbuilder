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
  // keep the login across reloads / app restarts
  await auth.setPersistence(a, auth.browserLocalPersistence).catch(() => undefined)
  const db = fs.initializeFirestore(app, { ignoreUndefinedProperties: true })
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
