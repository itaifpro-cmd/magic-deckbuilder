/**
 * Profile & settings: profile, Claude API key (own key, local only), deckbuilder + game options,
 * backup/restore of all local data, install as app, account connections (honest status), credits.
 */
import { ART_STYLE_OPTIONS, SLIDESHOW_SPEEDS } from '@/components/search/ArtModeMenu'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { CHANGELOG } from '@/data/changelog'
import { clsx } from 'clsx'
import {
  AppWindow,
  Check,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Palette,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  User,
  Wand2,
} from 'lucide-react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { AccountPanel } from '@/components/account/Account'
import { Button } from '@/components/ui/Button'
import { Segmented, Spinner, TextInput, Toggle } from '@/components/ui/controls'
import { HotkeyEditor } from '@/game/HotkeyEditor'
import { Sheet } from '@/components/ui/Sheet'
import { confirmDialog } from '@/components/ui/confirm'
import { toast } from '@/components/ui/toast'
import { useAsync } from '@/hooks/useAsync'
import { PLAYER_COLORS, usePlayers } from '@/store/players'
import { useSettings } from '@/store/settings'
import { forgeAvailable } from '@/forge/config'
import { ACCENTS, type AccentId } from '@/lib/accent'
import { LogoMark } from '@/components/brand/LogoMark'
import { useDecks } from '@/store/decks'
import { usePrints } from '@/store/prints'
import { useGames } from '@/store/games'
import { AI_MODELS, AiError, askClaude, getAiKey, maskKey, setAiKey, setAiModel, useAiSettings } from '@/lib/ai'
import { clearCaches, downloadBackup, formatBytes, readBackupFile, requestPersistence, restoreBackup, storageInfo, summarize, type Backup } from '@/lib/backup'
import { useInstall } from '@/lib/install'
import { autocomplete, cardImage, getCardByName } from '@/lib/scryfall'
import { NEEDS_ACCOUNT, requireAccount, useHasAccount } from '@/lib/account/gate'

const SECTIONS = [
  { id: 'konto', label: 'Konto', icon: Cloud },
  { id: 'profil', label: 'Profil', icon: User },
  { id: 'darstellung', label: 'Darstellung', icon: Palette },
  { id: 'ai', label: 'KI (Claude)', icon: Sparkles },
  { id: 'deckbuilder', label: 'Deckbuilder', icon: Layers },
  { id: 'spiel', label: 'Spiel', icon: Swords },
  { id: 'daten', label: 'Daten & Backup', icon: HardDrive },
  { id: 'app', label: 'App', icon: AppWindow },
  { id: 'konten', label: 'Konten', icon: Link2 },
  { id: 'ueber', label: 'Über & Credits', icon: Info },
] as const

export default function SettingsPage() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  const [flash, setFlash] = useState<string | null>(null)

  // deep links like /settings#ai
  useEffect(() => {
    const id = hash.replace('#', '')
    if (!id) return
    const t = setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setFlash(id)
      setTimeout(() => setFlash(null), 1600)
    }, 120)
    return () => clearTimeout(t)
  }, [hash])

  // scroll spy: highlight the section in view (and keep its chip visible on mobile)
  const [active, setActive] = useState<string>(SECTIONS[0].id)
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (hit) setActive(hit.target.id)
      },
      { rootMargin: '-25% 0px -65% 0px' },
    )
    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    const chip = document.querySelector<HTMLElement>(`[data-sec="${active}"]`)
    const bar = chip?.parentElement
    if (chip && bar && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: chip.offsetLeft - bar.clientWidth / 2 + chip.clientWidth / 2, behavior: 'smooth' })
  }, [active])

  const jump = (id: string) => {
    if (hash === `#${id}`) document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else navigate({ hash: id }, { replace: true })
  }

  return (
    <Page>
      <PageTitle eyebrow="Einstellungen" title="Profil & Einstellungen" subtitle="Einstellungen gelten auf diesem Gerät. Decks, Favoriten und Spiele gibt es mit Konto – auf allen Geräten." />
      <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-8">
        <nav className="no-scrollbar sticky top-14 z-20 -mx-4 mb-5 flex gap-1.5 overflow-x-auto bg-bg/85 px-4 py-2 backdrop-blur md:top-16 lg:top-24 lg:mx-0 lg:mb-0 lg:block lg:h-fit lg:space-y-0.5 lg:bg-transparent lg:p-0 lg:backdrop-blur-none" aria-label="Abschnitte">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              data-sec={s.id}
              onClick={() => jump(s.id)}
              className={clsx(
                'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-sm text-ink-2 ring-1 ring-line transition hover:text-ink lg:w-full lg:rounded-lg lg:px-2.5 lg:py-2 lg:ring-0 lg:hover:bg-white/5',
                active === s.id && 'bg-surface-2 text-ink ring-line-strong lg:bg-white/6',
              )}
            >
              <s.icon size={15} className="shrink-0 text-muted" />
              {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-5">
          <CloudSection flash={flash} />
          <ProfileSection flash={flash} />
          <AppearanceSection flash={flash} />
          <AiSection flash={flash} />
          <DeckbuilderSection flash={flash} />
          <GameSection flash={flash} />
          <DataSection flash={flash} />
          <AppSection flash={flash} />
          <AccountsSection flash={flash} />
          <AboutSection flash={flash} />
        </div>
      </div>
    </Page>
  )
}

function Section({ id, title, icon, subtitle, children, flash }: { id: string; title: string; icon: ReactNode; subtitle?: ReactNode; children: ReactNode; flash: string | null }) {
  return (
    <section id={id} className={clsx('scroll-mt-32 rounded-2xl border bg-surface p-4 transition-colors duration-700 md:p-6 lg:scroll-mt-24', flash === id ? 'border-gold/60' : 'border-line')}>
      <div className="mb-4 flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-gold ring-1 ring-line">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-tight">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium">{label}</div>
      {children}
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ profile

function ProfileSection({ flash }: { flash: string | null }) {
  const signedIn = useHasAccount()
  if (!signedIn)
    return (
      <Section id="profil" title="Profil" icon={<User size={18} />} subtitle="Dein Name und Avatar erscheinen in Partien und auf der Startseite." flash={flash}>
        <p className="text-sm text-muted">Dein Spielerprofil wird in deinem Konto gespeichert – melde dich oben unter „Konto“ an, um es zu bearbeiten.</p>
      </Section>
    )
  return <ProfileEditor flash={flash} />
}

function ProfileEditor({ flash }: { flash: string | null }) {
  const me = usePlayers((s) => s.me)
  const updateMe = usePlayers((s) => s.updateMe)
  const [name, setName] = useState(me.name)
  const [cardQ, setCardQ] = useState(me.avatarCard ?? '')
  const [busy, setBusy] = useState(false)
  const suggestions = useAsync(() => autocomplete(cardQ), [cardQ], cardQ.trim().length >= 2 && cardQ !== me.avatarCard)

  const setAvatar = async () => {
    if (!cardQ.trim()) return
    setBusy(true)
    try {
      const c = await getCardByName(cardQ.trim())
      updateMe({ avatar: cardImage(c, 'art_crop'), avatarCard: c.name })
      setCardQ(c.name)
      toast.success(`Avatar: ${c.name}`)
    } catch {
      toast.error('Karte nicht gefunden')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section id="profil" title="Profil" icon={<User size={18} />} subtitle="Dein Name und Avatar erscheinen in Partien und auf der Startseite." flash={flash}>
      <div className="flex flex-col gap-5 md:flex-row md:items-start">
        <div className="flex items-center gap-4 md:flex-col md:items-center">
          <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-full ring-2" style={{ ['--tw-ring-color' as string]: me.color }}>
            {me.avatar ? (
              <img src={me.avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full w-full place-items-center text-3xl font-semibold" style={{ background: `${me.color}22`, color: me.color }}>
                {(me.name || '?').slice(0, 1).toUpperCase()}
              </div>
            )}
          </div>
          <div className="text-xs text-muted md:text-center">
            {me.stats.games} {me.stats.games === 1 ? 'Partie' : 'Partien'} · {me.stats.wins} {me.stats.wins === 1 ? 'Sieg' : 'Siege'}
          </div>
        </div>
        <div className="grid flex-1 gap-4 sm:grid-cols-2">
          <Field label="Name">
            <TextInput
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() && name !== me.name && updateMe({ name: name.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              placeholder="Dein Name"
            />
          </Field>
          <Field label="Farbe">
            <div className="flex h-11 flex-wrap items-center gap-2">
              {PLAYER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => updateMe({ color: c })}
                  aria-label={`Farbe ${c}`}
                  className={clsx('grid h-8 w-8 place-items-center rounded-full ring-2 ring-offset-2 ring-offset-surface transition', me.color === c ? 'ring-white/80' : 'ring-transparent hover:ring-white/30')}
                  style={{ background: c }}
                >
                  {me.color === c && <Check size={15} className="text-black/70" />}
                </button>
              ))}
            </div>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Avatar aus Karten-Artwork" hint="Beliebige Karte – das Artwork wird als runder Avatar genutzt.">
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  void setAvatar()
                }}
              >
                <TextInput value={cardQ} onChange={(e) => setCardQ(e.target.value)} placeholder="z. B. Liliana of the Veil" list="mf-avatar-cards" />
                <datalist id="mf-avatar-cards">{suggestions.data?.slice(0, 10).map((n) => <option key={n} value={n} />)}</datalist>
                <Button type="submit" loading={busy} className="h-11">
                  Übernehmen
                </Button>
                {me.avatar && (
                  <Button type="button" variant="ghost" className="h-11" onClick={async () => {
                      if (await confirmDialog({ title: 'Avatar entfernen?', confirmLabel: 'Entfernen', image: me.avatar })) updateMe({ avatar: undefined, avatarCard: undefined })
                    }} aria-label="Avatar entfernen">
                    <Trash2 size={16} />
                  </Button>
                )}
              </form>
            </Field>
          </div>
        </div>
      </div>
    </Section>
  )
}

// ------------------------------------------------------------------ AI

function AiSection({ flash }: { flash: string | null }) {
  const { hasKey, model } = useAiSettings()
  const [draft, setDraft] = useState('')
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'err'; msg?: string }>({ state: 'idle' })

  const save = () => {
    const k = draft.trim()
    if (!k) return
    if (!/^sk-ant-/.test(k)) toast.info('Der Key beginnt normalerweise mit „sk-ant-“ – gespeichert, bitte testen.')
    setAiKey(k)
    setDraft('')
    setTest({ state: 'idle' })
  }
  const runTest = async () => {
    setTest({ state: 'busy' })
    try {
      const r = await askClaude({ system: 'Du bist ein Verbindungstest. Antworte mit genau einem Wort.', prompt: 'Antworte nur mit: OK', maxTokens: 1024 })
      setTest({ state: 'ok', msg: `Verbunden – Antwort von ${r.model ?? model}: „${r.text.trim().slice(0, 40)}“` })
    } catch (e) {
      setTest({ state: 'err', msg: e instanceof AiError ? e.message : (e as Error).message })
    }
  }

  return (
    <Section
      id="ai"
      title="KI (Claude)"
      icon={<Sparkles size={18} />}
      subtitle="Für den KI-Berater und Deck-Vorschläge. Ohne Key funktioniert alles lokal – oder du öffnest die Anfrage direkt in claude.ai."
      flash={flash}
    >
      <div className="space-y-5">
        <Field
          label="Anthropic API-Key"
          hint={
            <>
              Erstelle einen Key in der{' '}
              <a href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noreferrer" className="text-gold hover:underline">
                Claude Console <ExternalLink size={11} className="inline" />
              </a>
              . Die Nutzung wird über dein Console-Konto abgerechnet (ein Claude.ai-Abo zählt hier nicht).
            </>
          }
        >
          {hasKey ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface-2 px-3.5 font-mono text-sm ring-1 ring-success/40">
                <KeyRound size={15} className="shrink-0 text-success" />
                <span className="truncate">{maskKey(getAiKey())}</span>
              </div>
              <Button onClick={runTest} loading={test.state === 'busy'} icon={<Wand2 size={15} />} className="h-11">
                Testen
              </Button>
              <Button
                variant="danger"
                className="h-11"
                icon={<Trash2 size={15} />}
                onClick={async () => {
                  if (!(await confirmDialog({ title: 'API-Key entfernen?', text: 'Der KI-Berater nutzt danach keinen eigenen Schlüssel mehr. Du kannst ihn jederzeit neu eintragen.', confirmLabel: 'Entfernen' }))) return
                  setAiKey('')
                  setTest({ state: 'idle' })
                  toast.info('API-Key entfernt')
                }}
              >
                Entfernen
              </Button>
            </div>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
            >
              <TextInput type="password" autoComplete="off" spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="sk-ant-…" className="font-mono" />
              <Button type="submit" variant="primary" className="h-11" disabled={!draft.trim()}>
                Speichern
              </Button>
            </form>
          )}
          {test.state === 'ok' && <div className="mt-2 flex items-center gap-1.5 text-sm text-success"><Check size={15} /> {test.msg}</div>}
          {test.state === 'err' && <div className="mt-2 text-sm text-[#ff8a87]">{test.msg}</div>}
        </Field>

        <Field label="Modell">
          <div className="grid gap-2 sm:grid-cols-3">
            {AI_MODELS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAiModel(m.id)}
                className={clsx('rounded-xl p-3 text-left ring-1 transition', model === m.id ? 'bg-gold/10 ring-gold/50' : 'bg-surface-2 ring-line hover:ring-line-strong')}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-medium">
                  {m.label}
                  {model === m.id && <Check size={15} className="text-gold" />}
                </div>
                <div className="mt-0.5 text-xs text-muted">{m.hint}</div>
              </button>
            ))}
          </div>
        </Field>

        <div className="flex gap-3 rounded-xl bg-surface-2 p-3.5 text-sm leading-relaxed text-ink-2 ring-1 ring-line">
          <Lock size={16} className="mt-0.5 shrink-0 text-gold" />
          <div>
            Der Key bleibt <strong className="text-ink">nur in diesem Browser</strong> (localStorage) und wird ausschließlich direkt an <code className="text-ink">api.anthropic.com</code> gesendet – nie an
            einen anderen Server. Er ist <strong className="text-ink">nicht</strong> im Backup enthalten. Wer Zugriff auf dieses Gerät/Browserprofil hat, kann ihn auslesen: nutze am besten einen
            eigenen Key mit Ausgabenlimit und entferne ihn auf geteilten Geräten.
          </div>
        </div>
      </div>
    </Section>
  )
}

// ------------------------------------------------------------------ deckbuilder & game

function AppearanceSection({ flash }: { flash: string | null }) {
  const accent = useSettings((s) => s.accent)
  const set = useSettings((s) => s.set)
  return (
    <Section id="darstellung" title="Darstellung" icon={<Palette size={18} />} subtitle="Akzentfarbe für Buttons, Hervorhebungen und Logo" flash={flash}>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {(Object.keys(ACCENTS) as AccentId[]).map((id) => {
          const p = ACCENTS[id]
          const on = accent === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => set({ accent: id })}
              aria-pressed={on}
              className={clsx(
                'group flex flex-col items-center gap-2 rounded-xl border px-1 py-3 text-xs transition',
                on ? 'border-gold/60 bg-gold/10 text-ink' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-surface-2',
              )}
            >
              <span
                className="relative grid h-9 w-9 place-items-center rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,.35)]"
                style={{ background: `linear-gradient(180deg, rgb(${p.acc2}), rgb(${p.acc}) 55%, rgb(${p.deep}))` }}
              >
                {on && <Check size={16} style={{ color: p.on }} strokeWidth={3} />}
              </span>
              <span className="font-medium">{p.label}</span>
            </button>
          )
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-bg-2 p-3">
        <LogoMark className="h-8 w-8" />
        <span className="font-logo text-[17px] font-semibold text-gold-gradient">Command Zone</span>
        <span className="ml-auto inline-flex h-9 items-center rounded-lg bg-gradient-to-b from-gold-2 to-gold px-3 text-sm font-semibold text-on-gold">Vorschau</span>
      </div>
    </Section>
  )
}

function DeckbuilderSection({ flash }: { flash: string | null }) {
  const s = useSettings()
  return (
    <Section id="deckbuilder" title="Deckbuilder" icon={<Layers size={18} />} flash={flash}>
      <div className="divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <div className="text-sm font-medium">Währung</div>
            <div className="text-xs text-muted">Preise von Scryfall (Cardmarket bzw. TCGplayer)</div>
          </div>
          <Segmented
            value={s.currency}
            onChange={(v) => s.set({ currency: v })}
            options={[
              { value: 'eur', label: '€ Euro' },
              { value: 'usd', label: '$ US-Dollar' },
            ]}
          />
        </div>
        <Toggle checked={s.hoverPreview} onChange={(v) => s.set({ hoverPreview: v })} label="Große Vorschau beim Überfahren" description="Desktop: Karte vergrößert anzeigen, wenn die Maus darüber ist" />
        <Toggle
          checked={s.markCards}
          onChange={(v) => s.set({ markCards: v })}
          label="Game Changer & gebannte Karten markieren"
          description="Rahmen mit Symbol und Text auf allen Kartenbildern – auch ohne Farbsehen unterscheidbar"
        />
        <Toggle
          checked={s.showAltArts}
          onChange={(v) => s.set({ showAltArts: v })}
          label="Alternative Artworks anzeigen"
          description="Im Deck-Editor: kleines Bild-Symbol mit Anzahl, wenn es eine Karte mit anderen Artworks gibt (reine Set-Nachdrucke zählen nicht)"
        />
        <Toggle
          checked={s.favArtEverywhere}
          onChange={(v) => s.set({ favArtEverywhere: v })}
          label="Lieblings-Artworks überall zeigen"
          description="Hat eine Karte einen Lieblingsdruck, erscheint überall dieses Artwork – in Suche, Empfehlungen, Listen und Kartenseiten. Decks und Precons zeigen den echten Druck (außer bei „Beste Version“ für nicht selbst gewählte Drucke), Set-Seiten und „Alle Drucke“ immer."
        />
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">Kartenbilder</div>
            <div className="text-xs text-muted">Für Karten ohne Lieblingsdruck: der normale Druck oder die beste Version – wenn es sie gibt, Full Art, randlos oder Extended Art im normalen Look der Karte (ohne Showcase, Secret Lair, Crossover-Artworks, textlose oder umbenannte Drucke). Gilt auch in Decks und Precons, aber nicht für Drucke, die du selbst ausgewählt oder importiert hast. In Franchise-Suchen gilt das nur für Drucke aus dem Franchise – samt deiner Lieblingsdrucke daraus.</div>
          </div>
          <Segmented
            value={s.artStyle ?? 'standard'}
            onChange={(v) => s.set({ artStyle: v })}
            options={ART_STYLE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
          />
        </div>
        <Toggle
          checked={!!s.artSlideshow}
          onChange={(v) => s.set({ artSlideshow: v })}
          label="Dia-Show durch die Artworks"
          description={s.artStyle === 'special' ? 'Karten ohne Lieblingsdruck wechseln durch ihre besten Versionen (oder alle Artworks, wenn es keine gibt)' : 'Karten ohne Lieblingsdruck wechseln durch alle ihre Artworks'}
        />
        {s.artSlideshow && (
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="text-sm font-medium">Wechsel alle</div>
            <Segmented
              size="sm"
              value={String(s.slideshowSeconds ?? 6)}
              onChange={(v) => s.set({ slideshowSeconds: Number(v) })}
              options={SLIDESHOW_SPEEDS.map((n) => ({ value: String(n), label: `${n} s` }))}
            />
          </div>
        )}
      </div>
    </Section>
  )
}

function GameSection({ flash }: { flash: string | null }) {
  const s = useSettings()
  return (
    <Section id="spiel" title="Spiel" icon={<Swords size={18} />} subtitle="Partien gegen die KI" flash={flash}>
      <div className="divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <div className="text-sm font-medium">Tempo</div>
            <div className="text-xs text-muted">Geschwindigkeit der KI-Züge und Animationen</div>
          </div>
          <Segmented
            value={s.gameSpeed}
            onChange={(v) => s.set({ gameSpeed: v })}
            options={[
              { value: 'slow', label: 'Langsam' },
              { value: 'normal', label: 'Normal' },
              { value: 'fast', label: 'Schnell' },
            ]}
          />
        </div>
        {forgeAvailable() && (
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="max-w-md">
              <div className="text-sm font-medium">Regel-Engine</div>
              <div className="text-xs text-muted">
                {s.rulesEngine === 'local'
                  ? 'Eingebaute Engine: läuft offline, setzt aber nicht jede Karte korrekt um.'
                  : 'Forge: vollständiges Regelwerk und Forges KI, läuft auf dem Forge-Server (Internet nötig).'}
              </div>
            </div>
            <Segmented
              value={s.rulesEngine}
              onChange={(v) => s.set({ rulesEngine: v })}
              options={[
                { value: 'forge', label: 'Forge' },
                { value: 'local', label: 'Eingebaut' },
              ]}
            />
          </div>
        )}
        <Toggle checked={s.autoPass} onChange={(v) => s.set({ autoPass: v })} label="Automatisch passen" description="Priorität nur, wenn du tatsächlich reagieren kannst (gilt für neue Partien)" />
        <Toggle
          checked={s.stepByStep ?? false}
          onChange={(v) => s.set({ stepByStep: v })}
          label="Jede Phase selbst durchgehen"
          description="Nichts wird für dich gepasst: Du bestätigst jede Phase selbst, auch in den Zügen der Gegner. Gilt sofort, auch in laufenden Partien."
        />
        <Toggle
          checked={s.autoPayMana ?? true}
          onChange={(v) => s.set({ autoPayMana: v })}
          label="Mana automatisch bezahlen"
          description="Forge-Partien: Kosten werden beim Ausspielen selbst bezahlt. Mit „Mana neu wählen“ bezahlst du sie doch von Hand."
        />
        <Toggle checked={s.autoCommanderReturn} onChange={(v) => s.set({ autoCommanderReturn: v })} label="Commander automatisch zurück in die Kommandozone" />
        <Toggle checked={s.showHints} onChange={(v) => s.set({ showHints: v })} label="Hinweise anzeigen" description="Tipps zu Zügen und Regeln auf dem Spielfeld" />
        <Toggle checked={s.haptics} onChange={(v) => s.set({ haptics: v })} label="Vibration" description="Kurzes Feedback auf dem Handy" />
        <Toggle checked={s.sound} onChange={(v) => s.set({ sound: v })} label="Sound" />
        <Toggle
          checked={s.manualMode}
          onChange={(v) => s.set({ manualMode: v })}
          label="Manueller Modus"
          description="Kartenmenü, Ziehen & Ablegen und Tastenkürzel auch für die Karten und Spieler der KI"
        />
        <details className="group pt-3">
          <summary className="cursor-pointer list-none text-sm font-medium">
            Tastenkürzel <span className="text-xs font-normal text-muted">– ansehen und ändern</span>
          </summary>
          <HotkeyEditor className="mt-3" />
        </details>
      </div>
    </Section>
  )
}

// ------------------------------------------------------------------ data & backup

function DataSection({ flash }: { flash: string | null }) {
  const decks = useDecks((s) => s.decks.length)
  const favs = usePrints((s) => Object.values(s.favs).reduce((n, l) => n + l.length, 0))
  const games = useGames((s) => s.saves.length)
  const [tick, setTick] = useState(0)
  const info = useAsync(() => storageInfo(), [tick])
  const [exporting, setExporting] = useState(false)
  const [pending, setPending] = useState<Backup | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearing, setClearing] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const exportNow = async () => {
    setExporting(true)
    try {
      const s = await downloadBackup()
      toast.success(`Backup erstellt: ${s.decks} ${s.decks === 1 ? 'Deck' : 'Decks'}, ${s.favorites} Favoriten, ${s.games} ${s.games === 1 ? 'Spielstand' : 'Spielstände'}`)
    } catch {
      toast.error('Backup fehlgeschlagen')
    } finally {
      setExporting(false)
    }
  }
  const pick = async (f?: File) => {
    if (!f) return
    try {
      setPending(await readBackupFile(f))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }
  const restore = async (mode: 'replace' | 'merge') => {
    if (!pending) return
    if (!requireAccount(NEEDS_ACCOUNT.backup)) return
    setRestoring(true)
    try {
      await restoreBackup(pending, mode)
      toast.success('Backup wiederhergestellt – speichere im Konto …')
      // the decks go into the account first, then reload for the device settings
      await new Promise((r) => setTimeout(r, 1600))
      const { flushSync } = await import('@/lib/cloud/sync')
      await flushSync()
      window.location.reload()
    } catch {
      toast.error('Wiederherstellen fehlgeschlagen')
      setRestoring(false)
    }
  }
  const sum = pending ? summarize(pending) : null
  const pct = info.data?.usage != null && info.data.quota ? Math.min(100, (info.data.usage / info.data.quota) * 100) : 0

  return (
    <Section id="daten" title="Daten & Backup" icon={<HardDrive size={18} />} subtitle="Decks, Favoriten und Profile liegen in deinem Konto, Spielstände auf diesem Gerät. Ein Backup sichert alles als Datei." flash={flash}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Decks" value={decks} />
        <Stat label="Lieblingsdrucke" value={favs} />
        <Stat label="Spielstände" value={games} />
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="primary" icon={<Download size={16} />} loading={exporting} onClick={exportNow}>
          Backup herunterladen
        </Button>
        <Button icon={<Upload size={16} />} onClick={() => fileRef.current?.click()}>
          Backup einspielen
        </Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <p className="mt-2 text-xs text-muted">Enthält alle Decks, Lieblingsdrucke, Spieler, Einstellungen und Spielstände – ohne API-Key und ohne Bild-Caches.</p>

      <div className="mt-5 rounded-xl bg-surface-2 p-3.5 ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">Speicher</span>
          <span className="text-muted tabular-nums">
            {formatBytes(info.data?.usage)} von {formatBytes(info.data?.quota)}
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-gold" style={{ width: `${Math.max(pct, 1)}%` }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {info.data?.persisted ? (
            <span className="flex items-center gap-1 text-xs text-success">
              <Check size={13} /> Dauerhaft gespeichert – der Browser löscht nichts automatisch
            </span>
          ) : (
            <Button
              size="sm"
              variant="outline"
              icon={<Lock size={13} />}
              onClick={async () => {
                const ok = await requestPersistence()
                toast[ok ? 'success' : 'info'](ok ? 'Speicher ist jetzt dauerhaft' : 'Der Browser hat abgelehnt – installiere die App oder lege ein Lesezeichen an.')
                setTick((t) => t + 1)
              }}
            >
              Dauerhaft speichern
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => setClearOpen(true)} className="ml-auto">
            Cache leeren
          </Button>
        </div>
      </div>

      <Sheet
        open={!!pending}
        onClose={() => !restoring && setPending(null)}
        side="center"
        title="Backup einspielen"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setPending(null)} disabled={restoring}>
              Abbrechen
            </Button>
            <Button onClick={() => restore('merge')} disabled={restoring}>
              Zusammenführen
            </Button>
            <Button variant="danger" onClick={() => restore('replace')} disabled={restoring}>
              Alles ersetzen
            </Button>
          </div>
        }
      >
        {sum && (
          <div className="space-y-3 text-sm text-ink-2">
            <p>
              Backup vom <strong className="text-ink">{pending?.createdAt ? new Date(pending.createdAt).toLocaleString('de-DE') : 'unbekannt'}</strong>:
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Decks" value={sum.decks} />
              <Stat label="Favoriten" value={sum.favorites} />
              <Stat label="Spieler" value={sum.players} />
              <Stat label="Spielstände" value={sum.games} />
            </div>
            <p>
              Die Decks aus der Datei kommen in jedem Fall in dein Konto (ein gleiches Deck wird durch die Fassung aus der Datei ersetzt), gelöscht wird dort nichts.{' '}
              <strong className="text-ink">Zusammenführen</strong> ergänzt Favoriten, Spieler und Spielstände.{' '}
              <strong className="text-ink">Alles ersetzen</strong> übernimmt zusätzlich Favoriten, Einstellungen und Spielstände aus der Datei. Dein API-Key bleibt in beiden Fällen erhalten.
            </p>
            {restoring && (
              <div className="flex items-center gap-2 text-muted">
                <Spinner className="h-4 w-4" /> Stelle wieder her …
              </div>
            )}
          </div>
        )}
      </Sheet>

      <Sheet
        open={clearOpen}
        onClose={() => !clearing && setClearOpen(false)}
        side="center"
        title="Cache leeren?"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setClearOpen(false)}>
              Abbrechen
            </Button>
            <Button
              variant="danger"
              loading={clearing}
              onClick={async () => {
                setClearing(true)
                await clearCaches()
                setClearing(false)
                setClearOpen(false)
                setTick((t) => t + 1)
                toast.success('Cache geleert')
              }}
            >
              Leeren
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-ink-2">
          Entfernt zwischengespeicherte Kartenbilder, Scryfall-/EDHREC-Antworten und Kartendaten. Deine Decks, Favoriten und Spielstände bleiben erhalten. Danach werden Bilder beim nächsten
          Aufruf neu geladen (offline erst wieder nach erneutem Laden verfügbar).
        </p>
      </Sheet>
    </Section>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3.5 py-3 ring-1 ring-line">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </div>
  )
}

// ------------------------------------------------------------------ install

function AppSection({ flash }: { flash: string | null }) {
  const { canPrompt, installed, ios, install } = useInstall()
  return (
    <Section id="app" title="Als App installieren" icon={<AppWindow size={18} />} subtitle="Eigenes Fenster, schneller Start, offline nutzbar – ohne App Store." flash={flash}>
      {installed ? (
        <div className="flex items-center gap-2 text-sm text-success">
          <Check size={16} /> Command Zone läuft als installierte App.
        </div>
      ) : canPrompt ? (
        <Button
          variant="primary"
          icon={<Download size={16} />}
          onClick={async () => {
            const ok = await install()
            if (ok) toast.success('Command Zone wird installiert')
          }}
        >
          Jetzt installieren
        </Button>
      ) : ios ? (
        <p className="text-sm leading-relaxed text-ink-2">
          In Safari auf <strong className="text-ink">Teilen</strong> tippen und <strong className="text-ink">„Zum Home-Bildschirm“</strong> wählen.
        </p>
      ) : (
        <p className="text-sm leading-relaxed text-ink-2">
          Im Browser-Menü <strong className="text-ink">„App installieren“</strong> bzw. <strong className="text-ink">„Zum Startbildschirm hinzufügen“</strong> wählen. In Chrome und Edge erscheint
          dafür auch ein Symbol in der Adressleiste.
        </p>
      )}
      <ul className="mt-4 grid gap-2 text-sm text-ink-2 sm:grid-cols-3">
        {['Bereits geladene Karten & Decks offline', 'Druckdateien ohne Internet erstellen', 'Partien gegen die KI überall'].map((t) => (
          <li key={t} className="flex items-start gap-2">
            <Check size={15} className="mt-0.5 shrink-0 text-gold" /> {t}
          </li>
        ))}
      </ul>
    </Section>
  )
}

// ------------------------------------------------------------------ accounts

function AccountsSection({ flash }: { flash: string | null }) {
  const navigate = useNavigate()
  const rows = [
    {
      name: 'Moxfield',
      url: 'https://moxfield.com',
      status: 'Kein Login möglich',
      text: 'Moxfield bietet keine öffentliche Schnittstelle (API/OAuth) und blockiert Anfragen aus fremden Web-Apps. Decks übernimmst du per Link oder kopierter Liste – exakte Editionen bleiben erhalten.',
      action: (
        <Button size="sm" icon={<Upload size={14} />} onClick={() => navigate('/decks?import=1')}>
          Deck importieren
        </Button>
      ),
    },
    {
      name: 'Scryfall',
      url: 'https://scryfall.com',
      status: 'Ohne Konto verbunden',
      text: 'Kartendaten, Bilder, Preise und Suche kommen live von Scryfall – dafür ist kein Konto nötig. Scryfall-Konten (Decks/Listen) haben keine öffentliche API zum Verbinden.',
      action: null,
    },
    {
      name: 'EDHREC',
      url: 'https://edhrec.com',
      status: 'Ohne Konto verbunden',
      text: 'Top-Listen, Durchschnittsdecks, Synergien und Salt-Werte werden direkt von EDHREC geladen.',
      action: null,
    },
  ]
  return (
    <Section id="konten" title="Konten verbinden" icon={<Link2 size={18} />} subtitle="Was geht – und was die Anbieter (noch) nicht erlauben." flash={flash}>
      <div className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.name} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-4">
            <div className="flex items-center gap-2 sm:w-40 sm:shrink-0 sm:flex-col sm:items-start sm:gap-1">
              <a href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-semibold hover:text-gold-2">
                {r.name} <ExternalLink size={12} className="text-muted" />
              </a>
              <span className={clsx('rounded-full px-2 py-0.5 text-[11px] ring-1', r.status.startsWith('Kein') ? 'text-muted ring-line-strong' : 'bg-success/10 text-success ring-success/30')}>{r.status}</span>
            </div>
            <p className="flex-1 text-sm leading-relaxed text-ink-2">{r.text}</p>
            {r.action}
          </div>
        ))}
      </div>
    </Section>
  )
}

// ------------------------------------------------------------------ cloud account

function CloudSection({ flash }: { flash: string | null }) {
  return (
    <Section id="konto" title="Konto" icon={<Cloud size={18} />} subtitle="Decks, Favoriten und Spiele – gespeichert in deinem Konto, auf allen Geräten." flash={flash}>
      <AccountPanel />
    </Section>
  )
}

// ------------------------------------------------------------------ about

function AboutSection({ flash }: { flash: string | null }) {
  const credits: { name: string; url: string; text: ReactNode }[] = [
    { name: 'Scryfall', url: 'https://scryfall.com/docs/api', text: 'Kartendaten, Bilder, Preise und Set-Symbole. Command Zone ist nicht mit Scryfall verbunden.' },
    { name: 'EDHREC', url: 'https://edhrec.com', text: 'Commander-Statistiken, Top-Listen, Durchschnittsdecks und Kartenempfehlungen.' },
    { name: 'Forge', url: 'https://github.com/Card-Forge/forge', text: 'Kartenskripte und Regelvorbild für die Spiel-Engine – Forge steht unter der GPL-3.0-Lizenz.' },
    { name: 'Claude', url: 'https://www.anthropic.com', text: 'Optionaler KI-Berater über deinen eigenen Anthropic-API-Key.' },
    { name: 'Schriften', url: 'https://fontsource.org', text: 'Inter, Cinzel und Bricolage Grotesque (SIL Open Font License).' },
  ]
  return (
    <Section id="ueber" title="Über & Credits" icon={<Info size={18} />} flash={flash}>
      <Link to="/changelog" className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-gold/10 p-3.5 text-sm ring-1 ring-gold/30 transition hover:ring-gold/60">
        <span>
          <span className="block font-semibold">Neuigkeiten der App</span>
          <span className="block text-xs text-muted">Neu: {CHANGELOG[0].title}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-gold" />
      </Link>
      <div className="grid gap-2 sm:grid-cols-2">
        {credits.map((c) => (
          <a key={c.name} href={c.url} target="_blank" rel="noreferrer" className="group rounded-xl bg-surface-2 p-3.5 ring-1 ring-line transition hover:ring-line-strong">
            <div className="flex items-center gap-1.5 text-sm font-semibold group-hover:text-gold-2">
              {c.name} <ExternalLink size={12} className="text-muted" />
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{c.text}</p>
          </a>
        ))}
      </div>
      <div className="mt-4 space-y-2 text-xs leading-relaxed text-muted">
        <p>
          Command Zone ist inoffizieller Fan Content gemäß der{' '}
          <a href="https://company.wizards.com/de/legal/fancontentpolicy" target="_blank" rel="noreferrer" className="text-gold hover:underline">
            Fan Content Policy
          </a>
          . Nicht von Wizards of the Coast genehmigt oder unterstützt. Teile der verwendeten Materialien sind Eigentum von Wizards of the Coast. ©Wizards of the Coast LLC.
        </p>
        <p>Proxies sind für das private Spiel gedacht – nicht für sanktionierte Turniere und nicht zum Verkauf.</p>
      </div>
    </Section>
  )
}
