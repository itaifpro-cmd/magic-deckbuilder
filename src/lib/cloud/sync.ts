/**
 * Cloud sync (Firestore) – local-first: the zustand stores stay the source the UI reads; this module
 * mirrors them to the signed-in user's documents and applies remote changes.
 *
 *   users/{uid}                 profile (name, photo) – used for shared decks
 *   users/{uid}/decks/{deckId}  { json, name, updatedAt, deleted }   one doc per deck
 *   users/{uid}/meta/prefs      { sections: { prints|favorites|players|settings: { t, json } } }
 *   shared/{shareId}            public read-only snapshot of a shared deck
 *
 * Decks are stored as a JSON string (one indexed field instead of thousands) – cheap and fast.
 * Saved games stay on the device (large and device-specific).
 */
import { firebase } from './firebase'
import { localDiff, mergeDecks, type RemoteDeck, type SyncMeta } from './merge'
import { useDecks, type Deck, type DeckVisibility } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useFavorites } from '@/store/favorites'
import { usePlayers } from '@/store/players'
import { useSettings } from '@/store/settings'
import { useAuth, type AccountUser } from '@/store/auth'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyStore = { getState: () => any; setState: (p: any) => void; subscribe: (fn: (s: any, prev: any) => void) => () => void }

interface Section {
  key: 'prints' | 'favorites' | 'players' | 'settings'
  store: AnyStore
  /** union merge used the first time this device syncs (so nothing gets lost) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  union?: (local: any, remote: any) => any
}

const SECTIONS: Section[] = [
  {
    key: 'prints',
    store: usePrints as unknown as AnyStore,
    union: (l, r) => {
      const favs = { ...r.favs }
      for (const [k, list] of Object.entries(l.favs ?? {}) as [string, { id: string }[]][]) {
        const have = new Set((favs[k] ?? []).map((f: { id: string }) => f.id))
        favs[k] = [...(favs[k] ?? []), ...list.filter((f) => !have.has(f.id))]
      }
      return { favs }
    },
  },
  {
    key: 'favorites',
    store: useFavorites as unknown as AnyStore,
    union: (l, r) => ({ cards: { ...l.cards, ...r.cards }, recent: [...(r.recent ?? []), ...(l.recent ?? [])].filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i).slice(0, 24) }),
  },
  {
    key: 'players',
    store: usePlayers as unknown as AnyStore,
    union: (l, r) => ({ me: r.me ?? l.me, players: [...(r.players ?? []), ...(l.players ?? []).filter((p: { id: string }) => !(r.players ?? []).some((x: { id: string }) => x.id === p.id))] }),
  },
  { key: 'settings', store: useSettings as unknown as AnyStore },
]

const data = (state: Record<string, unknown>) => Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'))

const metaKey = (uid: string) => `mf-sync-${uid}`
const prefsKey = (uid: string) => `mf-sync-prefs-${uid}`
const readJson = <T,>(k: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}
const writeJson = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* quota */
  }
}

let current: { uid: string; stop: () => void; flush: () => Promise<void> } | null = null

export function stopSync() {
  current?.stop()
  current = null
}

export async function flushSync() {
  await current?.flush()
}

export function sharedPayload(d: Deck, owner: AccountUser) {
  return {
    ownerUid: owner.uid,
    ownerName: owner.name,
    ownerPhoto: owner.photo ?? null,
    name: d.name,
    commanders: d.commanders.map((c) => c.name),
    coverArt: d.coverArt ?? d.commanders[0]?.art ?? null,
    colors: [...new Set(d.commanders.flatMap((c) => c.colorIdentity))],
    cardCount: d.commanders.length + d.cards.reduce((s, c) => s + c.qty, 0),
    json: JSON.stringify({ ...d, shareId: undefined, listed: undefined }),
    listed: !!d.listed,
    updatedAt: d.updatedAt,
  }
}

export async function startSync(user: AccountUser) {
  if (current?.uid === user.uid) return
  stopSync()
  const { db, fs } = await firebase()
  const setSync = useAuth.getState().setSync
  const uid = user.uid
  const col = fs.collection(db, 'users', uid, 'decks')
  const prefsRef = fs.doc(db, 'users', uid, 'meta', 'prefs')
  let meta: SyncMeta = readJson(metaKey(uid), {})
  let prefsT: Record<string, number> = readJson(prefsKey(uid), {})
  const firstPrefsSync = Object.keys(prefsT).length === 0
  let applying = false
  let alive = true
  let pending: Promise<void> = Promise.resolve()
  setSync(navigator.onLine ? 'syncing' : 'offline')

  // profile (for shared decks)
  fs.setDoc(fs.doc(db, 'users', uid), { name: user.name, photo: user.photo ?? null, lastSeen: Date.now() }, { merge: true }).catch(() => undefined)

  // ------------------------------------------------------------ decks
  const writeDecks = async (upload: Deck[], tombstones: string[]) => {
    if (!upload.length && !tombstones.length) return
    setSync('syncing')
    const owner = useAuth.getState().user ?? user
    const ops: ((b: ReturnType<typeof fs.writeBatch>) => void)[] = [
      ...upload.map((d) => (b: ReturnType<typeof fs.writeBatch>) => {
        b.set(fs.doc(col, d.id), { json: JSON.stringify(d), name: d.name, updatedAt: d.updatedAt, deleted: false })
        if (d.shareId) b.set(fs.doc(db, 'shared', d.shareId), sharedPayload(d, owner), { merge: true })
      }),
      // the deck stays in the tombstone, so it can still be restored from another device
      ...tombstones.map((id) => {
        const d = useDecks.getState().trash.find((t) => t.deck.id === id)?.deck
        return (b: ReturnType<typeof fs.writeBatch>) =>
          b.set(fs.doc(col, id), { deleted: true, updatedAt: Date.now(), name: d?.name ?? '', json: d ? JSON.stringify(d) : '' })
      }),
    ]
    // ≤ 2 writes per op, Firestore allows 500 per batch
    for (let i = 0; i < ops.length; i += 200) {
      const batch = fs.writeBatch(db)
      ops.slice(i, i + 200).forEach((op) => op(batch))
      await batch.commit()
    }
    for (const d of upload) meta[d.id] = d.updatedAt
    for (const id of tombstones) delete meta[id]
    writeJson(metaKey(uid), meta)
    if (tombstones.length) useDecks.getState().settleDeleted(tombstones)
  }
  const queue = (fn: () => Promise<void>) => {
    pending = pending
      .then(fn)
      .then(() => {
        if (alive) setSync('ok')
      })
      .catch((e) => {
        if (alive) setSync(navigator.onLine ? 'error' : 'offline', e instanceof Error ? e.message : String(e))
      })
    return pending
  }

  const unsubDecks = fs.onSnapshot(
    col,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return
      const remote: RemoteDeck[] = snap.docs.map((doc) => {
        const v = doc.data() as { json?: string; updatedAt?: number; deleted?: boolean }
        let deck: Deck | undefined
        try {
          deck = v.json ? (JSON.parse(v.json) as Deck) : undefined
        } catch {
          deck = undefined
        }
        return { id: doc.id, updatedAt: v.updatedAt ?? 0, deleted: !!v.deleted, deck }
      })
      const st = useDecks.getState()
      const r = mergeDecks(st.decks, remote, meta, st.deleted)
      meta = r.meta
      writeJson(metaKey(uid), meta)
      if (r.localChanged) {
        applying = true
        useDecks.setState({ decks: r.local })
        applying = false
      }
      st.trashRemote(r.removed)
      st.settleDeleted(r.settled)
      queue(() => writeDecks(r.upload, r.tombstones))
    },
    (e) => setSync('error', e.message),
  )

  let deckTimer: ReturnType<typeof setTimeout> | undefined
  const flushDecks = () => {
    clearTimeout(deckTimer)
    const st = useDecks.getState()
    const { upload, tombstones } = localDiff(st.decks, meta, st.deleted)
    return queue(() => writeDecks(upload, tombstones))
  }
  const unsubLocalDecks = useDecks.subscribe((s, prev) => {
    if (applying || (s.decks === prev.decks && s.deleted === prev.deleted)) return
    clearTimeout(deckTimer)
    deckTimer = setTimeout(flushDecks, 1500)
  })

  // ------------------------------------------------------------ prefs
  const dirty = new Set<Section['key']>()
  let prefsTimer: ReturnType<typeof setTimeout> | undefined
  const flushPrefs = () => {
    clearTimeout(prefsTimer)
    if (!dirty.size) return pending
    const sections: Record<string, { t: number; json: string }> = {}
    for (const k of dirty) {
      const sec = SECTIONS.find((s) => s.key === k)!
      prefsT[k] = prefsT[k] || Date.now()
      sections[k] = { t: prefsT[k], json: JSON.stringify(data(sec.store.getState())) }
    }
    dirty.clear()
    writeJson(prefsKey(uid), prefsT)
    return queue(() => fs.setDoc(prefsRef, { sections }, { merge: true }))
  }
  const markDirty = (k: Section['key']) => {
    prefsT[k] = Date.now()
    dirty.add(k)
    clearTimeout(prefsTimer)
    prefsTimer = setTimeout(flushPrefs, 2000)
  }
  const unsubLocalPrefs = SECTIONS.map((sec) =>
    sec.store.subscribe(() => {
      if (!applying) markDirty(sec.key)
    }),
  )
  let firstPrefs = true
  const unsubPrefs = fs.onSnapshot(
    prefsRef,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return
      const remote = (snap.data()?.sections ?? {}) as Record<string, { t: number; json: string }>
      for (const sec of SECTIONS) {
        const r = remote[sec.key]
        const localT = prefsT[sec.key] ?? 0
        if (!r) {
          if (firstPrefs) dirty.add(sec.key) // cloud has nothing yet → upload what we have
          continue
        }
        let value: Record<string, unknown>
        try {
          value = JSON.parse(r.json)
        } catch {
          continue
        }
        if (firstPrefs && firstPrefsSync && sec.union) {
          // first sync on this device: keep both sides
          applying = true
          sec.store.setState(sec.union(data(sec.store.getState()), value))
          applying = false
          prefsT[sec.key] = Date.now()
          dirty.add(sec.key)
        } else if (r.t > localT) {
          applying = true
          sec.store.setState(value)
          applying = false
          prefsT[sec.key] = r.t
        } else if (localT > r.t) dirty.add(sec.key)
      }
      firstPrefs = false
      writeJson(prefsKey(uid), prefsT)
      if (dirty.size) flushPrefs()
    },
    (e) => setSync('error', e.message),
  )

  const onOnline = () => {
    setSync('syncing')
    flushDecks()
    flushPrefs()
  }
  const onOffline = () => setSync('offline')
  const onHide = () => {
    if (document.visibilityState === 'hidden') {
      flushDecks()
      flushPrefs()
    }
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onHide)

  current = {
    uid,
    flush: async () => {
      await Promise.all([flushDecks(), flushPrefs()])
    },
    stop: () => {
      alive = false
      clearTimeout(deckTimer)
      clearTimeout(prefsTimer)
      unsubDecks()
      unsubPrefs()
      unsubLocalDecks()
      unsubLocalPrefs.forEach((u) => u())
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onHide)
      useAuth.getState().setSync('off')
    },
  }
}

// ------------------------------------------------------------ sharing

/** Publish (or refresh) a public snapshot of a deck; returns the share id. Requires sign-in. */
export async function shareDeck(deck: Deck): Promise<string> {
  const user = useAuth.getState().user
  if (!user) throw new Error('Zum Teilen bitte anmelden')
  const { db, fs } = await firebase()
  const id = deck.shareId ?? fs.doc(fs.collection(db, 'shared')).id
  await fs.setDoc(fs.doc(db, 'shared', id), { ...sharedPayload(deck, user), createdAt: Date.now() }, { merge: true })
  if (!deck.shareId) useDecks.getState().updateDeck(deck.id, { shareId: id })
  return id
}

/** Make a deck private (no snapshot), visible by link, or public (listed for everyone). */
export async function setDeckVisibility(deck: Deck, v: DeckVisibility): Promise<string | undefined> {
  if (v === 'private') {
    await unshareDeck(deck)
    if (deck.listed) useDecks.getState().updateDeck(deck.id, { listed: undefined })
    return undefined
  }
  const listed = v === 'public'
  if (!!deck.listed !== listed) useDecks.getState().updateDeck(deck.id, { listed: listed || undefined })
  return shareDeck({ ...deck, listed: listed || undefined })
}

export async function unshareDeck(deck: Deck): Promise<void> {
  if (!deck.shareId) return
  const { db, fs } = await firebase()
  await fs.deleteDoc(fs.doc(db, 'shared', deck.shareId))
  useDecks.getState().updateDeck(deck.id, { shareId: undefined, listed: undefined })
}

export interface SharedDeck {
  id: string
  ownerUid: string
  ownerName: string
  ownerPhoto?: string | null
  name: string
  commanders: string[]
  coverArt?: string | null
  colors: string[]
  cardCount: number
  updatedAt: number
  deck: Deck
}

export async function getSharedDeck(id: string): Promise<SharedDeck | null> {
  const { db, fs } = await firebase()
  const snap = await fs.getDoc(fs.doc(db, 'shared', id))
  if (!snap.exists()) return null
  const v = snap.data() as Omit<SharedDeck, 'id' | 'deck'> & { json: string }
  return { ...v, id, deck: JSON.parse(v.json) as Deck }
}

/**
 * Public decks of all users, newest first (Entdecken → Community). Readable without an account.
 * Only decks their owner made public – decks shared by link only are not listed.
 */
export async function listPublicDecks(max = 60): Promise<SharedDeck[]> {
  const { db, fs } = await firebase()
  // equality filter only (no composite index needed); sorted here
  const q = fs.query(fs.collection(db, 'shared'), fs.where('listed', '==', true), fs.limit(300))
  const snap = await fs.getDocs(q)
  return snap.docs
    .map((d): SharedDeck | null => {
      const { json, ...v } = d.data() as Omit<SharedDeck, 'id' | 'deck'> & { json: string }
      try {
        return { ...v, id: d.id, deck: JSON.parse(json) as Deck }
      } catch {
        return null
      }
    })
    .filter((x): x is SharedDeck => !!x)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, max)
}

// ------------------------------------------------------------ recovery

export interface RecoverableDeck {
  deck: Deck
  /** when it was deleted (cloud) or last shared (snapshot) */
  at: number
  source: 'cloud' | 'shared'
}

/**
 * Decks of the signed-in user that can be brought back: deleted decks whose content is still in
 * the cloud, and shared/public snapshots of decks that are no longer in the account.
 */
export async function listRecoverableDecks(): Promise<RecoverableDeck[]> {
  const user = useAuth.getState().user
  if (!user) return []
  const { db, fs } = await firebase()
  const have = new Set(useDecks.getState().decks.map((d) => d.id))
  const out = new Map<string, RecoverableDeck>()
  const parse = (json: unknown): Deck | null => {
    if (typeof json !== 'string' || !json) return null
    try {
      const d = JSON.parse(json) as Deck
      return d?.id && Array.isArray(d.cards) ? d : null
    } catch {
      return null
    }
  }
  const [gone, shared] = await Promise.all([
    fs.getDocs(fs.query(fs.collection(db, 'users', user.uid, 'decks'), fs.where('deleted', '==', true))).catch(() => null),
    fs.getDocs(fs.query(fs.collection(db, 'shared'), fs.where('ownerUid', '==', user.uid))).catch(() => null),
  ])
  for (const doc of gone?.docs ?? []) {
    const v = doc.data() as { json?: string; updatedAt?: number }
    const deck = parse(v.json)
    if (deck && !have.has(deck.id)) out.set(deck.id, { deck, at: v.updatedAt ?? 0, source: 'cloud' })
  }
  for (const doc of shared?.docs ?? []) {
    const v = doc.data() as { json?: string; updatedAt?: number; listed?: boolean }
    const deck = parse(v.json)
    if (!deck || have.has(deck.id)) continue
    const prev = out.get(deck.id)
    if (!prev || prev.deck.updatedAt < deck.updatedAt) out.set(deck.id, { deck: { ...deck, shareId: doc.id, listed: v.listed || undefined }, at: v.updatedAt ?? 0, source: 'shared' })
  }
  return [...out.values()].sort((a, b) => b.at - a.at)
}
