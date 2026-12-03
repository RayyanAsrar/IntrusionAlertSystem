import { useCallback, useEffect, useRef, useState } from 'react'
import { LogOut } from 'lucide-react'
import { api } from '@/lib/api'
import { addEvent, addPhoto, mergePage } from '@/lib/merge'
import { applyRecognition, seedRecognitions } from '@/lib/recognition'
import { useLive } from '@/lib/useLive'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import DeviceCard from '@/components/DeviceCard'
import Timeline from '@/components/Timeline'

const PAGE = 30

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
  const [items, setItems] = useState(null) // null = first load not done
  const [nextBefore, setNextBefore] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null) // device whose arm/disarm request is in flight
  const [controlError, setControlError] = useState({}) // deviceId -> message
  const [recognitions, setRecognitions] = useState({}) // photoId -> object-detection result
  const clock = useNow()

  const seed = useCallback((rows) => setRecognitions((cur) => seedRecognitions(cur, rows)), [])

  // eventId -> photoId links from photo:new messages. Two messages can cross (the photo's arrives before its event's),
  // so we remember the link and apply it when the event row shows up.
  const photoLinks = useRef(new Map())

  const fail = useCallback((e) => {
    if (e.status === 401) onLogout() // session expired
    else setError(e.message)
  }, [onLogout])

  const loadDevices = useCallback(async () => {
    try {
      const data = await api('/api/devices')
      setSkew(new Date(data.serverTime).getTime() - Date.now())
      setDevices(data.devices)
      setError('')
    } catch (e) {
      fail(e)
    }
  }, [fail])

  // The reply and the Socket.IO message carry the same device shape, so either one updates the card.
  async function setDesired(deviceId, desired) {
    setBusyId(deviceId)
    setControlError((cur) => ({ ...cur, [deviceId]: '' }))
    try {
      const updated = await api('/api/alarm', { method: 'PUT', body: { deviceId, desired } })
      setDevices((cur) => (cur ? cur.map((x) => (x.deviceId === deviceId ? updated : x)) : cur))
    } catch (e) {
      if (e.status === 401) onLogout()
      else setControlError((cur) => ({ ...cur, [deviceId]: e.message }))
    } finally {
      setBusyId(null)
    }
  }

  // First page. Merged into what we already show, so a reconnect refetch doesn't discard older pages the user loaded.
  const loadTimeline = useCallback(async () => {
    try {
      const page = await api(`/api/timeline?limit=${PAGE}`)
      seed(page.items)
      setItems((cur) => (cur ? mergePage(cur, page.items) : page.items))
      setNextBefore((cur) => cur ?? page.nextBefore)
    } catch (e) {
      fail(e)
    }
  }, [fail, seed])

  // The cursor is the oldest item's createdAt, so events arriving meanwhile can't shift or duplicate pages.
  async function loadMore() {
    setLoadingMore(true)
    try {
      const page = await api(`/api/timeline?limit=${PAGE}&before=${encodeURIComponent(nextBefore)}`)
      seed(page.items)
      setItems((cur) => mergePage(cur, page.items))
      setNextBefore(page.nextBefore)
    } catch (e) {
      fail(e)
    } finally {
      setLoadingMore(false)
    }
  }

  const live = useLive({
    // Every (re)connect, including the first: closes the gap between the initial fetch and the socket coming up.
    onConnect: () => { loadDevices(); loadTimeline() },
    onUnauthorized: onLogout,
    onDevice: (d) => setDevices((cur) => (cur ? cur.map((x) => (x.deviceId === d.deviceId ? d : x)) : cur)),
    onRecognized: (msg) => setRecognitions((cur) => applyRecognition(cur, msg)),
    onEvent: (ev) => {
      seed([ev])
      const link = photoLinks.current.get(ev._id) ?? null
      setItems((cur) => (cur ? addEvent(cur, ev, { fresh: ev.type === 'tripped', link }) : cur))
    },
    onPhoto: (ph) => {
      seed([ph])
      if (ph.eventId) {
        if (photoLinks.current.size > 200) photoLinks.current.clear()
        photoLinks.current.set(ph.eventId, ph._id)
      }
      setItems((cur) => (cur ? addPhoto(cur, ph) : cur))
    },
  })

  // Initial load; also covers the case where the socket can't connect at all.
  useEffect(() => {
    loadDevices()
    loadTimeline()
  }, [loadDevices, loadTimeline])

  const now = clock + skew

  return (
    <div className="mx-auto min-h-svh w-full max-w-3xl px-4 pb-10">
      <header className="flex items-center justify-between py-4">
        <h1 className="text-base font-medium">Intrusion Alert</h1>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5 text-xs" role="status">
            <span aria-hidden className={cn('size-1.5 rounded-full', live ? 'bg-online' : 'bg-muted-foreground/40')} />
            {live ? 'Live' : 'Reconnecting…'}
          </span>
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
          ? devices.map((d) => <DeviceCard
              key={d.deviceId}
              device={d}
              now={now}
              onSetDesired={setDesired}
              busy={busyId === d.deviceId}
              controlError={controlError[d.deviceId] ?? ''}
            />)
          : [0, 1].map((i) => <Skeleton key={i} className="h-[88px]" />)}
      </section>

      <section aria-label="Timeline" className="mt-8">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Timeline</h2>
        <Timeline
          items={items ?? []}
          now={now}
          loading={items === null}
          hasMore={!!nextBefore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
          recognitions={recognitions}
          onUnauthorized={onLogout}
        />
      </section>
    </div>
  )
}
