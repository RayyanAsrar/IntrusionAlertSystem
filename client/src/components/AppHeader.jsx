import { Cpu, LayoutDashboard, LogOut, ScanSearch, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Plain links with hash URLs: reload and the back button work without a router library, and the server needs no changes.
const PAGES = [
  { hash: '#/', label: 'Dashboard', icon: LayoutDashboard },
  { hash: '#/test', label: 'Test recognition', icon: ScanSearch },
  { hash: '#/models', label: 'Model', icon: Cpu },
]

function Nav({ route, className }) {
  return (
    <nav className={cn('flex items-center gap-1 rounded-full border bg-black/40 p-1 text-sm', className)}>
      {PAGES.map(({ hash, label, icon: Icon }) => {
        const active = route === hash
        return (
          <a
            key={hash}
            href={hash}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 whitespace-nowrap text-muted-foreground transition-all hover:text-foreground sm:flex-none',
              active && 'bg-primary font-medium text-primary-foreground shadow-[0_0_22px_-4px_oklch(1_0_0/55%)] hover:text-primary-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden />
            <span className={cn(!active && 'hidden min-[420px]:inline')}>{label}</span>
          </a>
        )
      })}
    </nav>
  )
}

export default function AppHeader({ route, username, onLogout, children }) {
  return (
    <header className="sticky top-0 z-40 -mx-4 border-b bg-black/60 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-black/45">
      <div className="flex h-16 items-center justify-between gap-4">
        <a href="#/" className="flex min-w-0 items-center gap-3">
          <span className="glow flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5">
            <ShieldCheck className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 leading-tight">
            <h1 className="truncate text-[15px] font-semibold tracking-tight">Intrusion Alert</h1>
            <span className="hidden text-xs text-muted-foreground sm:block">Home security console</span>
          </span>
        </a>

        <Nav route={route} className="hidden md:flex" />

        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {children}
          {username && (
            <span
              className="hidden size-8 items-center justify-center rounded-full border border-white/15 bg-white/5 font-mono text-xs font-medium text-foreground uppercase sm:flex"
              title={username}
            >
              {username.slice(0, 1)}
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={onLogout} aria-label="Sign out" className="rounded-full">
            <LogOut className="size-4" />
            <span className="sr-only lg:not-sr-only">Sign out</span>
          </Button>
        </div>
      </div>
      <Nav route={route} className="mb-3 md:hidden" />
    </header>
  )
}
