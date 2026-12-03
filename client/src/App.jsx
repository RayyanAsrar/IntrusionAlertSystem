import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import Login from '@/components/Login'
import Dashboard from '@/components/Dashboard'
import AppHeader from '@/components/AppHeader'
import RecognitionTest from '@/components/RecognitionTest'

const readRoute = () => (window.location.hash === '#/test' ? '#/test' : '#/')

function useHashRoute() {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const update = () => setRoute(readRoute())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}

// Login or the app, decided by whether the server accepts our session cookie; inside, the page follows the URL hash.
export default function App() {
  const route = useHashRoute()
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
  const header = { route, username: session.username, onLogout: logout }
  if (route === '#/test') {
    return (
      <div className="mx-auto min-h-svh w-full max-w-3xl px-4 pb-10">
        <AppHeader {...header} />
        <RecognitionTest onUnauthorized={logout} />
      </div>
    )
  }
  return <Dashboard header={header} onLogout={logout} />
}
