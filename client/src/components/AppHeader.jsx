import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Plain links with hash URLs: reload and the back button work without a router library, and the server needs no changes.
const PAGES = [
  { hash: '#/', label: 'Dashboard' },
  { hash: '#/test', label: 'Test recognition' },
  { hash: '#/models', label: 'Model' },
]

export default function AppHeader({ route, username, onLogout, children }) {
  return (
    <header className="py-4">
      <div className="flex items-center justify-between">
        <h1 className="text-base font-medium">Intrusion Alert</h1>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          {children}
          <span className="hidden sm:inline">{username}</span>
          <Button variant="ghost" size="sm" onClick={onLogout} aria-label="Sign out">
            <LogOut className="size-4" />
            <span className="sr-only sm:not-sr-only">Sign out</span>
          </Button>
        </div>
      </div>
      <nav className="mt-2 flex gap-1 border-b pb-2 text-sm">
        {PAGES.map((p) => (
          <a
            key={p.hash}
            href={p.hash}
            aria-current={route === p.hash ? 'page' : undefined}
            className={cn('rounded-md px-2 py-1 text-muted-foreground hover:text-foreground', route === p.hash && 'bg-muted text-foreground')}
          >
            {p.label}
          </a>
        ))}
      </nav>
    </header>
  )
}
