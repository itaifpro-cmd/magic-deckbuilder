import { useCallback, useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { Plus, RefreshCw, Shuffle } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { CardImage } from '@/components/cards/CardImage'
import type { Deck, DeckCard } from '@/store/decks'
import { primaryType } from './grouping'

function shuffle<T>(a: T[]): T[] {
  const arr = [...a]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function SampleHand({ deck }: { deck: Deck }) {
  const [library, setLibrary] = useState<DeckCard[]>([])
  const [hand, setHand] = useState<DeckCard[]>([])
  const [mulls, setMulls] = useState(0)

  const deal = useCallback((resetMull = true) => {
    const pool = shuffle(deck.cards.flatMap((c) => Array.from({ length: c.qty }, () => c)))
    setHand(pool.slice(0, 7))
    setLibrary(pool.slice(7))
    if (resetMull) setMulls(0)
  }, [deck.cards])

  useEffect(() => deal(), [deal])

  const lands = hand.filter((c) => primaryType(c.typeLine) === 'Länder').length
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<Shuffle size={16} />} onClick={() => deal()}>Neue Hand</Button>
        <Button
          icon={<RefreshCw size={16} />}
          onClick={() => {
            deal(false)
            setMulls((m) => m + 1)
          }}
        >
          Mulligan
        </Button>
        <Button icon={<Plus size={16} />} disabled={!library.length} onClick={() => { setHand((h) => [...h, library[0]]); setLibrary((l) => l.slice(1)) }}>
          Karte ziehen
        </Button>
        <span className="ml-auto text-sm text-muted">
          {hand.length} Karten · {lands} Länder{mulls > 0 ? ` · ${mulls}. Mulligan${mulls > 1 ? ` (lege ${mulls - 1} unter die Bibliothek – der erste ist frei)` : ' (frei)'}` : ''}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2.5 md:grid-cols-[repeat(auto-fill,minmax(140px,1fr))]">
        {hand.map((c, i) => (
          <motion.div key={`${i}-${c.id}-${mulls}`} initial={{ opacity: 0, y: 12, rotate: -2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}>
            <CardImage favArt={false} card={{ name: c.name, image: c.image, backImage: c.backImage, id: c.id, typeLine: c.typeLine, custom: c.custom }} />
          </motion.div>
        ))}
      </div>
      {!deck.cards.length && <div className="text-sm text-muted">Das Deck hat noch keine Karten.</div>}
    </div>
  )
}
