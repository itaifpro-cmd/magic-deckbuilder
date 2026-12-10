import { useEffect, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { motion } from 'motion/react'
import { clsx } from 'clsx'
import { Search, Settings } from 'lucide-react'
import { NAV } from './nav'
import { useUi } from '@/store/ui'
import { usePlayers } from '@/store/players'

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="Manaforge Startseite">
      <img src="./icons/logo.svg" alt="" className="h-8 w-8 drop-shadow-[0_4px_12px_rgba(240,181,74,.35)]" />
      {!compact && <span className="font-display text-lg font-semibold tracking-wide text-gold-gradient">Manaforge</span>}
    </Link>
  )
}

function TopNav() {
  const { pathname } = useLocation()
  const setPalette = useUi((s) => s.setPalette)
  const me = usePlayers((s) => s.me)
  return (
    <header className="glass safe-top sticky top-0 z-50 hidden border-b border-line md:block">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-6">
        <Logo />
        <nav className="flex items-center gap-0.5">
          {NAV.map((n) => {
            const active = n.match(pathname)
            return (
              <NavLink key={n.to} to={n.to} className={clsx('relative flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors', active ? 'text-ink' : 'text-muted hover:text-ink-2')}>
                {active && <motion.span layoutId="topnav-active" className="absolute inset-0 rounded-xl bg-white/[.07] ring-1 ring-white/10" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <n.icon size={17} className={clsx('relative', active && 'text-gold')} />
                <span className="relative">{n.label}</span>
              </NavLink>
            )
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setPalette(true)}
            className="flex h-10 items-center gap-2.5 rounded-xl bg-surface-2 px-3.5 text-sm text-muted ring-1 ring-line transition hover:text-ink-2 hover:ring-line-strong xl:w-72"
          >
            <Search size={16} />
            <span className="hidden flex-1 text-left xl:inline">Karten, Commander suchen…</span>
            <kbd className="hidden rounded-md xl:inline bg-white/5 px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line">Strg K</kbd>
          </button>
          <Link to="/settings" title="Profil & Einstellungen" className="flex h-10 items-center gap-2 rounded-xl px-2 text-ink-2 hover:bg-white/6 hover:text-ink">
            {me.avatar ? (
              <img src={me.avatar} alt="" className="h-8 w-8 rounded-full object-cover ring-2" style={{ ['--tw-ring-color' as string]: me.color }} />
            ) : (
              <Settings size={18} />
            )}
          </Link>
        </div>
      </div>
    </header>
  )
}

function MobileTopBar() {
  const setPalette = useUi((s) => s.setPalette)
  const me = usePlayers((s) => s.me)
  return (
    <header className="glass safe-top sticky top-0 z-50 border-b border-line md:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <Logo />
        <div className="flex items-center gap-1">
          <button aria-label="Suchen" onClick={() => setPalette(true)} className="grid h-10 w-10 place-items-center rounded-xl text-ink-2 hover:bg-white/8">
            <Search size={20} />
          </button>
          <Link to="/settings" aria-label="Profil & Einstellungen" className="grid h-10 w-10 place-items-center rounded-xl text-ink-2 hover:bg-white/8">
            {me.avatar ? <img src={me.avatar} alt="" className="h-7 w-7 rounded-full object-cover" /> : <Settings size={20} />}
          </Link>
        </div>
      </div>
    </header>
  )
}

function BottomNav() {
  const { pathname } = useLocation()
  return (
    <nav className="glass safe-bottom fixed inset-x-0 bottom-0 z-50 border-t border-line md:hidden" aria-label="Hauptnavigation">
      <div className="grid h-16 grid-cols-5">
        {NAV.filter((n) => n.mobile).map((n) => {
          const active = n.match(pathname)
          return (
            <NavLink key={n.to} to={n.to} className="relative flex flex-col items-center justify-center gap-1">
              {active && <motion.span layoutId="bottomnav-active" className="absolute top-0 h-0.5 w-10 rounded-full bg-gold shadow-[0_0_12px_2px_rgba(240,181,74,.6)]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <n.icon size={21} className={clsx('transition', active ? 'text-gold' : 'text-muted')} strokeWidth={active ? 2.3 : 1.9} />
              <span className={clsx('text-[10.5px] font-medium', active ? 'text-ink' : 'text-muted')}>{n.label}</span>
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}

/** Layout for normal pages. The game board renders full-screen without it. */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const setPalette = useUi((s) => s.setPalette)
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPalette])

  return (
    <div className="min-h-dvh">
      <TopNav />
      <MobileTopBar />
      <main className="mx-auto max-w-[1400px] px-4 pb-[calc(88px+env(safe-area-inset-bottom))] pt-4 md:px-6 md:pb-16 md:pt-8">{children}</main>
      <BottomNav />
    </div>
  )
}

/** Animated page wrapper – quick fade/slide, never slow. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }} className={className}>
      {children}
    </motion.div>
  )
}

export function PageTitle({ title, subtitle, action, eyebrow }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 md:mb-8">
      <div>
        {eyebrow && <div className="mb-1.5 text-sm font-medium text-gold">{eyebrow}</div>}
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[15px] text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}
