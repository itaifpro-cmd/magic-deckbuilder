import { Link } from 'react-router'
import { Layers3 } from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { CardSearch } from '@/components/search/CardSearch'

/** Full card database: Dreamborn-like sidebar filters on desktop, filter sheet on mobile. */
export default function CardsPage() {
  return (
    <Page>
      <PageTitle
        eyebrow="Kartendatenbank"
        title="Karten"
        subtitle="Volltextsuche über Name, Effekt, Typ und Schlüsselwörter – mit allen Filtern, die du zum Bauen brauchst. Scryfall-Syntax funktioniert auch."
        action={
          <Link to="/sets" className="hidden h-10 items-center gap-2 rounded-xl bg-surface-2 px-3.5 text-sm font-medium text-ink-2 ring-1 ring-line transition hover:text-ink hover:ring-line-strong sm:flex">
            <Layers3 size={16} /> Alle Sets
          </Link>
        }
      />
      <CardSearch syncUrl />
    </Page>
  )
}
