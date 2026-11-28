import { useCallback, useEffect, useState } from 'react'
import { LogOut } from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import DeviceCard from '@/components/DeviceCard'

// Current time, refreshed every second so "last seen N s ago" ticks. Online/offline itself is the server's call, not ours.
function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export default function Dashboard({ username, onLogout }) {
  const [devices, setDevices] = useState(null)
  const [skew, setSkew] = useState(0) // serverTime - our clock, so relative times are right even if the phone's clock is off
  const [error, setError] = useState('')
  const clock = useNow()

  const loadDevices = useCallback(async () => {
    try {
      const data = await api('/api/devices')
      setSkew(new Date(data.serverTime).getTime() - Date.now())
      setDevices(data.devices)
      setError('')
    } catch (e) {
      if (e.status === 401) onLogout() // session expired
      else setError(e.message)
    }
  }, [onLogout])

  useEffect(() => { loadDevices() }, [loadDevices])

  const now = clock + skew

  return (
    <div className="mx-auto min-h-svh w-full max-w-3xl px-4 pb-10">
      <header className="flex items-center justify-between py-4">
        <h1 className="text-base font-medium">Intrusion Alert</h1>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="hidden sm:inline">{username}</span>
          <Button variant="ghost" size="sm" onClick={onLogout} aria-label="Sign out">
            <LogOut className="size-4" />
            <span className="sr-only sm:not-sr-only">Sign out</span>
          </Button>
        </div>
      </header>

      {error && <p role="alert" className="mb-4 text-sm text-alarm">{error}</p>}

      <section aria-label="Devices" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {devices
          ? devices.map((d) => <DeviceCard key={d.deviceId} device={d} now={now} />)
          : [0, 1].map((i) => <Skeleton key={i} className="h-[88px]" />)}
      </section>
    </div>
  )
}
