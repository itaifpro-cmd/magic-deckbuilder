/**
 * Cloud storage (Firestore) of the signed-in account. The account data lives only here: the
 * zustand stores are an in-memory view of these documents (nothing is stored on the device),
 * filled from the server and written back on every change.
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
import { applySnapshot, legacyRescue, type RemoteDeck } from './merge'
import { useDecks, type Deck, type DeckVisibility, type TrashedDeck } from '@/store/decks'
import { dropLegacy, legacyData, type LegacyKey } from '@/lib/account/accountData'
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
  /** key an older app version used for this data on the device */
  legacy?: LegacyKey
  /** union merge used the first time this device syncs (so nothing gets lost) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  union?: (local: any, remote: any) => any
}

const SECTIONS: Section[] = [
  {
    key: 'prints',
    store: usePrints as unknown as AnyStore,
    legacy: 'mf-print-favs',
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
    legacy: 'mf-favorites',
    union: (l, r) => ({ cards: { ...l.cards, ...r.cards }, recent: [...(r.recent ?? []), ...(l.recent ?? [])].filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i).slice(0, 24) }),
  },
  {
    key: 'players',
    store: usePlayers as unknown as AnyStore,
    legacy: 'mf-players',
    union: (l, r) => ({ me: r.me ?? l.me, players: [...(r.players ?? []), ...(l.players ?? []).filter((p: { id: string }) => !(r.players ?? []).some((x: { id: string }) => x.id === p.id))] }),
  },
  { key: 'settings', store: useSettings as unknown as AnyStore },
]

const data = (state: Record<string, unknown>) => Object.fromEntries(Object.entries(state).filter(([, v]) => typeof v !== 'function'))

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
  const old = legacyData(uid)
  /** decks edited here that still have to be written */
  const dirty = new Set<string>(useDecks.getState().decks.map((d) => d.id)) // tried out while signed out
  let loaded = false
  let applying = false
  let alive = true
  let pending: Promise<void> = Promise.resolve()
  setSync(navigator.onLine ? 'syncing' : 'offline')
  const apply = (fn: () => void) => {
    applying = true
    try {
      fn()
    } finally {
      applying = false
    }
  }

  // profile (for shared decks)
  fs.setDoc(fs.doc(db, 'users', uid), { name: user.name, photo: user.photo ?? null, lastSeen: Date.now() }, { merge: true }).catch(() => undefined)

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

  // ------------------------------------------------------------ decks
  /** writes every deck edited here and every explicit deletion */
  const writeDecks = async () => {
    const st = useDecks.getState()
    const upload = st.decks.filter((d) => dirty.has(d.id))
    // a deletion always keeps the deck in the document (Papierkorb); without the deck nothing is written
    const gone = st.deleted.map((id) => st.trash.find((t) => t.deck.id === id)?.deck).filter((d): d is Deck => !!d)
    const unknown = st.deleted.filter((id) => !gone.some((d) => d.id === id))
    if (unknown.length) st.settleDeleted(unknown)
    if (!upload.length && !gone.length) return
    setSync('syncing')
    const owner = useAuth.getState().user ?? user
    const ops: ((b: ReturnType<typeof fs.writeBatch>) => void)[] = [
      ...upload.map((d) => (b: ReturnType<typeof fs.writeBatch>) => {
        b.set(fs.doc(col, d.id), { json: JSON.stringify(d), name: d.name, updatedAt: d.updatedAt, deleted: false })
        if (d.shareId) b.set(fs.doc(db, 'shared', d.shareId), sharedPayload(d, owner), { merge: true })
      }),
      ...gone.map((d) => (b: ReturnType<typeof fs.writeBatch>) => b.set(fs.doc(col, d.id), { json: JSON.stringify(d), name: d.name, updatedAt: Date.now(), deleted: true })),
    ]
    // ≤ 2 writes per op, Firestore allows 500 per batch
    for (let i = 0; i < ops.length; i += 200) {
      const batch = fs.writeBatch(db)
      ops.slice(i, i + 200).forEach((op) => op(batch))
      await batch.commit()
    }
    // written – unless edited again in the meantime
    const now = new Map(useDecks.getState().decks.map((d) => [d.id, d]))
    for (const d of upload) if (now.get(d.id) === d || !now.has(d.id)) dirty.delete(d.id)
    useDecks.getState().settleDeleted(gone.map((d) => d.id))
  }

  let deckTimer: ReturnType<typeof setTimeout> | undefined
  const flushDecks = () => {
    clearTimeout(deckTimer)
    if (!loaded) return pending
    return queue(writeDecks)
  }
  const unsubLocalDecks = useDecks.subscribe((s, prev) => {
    if (applying) return
    if (s.decks !== prev.decks) {
      const before = new Map(prev.decks.map((d) => [d.id, d]))
      for (const d of s.decks) if (before.get(d.id) !== d) dirty.add(d.id)
    }
    if (s.decks === prev.decks && s.deleted === prev.deleted) return
    clearTimeout(deckTimer)
    deckTimer = setTimeout(flushDecks, 1200)
  })

  const unsubDecks = fs.onSnapshot(
    col,
    { includeMetadataChanges: true },
    (snap) => {
      // only what the server confirmed: never a cached (possibly empty) view, never our own unconfirmed writes
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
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
      const first = !loaded
      loaded = true
      const st = useDecks.getState()
      let local = st.decks
      let extraTrash: TrashedDeck[] = []
      let extraDeleted: string[] = []
      if (first) {
        // copies an older app version left on this device go back into the account
        const ls = old['mf-decks'] as { decks?: Deck[]; trash?: TrashedDeck[] } | undefined
        if (ls) {
          const r = legacyRescue(ls.decks ?? [], ls.trash ?? [], remote)
          const t = Date.now()
          const back = [...r.revive.map((d, i) => ({ ...d, updatedAt: t - i })), ...r.newer]
          for (const d of back) dirty.add(d.id)
          local = [...back, ...local.filter((d) => !back.some((b) => b.id === d.id))]
          extraTrash = r.trash
          extraDeleted = r.trash.map((x) => x.deck.id)
        }
      }
      const r = applySnapshot(local, remote, dirty, [...st.deleted, ...extraDeleted])
      apply(() =>
        useDecks.setState({
          ...(r.changed || local !== st.decks ? { decks: r.decks } : {}),
          trash: [...extraTrash, ...st.trash.filter((t) => st.deleted.includes(t.deck.id)), ...r.trash].filter((t, i, a) => a.findIndex((x) => x.deck.id === t.deck.id) === i),
          deleted: extraDeleted.length ? [...st.deleted, ...extraDeleted] : st.deleted,
        }),
      )
      if (first) {
        useAuth.setState({ loaded: true })
        queue(async () => {
          await writeDecks()
          if (old['mf-decks']) dropLegacy(['mf-decks'])
        })
      } else if (dirty.size || useDecks.getState().deleted.length) flushDecks()
      else setSync('ok')
    },
    (e) => setSync('error', e.message),
  )

  // ------------------------------------------------------------ prefs
  const prefsT: Record<string, number> = {}
  const dirtyPrefs = new Set<Section['key']>()
  let prefsTimer: ReturnType<typeof setTimeout> | undefined
  let prefsLoaded = false
  const flushPrefs = () => {
    clearTimeout(prefsTimer)
    if (!prefsLoaded || !dirtyPrefs.size) return pending
    const sections: Record<string, { t: number; json: string }> = {}
    for (const k of dirtyPrefs) {
      const sec = SECTIONS.find((s) => s.key === k)!
      prefsT[k] = prefsT[k] || Date.now()
      sections[k] = { t: prefsT[k], json: JSON.stringify(data(sec.store.getState())) }
    }
    dirtyPrefs.clear()
    return queue(() => fs.setDoc(prefsRef, { sections }, { merge: true }))
  }
  const markDirty = (k: Section['key']) => {
    prefsT[k] = Date.now()
    dirtyPrefs.add(k)
    clearTimeout(prefsTimer)
    prefsTimer = setTimeout(flushPrefs, 1500)
  }
  const unsubLocalPrefs = SECTIONS.map((sec) =>
    sec.store.subscribe(() => {
      if (!applying) markDirty(sec.key)
    }),
  )
  const unsubPrefs = fs.onSnapshot(
    prefsRef,
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
      const first = !prefsLoaded
      prefsLoaded = true
      const remote = (snap.data()?.sections ?? {}) as Record<string, { t: number; json: string }>
      const rescued: LegacyKey[] = []
      for (const sec of SECTIONS) {
        const r = remote[sec.key]
        let value: Record<string, unknown> | undefined
        try {
          value = r ? JSON.parse(r.json) : undefined
        } catch {
          value = undefined
        }
        const localT = prefsT[sec.key] ?? 0
        if (first) {
          let next = value
          // changed here before the account arrived: keep both
          if (dirtyPrefs.has(sec.key) && sec.union) next = sec.union(data(sec.store.getState()), next ?? {})
          // copy an older app version left on this device
          const oldState = sec.legacy ? old[sec.legacy] : undefined
          if (oldState && sec.union) {
            next = sec.union(oldState, next ?? {})
            rescued.push(sec.legacy!)
            dirtyPrefs.add(sec.key)
          }
          if (next) apply(() => sec.store.setState(next))
          if (next !== value || !r) dirtyPrefs.add(sec.key)
          prefsT[sec.key] = r?.t ?? 0
          continue
        }
        if (r && value && r.t > localT) {
          apply(() => sec.store.setState(value))
          prefsT[sec.key] = r.t
        }
      }
      if (dirtyPrefs.size) {
        for (const k of dirtyPrefs) prefsT[k] = Date.now()
        flushPrefs().then(() => rescued.length && dropLegacy(rescued))
      }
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

// ------------------------------------------------------------ Papierkorb

/** Remove decks from the Papierkorb for good (only ever on an explicit request). */
export async function purgeDecks(ids: string[]): Promise<void> {
  const user = useAuth.getState().user
  if (!user || !ids.length) return
  const { db, fs } = await firebase()
  const batch = fs.writeBatch(db)
  for (const id of ids) batch.delete(fs.doc(db, 'users', user.uid, 'decks', id))
  await batch.commit()
  useDecks.setState((s) => ({ trash: s.trash.filter((t) => !ids.includes(t.deck.id)) }))
}
