import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import Login from '@/components/Login'
import Dashboard from '@/components/Dashboard'
import AppHeader from '@/components/AppHeader'
import RecognitionTest from '@/components/RecognitionTest'
import ModelSettings from '@/components/ModelSettings'

// Pages other than the dashboard. Unknown hashes fall back to the dashboard.
const PAGES = { '#/test': RecognitionTest, '#/models': ModelSettings }
const readRoute = () => (window.location.hash in PAGES ? window.location.hash : '#/')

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

  if (session.status === 'loading') return <div className="bg-app min-h-svh" />
  if (session.status === 'out') {
    return <Login onLogin={(username) => setSession({ status: 'in', username })} />
  }
  // An expired or revoked session mid-use bounces back to the login screen.
  const header = { route, username: session.username, onLogout: logout }
  const Page = PAGES[route]
  if (Page) {
    return (
      <div className="bg-app min-h-svh">
        <div className="mx-auto w-full max-w-6xl px-4 pb-16">
          <AppHeader {...header} />
          <Page onUnauthorized={logout} />
        </div>
      </div>
    )
  }
  return <Dashboard header={header} onLogout={logout} />
}
