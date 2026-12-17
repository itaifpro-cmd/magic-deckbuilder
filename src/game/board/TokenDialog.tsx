/**
 * Create tokens by hand (presets + custom). Token art is looked up on Scryfall when possible.
 */
import { useState } from 'react'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { TextInput } from '@/components/ui/controls'
import { searchCards, cardImage, type Color } from '@/lib/scryfall'
import type { CardImages } from '@/engine/types'
import { useBoard } from './context'

interface Preset {
  name: string
  power?: number
  toughness?: number
  types: string
  q: string
  /** Forge token script: abilities (Treasure: sacrifice for mana) and keywords come from it */
  script?: string
  colors?: Color[]
  keywords?: string[]
}

const PRESETS: Preset[] = [
  { name: 'Treasure', types: 'Token Artifact — Treasure', q: 't:token !"Treasure"', script: 'c_a_treasure_sac' },
  { name: 'Clue', types: 'Token Artifact — Clue', q: 't:token !"Clue"', script: 'c_a_clue_draw' },
  { name: 'Food', types: 'Token Artifact — Food', q: 't:token !"Food"', script: 'c_a_food_sac' },
  { name: 'Blood', types: 'Token Artifact — Blood', q: 't:token !"Blood"', script: 'c_a_blood_draw' },
  { name: 'Soldier', power: 1, toughness: 1, types: 'Token Creature — Soldier', q: 't:token !"Soldier" pow=1 tou=1 c:w', script: 'w_1_1_soldier', colors: ['W'] },
  { name: 'Goblin', power: 1, toughness: 1, types: 'Token Creature — Goblin', q: 't:token !"Goblin" pow=1 tou=1 c:r', script: 'r_1_1_goblin', colors: ['R'] },
  { name: 'Zombie', power: 2, toughness: 2, types: 'Token Creature — Zombie', q: 't:token !"Zombie" pow=2 tou=2 c:b', script: 'b_2_2_zombie', colors: ['B'] },
  { name: 'Beast', power: 3, toughness: 3, types: 'Token Creature — Beast', q: 't:token !"Beast" pow=3 tou=3 c:g', script: 'g_3_3_beast', colors: ['G'] },
  { name: 'Spirit', power: 1, toughness: 1, types: 'Token Creature — Spirit', q: 't:token !"Spirit" pow=1 tou=1 c:w keyword:flying', script: 'w_1_1_spirit_flying', colors: ['W'], keywords: ['Flying'] },
  { name: 'Angel', power: 4, toughness: 4, types: 'Token Creature — Angel', q: 't:token !"Angel" pow=4 tou=4 c:w keyword:flying', script: 'w_4_4_angel_flying', colors: ['W'], keywords: ['Flying'] },
  { name: 'Dragon', power: 5, toughness: 5, types: 'Token Creature — Dragon', q: 't:token !"Dragon" pow=5 tou=5 c:r keyword:flying', script: 'r_5_5_dragon_flying', colors: ['R'], keywords: ['Flying'] },
]

/** Keywords for a custom token (Forge's names – the engine and Forge both read them). */
const KEYWORDS: { kw: string; label: string }[] = [
  { kw: 'Flying', label: 'Flugfähigkeit' },
  { kw: 'Vigilance', label: 'Wachsamkeit' },
  { kw: 'Haste', label: 'Eile' },
  { kw: 'Trample', label: 'Trampelschaden' },
  { kw: 'Lifelink', label: 'Lebensverknüpfung' },
  { kw: 'Deathtouch', label: 'Todesberührung' },
  { kw: 'Reach', label: 'Reichweite' },
  { kw: 'Menace', label: 'Bedrohlichkeit' },
  { kw: 'First Strike', label: 'Erstschlag' },
  { kw: 'Defender', label: 'Verteidiger' },
]

const COLORS: { c: Color; label: string }[] = [
  { c: 'W', label: 'Weiß' },
  { c: 'U', label: 'Blau' },
  { c: 'B', label: 'Schwarz' },
  { c: 'R', label: 'Rot' },
  { c: 'G', label: 'Grün' },
]

async function findTokenImage(q: string): Promise<CardImages | undefined> {
  try {
    const r = await searchCards(q, { unique: 'art' })
    const c = r.data[0]
    if (!c) return undefined
    const normal = cardImage(c, 'normal')
    if (!normal) return undefined
    return { small: cardImage(c, 'small') ?? normal, normal, large: cardImage(c, 'large'), artCrop: cardImage(c, 'art_crop') ?? normal }
  } catch {
    return undefined
  }
}

export function TokenDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const b = useBoard()
  const [name, setName] = useState('')
  const [pt, setPt] = useState('1/1')
  const [count, setCount] = useState(1)
  const [busy, setBusy] = useState<string | null>(null)
  const [kws, setKws] = useState<string[]>([])
  const [colors, setColors] = useState<Color[]>([])
  const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

  const create = async (p: Preset) => {
    setBusy(p.name)
    const image = await findTokenImage(p.q)
    b.dispatch({
      type: 'createToken', playerId: b.meId, name: p.name, power: p.power, toughness: p.toughness, types: p.types,
      colors: p.colors, keywords: p.keywords, script: p.script, count, image,
    })
    setBusy(null)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="Token erstellen">
      <div className="mb-3 flex items-center gap-2 text-sm text-ink-2">
        Anzahl
        {[1, 2, 3, 5].map((n) => (
          <button key={n} onClick={() => setCount(n)} className={`h-8 w-9 rounded-lg ring-1 ${count === n ? 'bg-gold/20 text-gold-2 ring-gold/50' : 'bg-surface-2 ring-line'}`}>
            {n}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PRESETS.map((p) => (
          <button key={p.name} disabled={!!busy} onClick={() => create(p)} className="rounded-xl bg-surface-2 px-3 py-2.5 text-left text-sm ring-1 ring-line hover:ring-gold/50 disabled:opacity-50">
            <div className="font-medium">{p.name}</div>
            <div className="text-xs text-muted">
              {p.power != null ? `${p.power}/${p.toughness}` : 'Artefakt'}
              {p.keywords?.includes('Flying') ? ' · fliegend' : ''}
              {busy === p.name ? ' · lädt…' : ''}
            </div>
          </button>
        ))}
      </div>
      <div className="mt-5 space-y-2">
        <div className="text-sm font-medium">Eigener Token</div>
        <div className="flex gap-2">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, z. B. Elf Warrior" />
          <TextInput value={pt} onChange={(e) => setPt(e.target.value)} placeholder="1/1" className="!w-20 text-center" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {COLORS.map(({ c, label }) => (
            <button key={c} onClick={() => setColors((l) => toggle(l, c))} className={`rounded-lg px-2 py-1 text-xs ring-1 ${colors.includes(c) ? 'bg-gold/20 text-gold-2 ring-gold/50' : 'bg-surface-2 text-ink-2 ring-line'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {KEYWORDS.map(({ kw, label }) => (
            <button key={kw} onClick={() => setKws((l) => toggle(l, kw))} className={`rounded-lg px-2 py-1 text-xs ring-1 ${kws.includes(kw) ? 'bg-gold/20 text-gold-2 ring-gold/50' : 'bg-surface-2 text-ink-2 ring-line'}`}>
              {label}
            </button>
          ))}
        </div>
        <Button
          variant="primary"
          className="w-full"
          disabled={!name.trim() || !!busy}
          onClick={() => {
            const [pw, tg] = pt.split('/').map((x) => parseInt(x))
            const isCreature = Number.isFinite(pw)
            void create({
              name: name.trim(),
              power: isCreature ? pw : undefined,
              toughness: isCreature ? tg || 0 : undefined,
              types: `Token ${isCreature ? 'Creature' : 'Artifact'} — ${name.trim()}`,
              q: `t:token !"${name.trim()}"${isCreature ? ` pow=${pw} tou=${tg}` : ''}${kws.includes('Flying') ? ' keyword:flying' : ''}`,
              colors,
              keywords: isCreature ? kws : [],
            })
          }}
        >
          Erstellen
        </Button>
      </div>
    </Sheet>
  )
}
