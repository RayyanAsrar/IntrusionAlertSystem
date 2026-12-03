import { useState } from 'react'
import { Camera, ImageOff, Radar } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import PhotoDialog from '@/components/PhotoDialog'
import RecognitionSummary from '@/components/Recognition'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { itemKey } from '@/lib/merge'

const SENSOR_NAMES = { laser: 'Laser tripwire', reed: 'Door', pir: 'Motion', flame: 'Flame' }
const DEVICE_NAMES = { s3: 'Laser tripwire board', cam1: 'Camera' }

function when(iso) {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  // 12-hour clock ("1:52:48 PM"), in the viewing device's own time zone (the server stores UTC).
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })
  return sameDay ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

// Photos load through the authenticated route; the browser sends the session cookie with the <img> request.
function Thumb({ photoId, onOpen }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="flex aspect-[4/3] w-24 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground" title="Photo unavailable">
        <ImageOff className="size-5" />
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="View photo"
      className="aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-md border bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img
        src={`/api/photos/${photoId}/file`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </button>
  )
}

// A photo normally follows its event within a few seconds. After that, "yet" would be misleading: the camera allows one
// photo per 30 s, so a trip right after another gets none.
const PHOTO_WAIT_MS = 60_000

function Row({ item, now, recognitions, onOpenPhoto }) {
  const isEvent = item.kind === 'event'
  const tripped = isEvent && item.type === 'tripped'
  const lostEvent = !isEvent && item.reason === 'trigger' // a trigger photo whose tripped event never arrived
  const photoId = isEvent ? item.photoId : item._id

  const title = isEvent
    ? SENSOR_NAMES[item.sensor] ?? item.sensor
    : lostEvent ? 'Trigger photo' : item.reason === 'boot' ? 'Camera started' : 'Manual photo'

  return (
    <li
      data-flash={item.fresh ? 'true' : undefined}
      className={cn(
        'flex gap-3 rounded-lg border bg-card p-3',
        tripped && 'border-alarm/50',
        lostEvent && 'border-alarm/30',
        item.fresh && tripped && 'flash-alarm',
      )}
    >
      {photoId && (
        <Thumb photoId={photoId} onOpen={() => onOpenPhoto({ photoId, title, at: item.createdAt })} />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {isEvent
            ? <Radar className="size-4 text-muted-foreground" aria-hidden />
            : <Camera className="size-4 text-muted-foreground" aria-hidden />}
          <span className="text-sm font-medium">{title}</span>
          {isEvent && (
            <Badge variant="outline" className={cn(tripped && 'border-alarm/60 bg-alarm/15 text-alarm')}>
              {item.type}
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {when(item.createdAt)} · {DEVICE_NAMES[item.deviceId] ?? item.deviceId}
        </p>
        {photoId && <RecognitionSummary recognition={recognitions[photoId]} />}
        {lostEvent && <p className="text-xs text-alarm">No tripped event was received for this photo.</p>}
        {isEvent && tripped && !item.photoId && (
          <p className="text-xs text-muted-foreground">
            {now - new Date(item.createdAt).getTime() < PHOTO_WAIT_MS
              ? 'No photo yet'
              : 'No photo for this event (the camera takes one per 30 s)'}
          </p>
        )}
      </div>
    </li>
  )
}

export default function Timeline({ items, now, loading, hasMore, loadingMore, onLoadMore, recognitions, onUnauthorized }) {
  const [open, setOpen] = useState(null) // { photoId, title, at }

  if (loading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[86px]" />)}
      </div>
    )
  }
  if (items.length === 0) {
    return <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No events yet.</p>
  }

  return (
    <>
      <ul className="space-y-2">
        {items.map((item) => <Row key={itemKey(item)} item={item} now={now} recognitions={recognitions} onOpenPhoto={setOpen} />)}
      </ul>
      {hasMore && (
        <div className="mt-4 flex justify-center">
          <Button variant="outline" size="sm" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load older'}
          </Button>
        </div>
      )}

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[calc(100svh-1rem)] max-w-[calc(100%-1rem)] gap-3 overflow-y-auto p-3 sm:max-w-2xl">
          {open && (
            <PhotoDialog
              photoId={open.photoId}
              title={open.title}
              when={when(open.at)}
              recognition={recognitions[open.photoId]}
              onUnauthorized={onUnauthorized}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
