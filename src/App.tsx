import { lazy, Suspense, useEffect } from 'react'
import { useAuth } from '@/store/auth'
import { HashRouter, Route, Routes, useLocation } from 'react-router'
import { AppShell } from '@/components/layout/AppShell'
import { CardPreviewProvider } from '@/components/cards/CardPreview'
import { CardMenuProvider } from '@/components/cards/CardContextMenu'
import { PrintPickerHost } from '@/components/deck/PrintPicker'
import { Toaster } from '@/components/ui/toast'
import { ConfirmHost } from '@/components/ui/confirm'
import { CustomArtEditorHost } from '@/components/customArt/CustomArtEditorHost'
import { CardDetailModal } from '@/components/CardDetailModal'
import { CommandPalette } from '@/components/CommandPalette'
import { useCardStatus } from '@/lib/cardStatus'
import { Spinner } from '@/components/ui/controls'
import { LoginDialog } from '@/components/account/LoginDialog'
import { NeedsAccount } from '@/components/account/NeedsAccount'
import { WhatsNew } from '@/components/changelog/WhatsNew'

const Home = lazy(() => import('@/pages/Home'))
const CommanderBrowse = lazy(() => import('@/pages/commander/CommanderBrowse'))
const CommanderDetail = lazy(() => import('@/pages/commander/CommanderDetail'))
const DecksPage = lazy(() => import('@/pages/decks/DecksPage'))
const DeckEditor = lazy(() => import('@/pages/decks/DeckEditor'))
const PlayerDeckPage = lazy(() => import('@/pages/decks/PlayerDeckPage'))
const NewsPage = lazy(() => import('@/pages/news/NewsPage'))
const SetDetail = lazy(() => import('@/pages/sets/SetDetail'))
const CardsPage = lazy(() => import('@/pages/cards/CardsPage'))
const SetsPage = lazy(() => import('@/pages/sets/SetsPage'))
const DiscoverPage = lazy(() => import('@/pages/discover/DiscoverPage'))
const AdvisorPage = lazy(() => import('@/pages/advisor/AdvisorPage'))
const DeckPrint = lazy(() => import('@/pages/decks/DeckPrint'))
const PreconsPage = lazy(() => import('@/pages/precons/PreconsPage'))
const PreconDetail = lazy(() => import('@/pages/precons/PreconDetail'))
const SettingsPage = lazy(() => import('@/pages/Settings'))
const PlayHub = lazy(() => import('@/pages/play/PlayHub'))
const GamePage = lazy(() => import('@/pages/play/GamePage'))
const SharedDeckPage = lazy(() => import('@/pages/decks/SharedDeck'))
const GameChangersPage = lazy(() => import('@/pages/gamechangers/GameChangersPage'))
const ArtworksPage = lazy(() => import('@/pages/artworks/ArtworksPage'))
const FavoritesPage = lazy(() => import('@/pages/favorites/FavoritesPage'))
const ChangelogPage = lazy(() => import('@/pages/changelog/ChangelogPage'))

function Fallback() {
  return (
    <div className="grid min-h-[50dvh] place-items-center">
      <Spinner />
    </div>
  )
}

function ShellRoutes() {
  const { pathname } = useLocation()
  // The game board is a full-screen experience without the navigation chrome.
  if (pathname.startsWith('/play/game/')) {
    return (
      <Suspense fallback={<Fallback />}>
        <Routes>
          <Route path="/play/game/:id" element={<NeedsAccount title="Spielen mit Konto" text="Spiele gegen die KI, Spielstände und KI-Spieler gibt es mit Konto."><GamePage /></NeedsAccount>} />
        </Routes>
      </Suspense>
    )
  }
  return (
    <AppShell>
      <Suspense fallback={<Fallback />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/cards" element={<CardsPage />} />
          <Route path="/sets" element={<SetsPage />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/advisor" element={<AdvisorPage />} />
          <Route path="/commander" element={<CommanderBrowse />} />
          <Route path="/commander/:slug" element={<CommanderDetail />} />
          <Route path="/precons" element={<PreconsPage />} />
          <Route path="/precons/:slug" element={<PreconDetail />} />
          <Route path="/decks" element={<DecksPage />} />
          <Route path="/decks/:id" element={<DeckEditor />} />
          <Route path="/decks/:id/print" element={<DeckPrint />} />
          <Route path="/play" element={<NeedsAccount title="Spielen mit Konto" text="Spiele gegen die KI, Spielstände und KI-Spieler gibt es mit Konto. Melde dich an, um loszulegen."><PlayHub /></NeedsAccount>} />
          <Route path="/news" element={<NewsPage />} />
          <Route path="/gamechangers" element={<GameChangersPage />} />
          <Route path="/artworks" element={<NeedsAccount title="Eigene Artworks mit Konto" text="Deine Bilder auf echten Karten gibt es mit Konto. Melde dich an, um Artworks zu erstellen."><ArtworksPage /></NeedsAccount>} />
          <Route path="/favorites" element={<NeedsAccount title="Favoriten mit Konto" text="Lieblingskarten und Lieblingsdrucke werden in deinem Konto gespeichert. Melde dich an, um sie zu nutzen."><FavoritesPage /></NeedsAccount>} />
          <Route path="/sets/:code" element={<SetDetail />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/changelog" element={<ChangelogPage />} />
          <Route path="/s/:id" element={<SharedDeckPage />} />
          <Route path="/deck/edhrec/:hash" element={<PlayerDeckPage />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
      {/* not over a running game: it waits until the player is back in the app */}
      {pathname !== '/changelog' && <WhatsNew />}
    </AppShell>
  )
}

export default function App() {
  useEffect(() => useAuth.getState().init(), [])
  // Game Changer / banned lists for the card marks (cached 12 h)
  useEffect(() => {
    const t = setTimeout(() => void useCardStatus.getState().load(), 1500)
    return () => clearTimeout(t)
  }, [])
  return (
    <HashRouter>
      <CardPreviewProvider>
        <CardMenuProvider>
          <ShellRoutes />
          <CardDetailModal />
          <LoginDialog />
          <CommandPalette />
          <PrintPickerHost />
          <CustomArtEditorHost />
          <ConfirmHost />
          <Toaster />
        </CardMenuProvider>
      </CardPreviewProvider>
    </HashRouter>
  )
}
