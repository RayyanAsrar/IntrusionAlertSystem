import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { motion } from 'motion/react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const me = await api('/api/auth/login', { method: 'POST', body: { username, password } })
      setPassword('')
      onLogin(me.username)
    } catch (err) {
      setError(err.status === 429 ? 'Too many attempts. Try again in a few minutes.' : err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="bg-app flex min-h-svh items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="w-full max-w-sm space-y-8"
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="glow-strong flex size-16 items-center justify-center rounded-2xl border border-white/20 bg-white/5">
            <ShieldCheck className="size-8" aria-hidden />
          </span>
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] font-medium tracking-[0.25em] text-muted-foreground uppercase">Intrusion Alert</p>
            <h1 className="glow-text text-3xl font-semibold tracking-tight">Welcome back</h1>
            <p className="text-sm text-muted-foreground">Sign in to your home security console.</p>
          </div>
        </div>

        <div className="surface rounded-2xl p-6">
          <form onSubmit={submit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input id="username" autoComplete="username" autoCapitalize="none" autoCorrect="off"
                className="h-11 rounded-lg bg-black/40"
                value={username} onChange={(e) => setUsername(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password"
                className="h-11 rounded-lg bg-black/40"
                value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {error && <p role="alert" className="rounded-lg border border-alarm/40 bg-alarm/10 px-3 py-2 text-sm text-alarm">{error}</p>}
            <Button type="submit" size="lg" className="w-full rounded-lg" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>

        <p className="text-center text-xs text-muted-foreground">Runs locally on your home network. Photos never leave this laptop.</p>
      </motion.div>
    </main>
  )
}
