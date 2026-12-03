import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Camera, ChevronDown, ImageOff, Inbox, Radar } from 'lucide-react'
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
      <div className="flex aspect-4/3 w-24 shrink-0 self-start items-center sm:w-28 justify-center rounded-lg border bg-white/3 text-muted-foreground" title="Photo unavailable">
        <ImageOff className="size-5" />
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="View photo"
      className="group/thumb aspect-4/3 w-24 shrink-0 self-start sm:w-28 overflow-hidden rounded-lg border border-white/10 bg-white/3 transition-shadow hover:shadow-[0_0_24px_-4px_oklch(1_0_0/40%)] focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img
        src={`/api/photos/${photoId}/file`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"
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
  const Icon = isEvent ? Radar : Camera

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      data-flash={item.fresh ? 'true' : undefined}
      className="relative pl-9"
    >
      {/* Node on the rail */}
      <span
        aria-hidden
        className={cn(
          'absolute top-5 left-[7px] flex size-[18px] items-center justify-center rounded-full border bg-background',
          tripped ? 'border-alarm/70 shadow-[0_0_14px_oklch(0.66_0.22_25/70%)]' : 'border-white/25',
        )}
      >
        <span className={cn('size-1.5 rounded-full', tripped ? 'bg-alarm' : 'bg-foreground shadow-[0_0_8px_oklch(1_0_0/80%)]')} />
      </span>

      <div
        className={cn(
          'surface surface-hover flex gap-4 rounded-xl p-3 sm:p-4',
          tripped && 'border-alarm/50',
          lostEvent && 'border-alarm/30',
          item.fresh && tripped && 'flash-alarm',
        )}
      >
        {photoId && (
          <Thumb photoId={photoId} onOpen={() => onOpenPhoto({ photoId, title, at: item.createdAt })} />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Icon className={cn('size-4', tripped ? 'text-alarm' : 'text-muted-foreground')} aria-hidden />
            <span className="font-semibold tracking-tight">{title}</span>
            {isEvent && (
              <span
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.12em] uppercase',
                  tripped ? 'border-alarm/60 bg-alarm/15 text-alarm' : 'border-white/15 bg-white/5 text-foreground/80',
                )}
              >
                {item.type}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">{when(item.createdAt)}</span>
            <span className="mx-1.5 opacity-50">•</span>
            {DEVICE_NAMES[item.deviceId] ?? item.deviceId}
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
      </div>
    </motion.li>
  )
}

export default function Timeline({ items, now, loading, hasMore, loadingMore, onLoadMore, recognitions, onUnauthorized }) {
  const [open, setOpen] = useState(null) // { photoId, title, at }

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
      </div>
    )
  }
  if (items.length === 0) {
    return (
      <div className="surface flex flex-col items-center gap-3 rounded-xl px-6 py-14 text-center">
        <span className="glow flex size-12 items-center justify-center rounded-2xl border border-white/15 bg-white/5">
          <Inbox className="size-5" aria-hidden />
        </span>
        <p className="glow-text font-semibold">No activity yet</p>
        <p className="text-sm text-muted-foreground">No events yet. Trips, arm/disarm changes and photos will appear here live.</p>
      </div>
    )
  }

  return (
    <>
      <div className="relative">
        {/* The rail */}
        <span aria-hidden className="absolute top-2 bottom-2 left-4 w-px bg-gradient-to-b from-white/30 via-white/10 to-transparent" />
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {items.map((item) => <Row key={itemKey(item)} item={item} now={now} recognitions={recognitions} onOpenPhoto={setOpen} />)}
          </AnimatePresence>
        </ul>
      </div>
      {hasMore && (
        <div className="pl-9">
          <Button variant="outline" className="w-full rounded-xl" onClick={onLoadMore} disabled={loadingMore}>
            <ChevronDown className="size-4" />
            {loadingMore ? 'Loading…' : 'Load older'}
          </Button>
        </div>
      )}

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[calc(100svh-1rem)] max-w-[calc(100%-1rem)] gap-4 overflow-y-auto rounded-2xl border-white/15 bg-card/95 p-4 shadow-[0_0_60px_-10px_oklch(1_0_0/25%)] backdrop-blur-xl sm:max-w-3xl sm:p-5">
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
