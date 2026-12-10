/**
 * Management view for favourite printings ("Lieblingsversionen").
 */
import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { AnimatePresence, motion } from 'motion/react'
import { Crown, Layers, Star, Trash2 } from 'lucide-react'
import { EmptyState, SearchInput } from '@/components/ui/controls'
import { confirmDialog } from '@/components/ui/confirm'
import { SetIcon } from '@/components/cards/SetIcon'
import { CardImage } from '@/components/cards/CardImage'
import { useUi } from '@/store/ui'
import { usePrints } from '@/store/prints'
import { usePrintPicker } from './printPickerStore'

export function FavoritesManager() {
  const favs = usePrints((s) => s.favs)
  const { makePreferred, remove } = usePrints.getState()
  const [q, setQ] = useState('')
  const groups = useMemo(
    () =>
      Object.values(favs)
        .filter((l) => l.length && (!q || l[0].name.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => a[0].name.localeCompare(b[0].name)),
    [favs, q],
  )
  const total = Object.values(favs).reduce((s, l) => s + l.length, 0)

  if (!total)
    return (
      <EmptyState
        icon={<Star size={28} />}
        title="Noch keine Lieblingsversionen"
        text="Markiere im Versionen-Dialog (Klick auf eine Karte im Deck) oder per Rechtsklick → „Version als Favorit“ eine Version mit ★. Favoriten werden beim Hinzufügen und Importieren automatisch verwendet."
      />
    )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} placeholder="Karte suchen …" wrapperClassName="w-full sm:w-72" />
        <span className="text-sm text-muted">
          {total} Favoriten für {Object.keys(favs).length} Karten · die erste Version wird automatisch verwendet
        </span>
      </div>
      <div className="space-y-3">
        <AnimatePresence initial={false}>
          {groups.map((list) => (
            <motion.section key={list[0].name} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-2xl bg-surface p-3 ring-1 ring-line">
              <div className="mb-2 flex items-center gap-2">
                <button type="button" onClick={() => useUi.getState().openCard({ name: list[0].name, id: list[0].id })} className="truncate font-medium hover:text-gold-2">
                  {list[0].name}
                </button>
                <span className="text-xs text-muted">{list.length} {list.length === 1 ? 'Version' : 'Versionen'}</span>
                <button
                  type="button"
                  className="ml-auto flex items-center gap-1 text-xs text-muted hover:text-ink"
                  onClick={() => usePrintPicker.getState().open({ deckId: '', board: 'main', name: list[0].name, printId: list[0].id, browse: true })}
                >
                  <Layers size={13} /> Alle Versionen
                </button>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-1">
                {list.map((f, i) => (
                  <div key={f.id} className="w-[132px] shrink-0">
                    <div className={clsx('relative rounded-[5%] transition', i === 0 && 'ring-2 ring-gold ring-offset-2 ring-offset-surface')}>
                      <CardImage favArt={false} card={{ name: f.name, image: f.image, backImage: f.backImage, id: f.id, typeLine: f.typeLine }} />
                      {i === 0 && (
                        <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-gold px-1.5 py-0.5 text-[10px] font-semibold text-bg">
                          <Crown size={10} /> Standard
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] text-ink-2">
                      <SetIcon code={f.set} rarity={f.rarity} size={13} />
                      <span className="truncate">{f.setName ?? f.set.toUpperCase()}</span>
                    </div>
                    <div className="text-[11px] text-muted">
                      {f.set.toUpperCase()} #{f.collector}
                      {f.releasedAt ? ` · ${f.releasedAt.slice(0, 4)}` : ''}
                    </div>
                    <div className="mt-1 flex gap-1">
                      {i > 0 && (
                        <button type="button" onClick={() => makePreferred(f.name, f.id)} className="flex-1 rounded-md bg-surface-3 px-1.5 py-1 text-[11px] hover:bg-white/10">
                          Als Standard
                        </button>
                      )}
                      <button type="button" onClick={async () => {
                          if (await confirmDialog({ title: 'Lieblingsversion entfernen?', text: `${f.name} (${f.set.toUpperCase()} #${f.collector}) wird nicht mehr als Favorit verwendet.`, confirmLabel: 'Entfernen', image: f.image })) remove(f.name, f.id)
                        }} className="grid h-6 w-7 place-items-center rounded-md text-muted hover:bg-danger/15 hover:text-danger" aria-label="Favorit entfernen">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}
