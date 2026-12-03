import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { addEvent, addPhoto, mergePage } from '@/lib/merge'
import { applyRecognition, seedRecognitions } from '@/lib/recognition'
import { useLive } from '@/lib/useLive'
import { cn } from '@/lib/utils'
import { motion } from 'motion/react'
import { Activity, Clock, Cpu, ShieldAlert, ShieldCheck, Wifi } from 'lucide-react'
import AppHeader from '@/components/AppHeader'
import PageHeading from '@/components/PageHeading'
import { ago } from '@/components/format'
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

export default function Dashboard({ header, onLogout }) {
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
    <div className="bg-app min-h-svh">
      <div className="mx-auto w-full max-w-6xl px-4 pb-16">
        <AppHeader {...header}>
          <span
            className={cn(
              'flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium',
              live ? 'border-online/30 bg-online/10 text-online' : 'text-muted-foreground',
            )}
            role="status"
          >
            <span aria-hidden className={cn('size-1.5 rounded-full', live ? 'pulse-dot bg-online' : 'bg-muted-foreground/40')} />
            {live ? 'Live' : 'Reconnecting…'}
          </span>
        </AppHeader>

        <PageHeading
          eyebrow="Overview"
          title="Security overview"
          description="Live status of your sensors and everything they have recorded."
        />

        {error && (
          <p role="alert" className="mb-6 rounded-lg border border-alarm/40 bg-alarm/10 px-4 py-3 text-sm text-alarm">{error}</p>
        )}

        <StatusStrip devices={devices} items={items} now={now} />

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[360px_1fr]">
          <section aria-label="Devices" className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <SectionTitle icon={Cpu} title="Devices" hint={devices ? `${devices.length} connected boards` : ''} />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              {devices
                ? devices.map((d, i) => (
                  <motion.div key={d.deviceId} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                    <DeviceCard
                      device={d}
                      now={now}
                      onSetDesired={setDesired}
                      busy={busyId === d.deviceId}
                      controlError={controlError[d.deviceId] ?? ''}
                    />
                  </motion.div>
                ))
                : [0, 1].map((i) => <Skeleton key={i} className="h-45 rounded-xl" />)}
            </div>
          </section>

          <section aria-label="Timeline" className="min-w-0 space-y-4">
            <SectionTitle icon={Activity} title="Activity" hint="Events and photos, newest first" />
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
      </div>
    </div>
  )
}

function SectionTitle({ icon: Icon, title, hint }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b pb-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold tracking-wide uppercase">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
        {title}
      </h3>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  )
}

const STATE_TEXT = { armed: 'Armed', alarm: 'Alarm', disarmed: 'Disarmed', 'not armed': 'Not armed' }

// Three summary tiles, worked out from what the page already has. Display only.
function StatusStrip({ devices, items, now }) {
  const online = devices?.filter((d) => d.online).length ?? 0
  const tripwire = devices?.find((d) => d.controllable) ?? devices?.find((d) => d.deviceId === 's3')
  const alarm = !!tripwire?.online && tripwire.state === 'alarm'
  const system = !devices ? '…' : !tripwire ? '—' : !tripwire.online ? 'Offline' : STATE_TEXT[tripwire.state] ?? tripwire.state ?? '—'
  const latest = items?.[0]

  const tiles = [
    {
      icon: alarm ? ShieldAlert : ShieldCheck,
      label: 'System',
      value: system,
      sub: tripwire ? 'Laser tripwire' : 'Waiting for devices',
      tone: alarm ? 'alarm' : tripwire?.online && tripwire.state === 'armed' ? 'bright' : 'plain',
    },
    {
      icon: Wifi,
      label: 'Devices online',
      value: devices ? `${online} / ${devices.length}` : '…',
      sub: devices && online === devices.length ? 'All boards reporting' : 'Some boards are not reporting',
      tone: devices && online === devices.length ? 'bright' : 'plain',
    },
    {
      icon: Clock,
      label: 'Last activity',
      value: latest ? ago(now - new Date(latest.createdAt).getTime()) : items ? 'None' : '…',
      sub: latest ? new Date(latest.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Nothing recorded yet',
      tone: 'plain',
    },
  ]

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {tiles.map(({ icon: Icon, label, value, sub, tone }) => (
        <div
          key={label}
          className={cn('surface relative min-w-0 overflow-hidden rounded-xl p-3 sm:p-5', tone === 'alarm' && 'glow-alarm border-alarm/60', tone === 'bright' && 'glow')}
        >
          <div className="flex items-center justify-between gap-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase sm:text-xs">
            <span className="truncate">{label}</span>
            <Icon className={cn('hidden size-4 shrink-0 sm:block', tone === 'alarm' && 'animate-pulse text-alarm')} aria-hidden />
          </div>
          <p className={cn('mt-2 truncate text-lg font-semibold tracking-tight tabular-nums sm:mt-3 sm:text-2xl', tone === 'alarm' ? 'glow-text-alarm text-alarm uppercase' : 'glow-text')}>
            {value}
          </p>
          <p className="mt-1 hidden truncate text-xs text-muted-foreground sm:block">{sub}</p>
        </div>
      ))}
    </div>
  )
}
