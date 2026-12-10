import { Link } from 'react-router'
import { Layers3 } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { CardLibrary } from '@/components/library/CardLibrary'

/** Card library: categories (top cards, game changers, lands, combos, salt, tags …), deck-editor-like grouping. */
export default function CardsPage() {
  return (
    <Page>
      <PageTitle
        eyebrow="Kartenbibliothek"
        title="Karten"
        subtitle="Alle Karten wie im Deck-Editor: nach Typ gruppiert, mit Top-Listen, Game Changern, Landbasen, Combos, Tags und allen Filtern. Scryfall-Syntax funktioniert auch."
        action={
          <Link to="/sets" className="hidden h-10 items-center gap-2 rounded-xl bg-surface-2 px-3.5 text-sm font-medium text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong sm:flex">
            <Layers3 size={16} /> Alle Sets
          </Link>
        }
      />
      <CardLibrary />
    </Page>
  )
}
