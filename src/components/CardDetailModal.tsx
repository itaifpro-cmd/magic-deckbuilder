/** Global card detail modal (opened via useUi().openCard). */
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { clsx } from 'clsx'
import { Crown, Heart, Layers, Plus, RotateCw, Star, Zap } from 'lucide-react'
import { useUi } from '@/store/ui'
import { useDecks, toDeckCard } from '@/store/decks'
import { useFavorites } from '@/store/favorites'
import { useSettings } from '@/store/settings'
import { usePrints } from '@/store/prints'
import { Sheet } from '@/components/ui/Sheet'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/controls'
import { ErrorState } from '@/components/ui/ErrorState'
import { ManaCost, OracleText } from '@/components/cards/ManaCost'
import { SetIcon } from '@/components/cards/SetIcon'
import { ColorPips } from '@/components/cards/ColorPips'
import { ExternalLinks } from '@/components/ExternalLinks'
import { CommanderDecklists } from '@/components/deck/CommanderDecklists'
import { CardInsights } from '@/components/cards/CardInsights'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { cardLinks } from '@/lib/links'
import { cardsUrl } from '@/lib/searchQuery'
import { NEEDS_ACCOUNT, requireAccount } from '@/lib/account/gate'
import {
  cardImage, getCardById, getCardByName, getPrints, isCommanderEligible, priceEur, priceUsd, type ScryfallCard,
} from '@/lib/scryfall'

const RARITY_DE: Record<string, string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', mythic: 'Mythic', special: 'Special', bonus: 'Bonus' }
const FORMATS: [string, string][] = [
  ['commander', 'Commander'], ['oathbreaker', 'Oathbreaker'], ['brawl', 'Brawl'], ['standard', 'Standard'], ['pioneer', 'Pioneer'],
  ['modern', 'Modern'], ['legacy', 'Legacy'], ['vintage', 'Vintage'], ['pauper', 'Pauper'], ['duel', 'Duel Commander'],
]

export function formatPrice(eur: number | null, usd: number | null, currency: 'eur' | 'usd') {
  if (currency === 'usd') return usd != null ? `$${usd.toFixed(2)}` : eur != null ? `${eur.toFixed(2)} €` : '–'
  return eur != null ? `${eur.toFixed(2).replace('.', ',')} €` : usd != null ? `$${usd.toFixed(2)}` : '–'
}

export function CardDetailModal() {
  const target = useUi((s) => s.cardDetail)
  const close = useUi((s) => s.closeCard)
  const open = !!target

  const isFull = !!target && (target as ScryfallCard).object === 'card'
  const { data: fetched, error, loading, reload } = useAsync<ScryfallCard | undefined>(
    async () => {
      if (!target || isFull) return undefined
      const t = target as { name: string; id?: string }
      return t.id ? getCardById(t.id) : getCardByName(t.name)
    },
    [target],
    open && !isFull,
  )
  const base = isFull ? (target as ScryfallCard) : fetched
  const [print, setPrint] = useState<ScryfallCard | undefined>()
  useEffect(() => setPrint(undefined), [target])
  const card = print ?? base

  return (
    <Sheet open={open} onClose={close} side="center" wide title={card?.name ?? (target as { name?: string })?.name ?? ''}>
      {!card && loading && (
        <div className="grid h-64 place-items-center">
          <Spinner />
        </div>
      )}
      {!card && error && <ErrorState error={error} onRetry={reload} />}
      {card && base && <CardDetailBody card={card} base={base} onPrint={setPrint} onClose={close} />}
    </Sheet>
  )
}

function CardDetailBody({ card, base, onPrint, onClose }: { card: ScryfallCard; base: ScryfallCard; onPrint: (c: ScryfallCard) => void; onClose: () => void }) {
  const navigate = useNavigate()
  const [face, setFace] = useState(0)
  const [showDecks, setShowDecks] = useState(false)
  const [allFormats, setAllFormats] = useState(false)
  const currency = useSettings((s) => s.currency)
  const decks = useDecks((s) => s.decks)
  const { addCard, createDeck, setCommander } = useDecks.getState()
  const fav = useFavorites((s) => !!s.cards[card.name])
  const toggleFav = useFavorites((s) => s.toggle)
  const pushRecent = useFavorites((s) => s.pushRecent)
  const eligible = isCommanderEligible(card)
  const prints = useAsync(() => getPrints(base), [base.oracle_id ?? base.name])
  const favList = usePrints((s) => s.favs[base.name.toLowerCase()])
  const favIds = useMemo(() => (favList ?? []).map((f) => f.id), [favList])
  const preferredId = favIds[0]
  const isPreferred = preferredId === card.id
  // Favourites first (preferred first), then Scryfall's order
  const sortedPrints = useMemo(() => {
    const list = prints.data ?? []
    const rank = (id: string) => { const i = favIds.indexOf(id); return i < 0 ? Infinity : i }
    return [...list].sort((a, b) => rank(a.id) - rank(b.id))
  }, [prints.data, favIds])
  const togglePreferred = () => {
    if (!requireAccount(NEEDS_ACCOUNT.prints)) return
    const ps = usePrints.getState()
    if (isPreferred) {
      ps.remove(base.name, card.id)
      toast.success('Lieblingsdruck entfernt')
      return
    }
    if (!favIds.includes(card.id)) ps.toggle(card)
    ps.makePreferred(base.name, card.id)
    toast.success(`Lieblingsdruck: ${card.set_name}`)
  }
  const faces = card.card_faces && card.card_faces.length > 1 ? card.card_faces : null
  const doubleImg = !!card.card_faces?.[1]?.image_uris

  useEffect(() => {
    pushRecent({ id: card.id, name: card.name, image: cardImage(card, 'normal'), art: cardImage(card, 'art_crop') })
    setFace(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id])

  const links = useMemo(() => cardLinks(card, { commander: eligible }), [card, eligible])
  const legal = card.legalities?.commander
  const shownFace = faces ? faces[face] ?? faces[0] : null

  const addTo = (deckId: string) => {
    const deck = decks.find((d) => d.id === deckId)
    if (!deck) return
    if (eligible && deck.commanders.length === 0) {
      setCommander(deckId, card)
      toast.success(`${card.name} ist jetzt Commander von „${deck.name}“`)
    } else {
      const r = addCard(deckId, card)
      if (r.ok) toast.success(`${card.name} → „${deck.name}“`, { label: 'Öffnen', onClick: () => { onClose(); navigate(`/decks/${deckId}`) } })
      else toast.error(r.reason ?? 'Konnte nicht hinzugefügt werden')
    }
    setShowDecks(false)
  }

  const newCommanderDeck = () => {
    const d = createDeck({ name: `${card.name.split(',')[0]}`, commanders: [toDeckCard(card)], source: 'manual' })
    onClose()
    navigate(`/decks/${d.id}`)
  }

  return (
    <div className="space-y-6">
    <div className="grid gap-6 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
      <div className="mx-auto w-full max-w-[300px]">
        <div className="relative">
          <img
            src={cardImage(card, 'large', doubleImg ? face : 0) ?? cardImage(card, 'normal')}
            alt={card.name}
            className="card-frame w-full shadow-[0_30px_60px_-20px_rgba(0,0,0,.9)] ring-1 ring-white/10"
          />
          {faces && (
            <button
              onClick={() => setFace((f) => (f + 1) % faces.length)}
              className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium backdrop-blur hover:bg-black/85"
            >
              <RotateCw size={14} /> {doubleImg ? 'Umdrehen' : 'Andere Seite'}
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm">
          <div className="rounded-xl bg-surface-2 py-2 ring-1 ring-line">
            <div className="text-[11px] text-muted">Preis</div>
            <div className="font-semibold">{formatPrice(priceEur(card), priceUsd(card), currency)}</div>
          </div>
          <div className="rounded-xl bg-surface-2 py-2 ring-1 ring-line">
            <div className="text-[11px] text-muted">EDHREC-Rang</div>
            <div className="font-semibold">{card.edhrec_rank ? `#${card.edhrec_rank.toLocaleString('de-DE')}` : '–'}</div>
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-5">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-xl font-semibold">{shownFace?.name ?? card.name}</h3>
            <ManaCost cost={shownFace?.mana_cost ?? card.mana_cost} size={18} />
          </div>
          <div className="mt-1 text-sm text-ink-2">{shownFace?.type_line ?? card.type_line}</div>
          <div className="mt-3 rounded-xl bg-surface-2/70 p-4 text-[15px] ring-1 ring-line">
            <OracleText text={shownFace ? shownFace.oracle_text : card.oracle_text} />
            {(shownFace?.power ?? card.power) && (
              <div className="mt-3 inline-flex rounded-lg bg-surface-3 px-2.5 py-1 text-sm font-semibold">
                {shownFace?.power ?? card.power}/{shownFace?.toughness ?? card.toughness}
              </div>
            )}
            {(shownFace?.loyalty ?? card.loyalty) && (
              <div className="mt-3 inline-flex rounded-lg bg-surface-3 px-2.5 py-1 text-sm font-semibold">Loyalität {shownFace?.loyalty ?? card.loyalty}</div>
            )}
            {(shownFace?.flavor_text ?? card.flavor_text) && <p className="mt-3 text-sm italic text-muted">{shownFace?.flavor_text ?? card.flavor_text}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <button
            type="button"
            onClick={() => {
              onClose()
              navigate(`/sets/${card.set}`)
            }}
            className="group flex items-center gap-2 text-left"
            title="Set ansehen"
          >
            <SetIcon code={card.set} rarity={card.rarity} size={20} />
            <span>
              <span className="group-hover:text-gold-2 group-hover:underline">{card.set_name}</span>{' '}
              <span className="text-muted">· {card.set.toUpperCase()} #{card.collector_number} · {RARITY_DE[card.rarity] ?? card.rarity}</span>
            </span>
          </button>
          {card.artist && (
            <button
              type="button"
              onClick={() => {
                onClose()
                navigate(cardsUrl({ artist: card.artist!, unique: 'art' }))
              }}
              className="text-muted hover:text-ink hover:underline"
              title="Weitere Karten dieses Künstlers"
            >
              Illustration: {card.artist}
            </button>
          )}
          <span className="flex items-center gap-1.5 text-muted">
            Farbidentität <ColorPips colors={card.color_identity} size={15} />
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <span
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1',
              legal === 'legal' ? 'bg-success/10 text-success ring-success/30' : legal === 'banned' ? 'bg-danger/10 text-[#ff8a87] ring-danger/30' : 'bg-white/5 text-muted ring-line',
            )}
          >
            Commander: {legal === 'legal' ? 'legal' : legal === 'banned' ? 'gebannt' : 'nicht legal'}
          </span>
          {card.game_changer && (
            <Link to="/gamechangers" onClick={close} className="inline-flex items-center gap-1 rounded-full bg-[var(--mark-gc)]/15 px-3 py-1 text-xs font-semibold text-[var(--mark-gc)] ring-1 ring-[var(--mark-gc)]/40 hover:bg-[var(--mark-gc)]/25">
              <Zap size={12} fill="currentColor" /> Game Changer
            </Link>
          )}
          {eligible && <span className="inline-flex items-center gap-1 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-ink-2 ring-1 ring-line"><Crown size={12} /> Kann Commander sein</span>}
          <button onClick={() => setAllFormats((v) => !v)} className="rounded-full px-2 py-1 text-xs text-muted hover:text-ink">
            {allFormats ? 'Weniger' : 'Alle Formate'}
          </button>
        </div>
        {allFormats && (
          <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-3">
            {FORMATS.map(([k, label]) => {
              const v = card.legalities?.[k]
              return (
                <div key={k} className="flex items-center justify-between rounded-lg bg-surface-2 px-2.5 py-1.5 ring-1 ring-line">
                  <span>{label}</span>
                  <span className={v === 'legal' ? 'text-success' : v === 'banned' ? 'text-[#ff8a87]' : 'text-muted'}>{v === 'legal' ? 'legal' : v === 'banned' ? 'gebannt' : v === 'restricted' ? 'restr.' : '–'}</span>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setShowDecks((v) => !v)}>
            Zu Deck hinzufügen
          </Button>
          <Button variant={fav ? 'outline' : 'secondary'} icon={<Heart size={16} className={fav ? 'fill-[#ff6b8b] text-[#ff6b8b]' : ''} />} onClick={() => toggleFav({ id: card.id, name: card.name, image: cardImage(card), art: cardImage(card, 'art_crop') })}>
            {fav ? 'Favorit' : 'Merken'}
          </Button>
        </div>
        {showDecks && (
          <div className="rounded-xl bg-surface-2 p-2 ring-1 ring-line">
            {decks.length === 0 ? (
              <div className="p-3 text-sm text-muted">Noch keine Decks. {eligible ? 'Starte mit „Neues Deck“ – diese Karte wird dein Commander.' : 'Lege zuerst ein Deck an.'}</div>
            ) : (
              <div className="max-h-[min(60dvh,36rem)] space-y-1 overflow-y-auto">
                {decks.map((d) => (
                  <button key={d.id} onClick={() => addTo(d.id)} className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-white/5">
                    {d.coverArt ? <img src={d.coverArt} alt="" className="h-9 w-12 rounded-md object-cover" /> : <span className="h-9 w-12 rounded-md bg-surface-3" />}
                    <span className="min-w-0 flex-1 truncate text-sm">{d.name}</span>
                    <span className="text-xs text-muted">{d.commanders.length + d.cards.reduce((s, c) => s + c.qty, 0)}/100</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {eligible && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-gold/5 p-2.5 ring-1 ring-gold/20">
            <span className="flex basis-full items-center gap-1.5 px-0.5 text-sm font-medium text-gold-2">
              <Crown size={15} /> Als Commander
            </span>
            <Button size="sm" icon={<Plus size={14} />} onClick={newCommanderDeck} className="flex-1">
              Neues Deck bauen
            </Button>
            <Button
              size="sm"
              icon={<Layers size={14} />}
              onClick={() => {
                onClose()
                navigate(`/discover?commander=${encodeURIComponent(card.name)}`)
              }}
              className="flex-1"
              title="Decks mit diesem Commander (EDHREC)"
            >
              Decks ansehen
            </Button>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-sm font-medium">Drucke {prints.data ? <span className="text-muted">({prints.data.length})</span> : null}</div>
            <button
              type="button"
              onClick={togglePreferred}
              className={clsx(
                'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition',
                isPreferred ? 'bg-gold/15 text-gold ring-gold/40 hover:bg-gold/25' : 'text-ink-2 ring-line hover:ring-line-strong',
              )}
              title={isPreferred ? 'Lieblingsdruck entfernen' : 'Diesen Druck als Lieblingsdruck merken (wird beim Hinzufügen zu Decks verwendet)'}
            >
              <Star size={13} className={isPreferred ? 'fill-gold text-gold' : ''} />
              {isPreferred ? 'Lieblingsdruck' : 'Als Lieblingsdruck'}
            </button>
          </div>
          {prints.loading ? (
            <div className="flex gap-2">
              {Array.from({ length: 5 }, (_, i) => <div key={i} className="card-frame skeleton w-20 shrink-0 rounded-md" />)}
            </div>
          ) : (
            <div className="scroll-x gap-2 pb-1">
              {sortedPrints.map((p) => (
                <button key={p.id} onClick={() => onPrint(p)} className={clsx('relative w-20 shrink-0 rounded-md p-0.5 transition', p.id === card.id ? 'ring-2 ring-gold' : 'ring-1 ring-transparent hover:ring-line-strong')} title={`${p.set_name} (${p.released_at ?? ''})${p.id === preferredId ? ' · Lieblingsdruck' : favIds.includes(p.id) ? ' · Favorit' : ''}`}>
                  {favIds.includes(p.id) && (
                    <span className="absolute right-1 top-1 z-10 grid size-5 place-items-center rounded-full bg-black/70 backdrop-blur">
                      <Star size={11} className={p.id === preferredId ? 'fill-gold text-gold' : 'text-gold'} />
                    </span>
                  )}
                  <img src={cardImage(p, 'small')} alt={p.set_name} loading="lazy" className="card-frame w-full rounded-[4.75%/3.5%]" />
                  <div className="mt-1 flex items-center justify-center gap-1 text-[10px] text-muted">
                    <SetIcon code={p.set} rarity={p.rarity} size={11} />
                    {p.set.toUpperCase()}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <ExternalLinks links={links} />
      </div>
    </div>
    <CardInsights key={`ins-${base.oracle_id ?? base.name}`} card={base} onClose={onClose} />
    {eligible && <CommanderDecklists key={base.oracle_id ?? base.name} name={base.name} />}
    </div>
  )
}
