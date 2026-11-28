import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import Login from '@/components/Login'
import Dashboard from '@/components/Dashboard'

// No router: one screen or the other, decided by whether the server accepts our session cookie.
export default function App() {
  const [session, setSession] = useState({ status: 'loading', username: null })

  useEffect(() => {
    api('/api/auth/me')
      .then((me) => setSession({ status: 'in', username: me.username }))
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) console.error(e)
        setSession({ status: 'out', username: null })
      })
  }, [])

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    setSession({ status: 'out', username: null })
  }, [])

  if (session.status === 'loading') return <div className="min-h-svh" />
  if (session.status === 'out') {
    return <Login onLogin={(username) => setSession({ status: 'in', username })} />
  }
  // An expired or revoked session mid-use bounces back to the login screen.
  return <Dashboard username={session.username} onLogout={logout} />
}
