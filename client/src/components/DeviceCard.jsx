import { Camera, Clock, Radar } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { alarmControl } from '@/lib/alarmControl'
import { ago } from '@/components/format'
import { cn } from '@/lib/utils'

const LABELS = {
  s3: { name: 'Laser tripwire', hint: 's3', icon: Radar },
  cam1: { name: 'Camera', hint: 'cam1', icon: Camera },
}
const WEAK_RSSI = -75 // dBm: below this the board's WiFi gets flaky
const STATE_TEXT = { armed: 'Armed', alarm: 'Alarm', disarmed: 'Disarmed', 'not armed': 'Not armed' }

// Four signal bars from the RSSI (display only): -55 dBm or better = 4, -65 = 3, -75 = 2, weaker = 1.
function SignalBars({ rssi, weak }) {
  const level = rssi >= -55 ? 4 : rssi >= -65 ? 3 : rssi >= WEAK_RSSI ? 2 : 1
  return (
    <span aria-hidden className="flex h-3.5 items-end gap-0.5">
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          className={cn('w-1 rounded-sm', n <= level ? (weak ? 'bg-foreground/60' : 'bg-foreground') : 'bg-foreground/15')}
          style={{ height: `${n * 25}%` }}
        />
      ))}
    </span>
  )
}

// Online/offline comes from the server. `now` is already corrected to the server's clock by the caller.
export default function DeviceCard({ device, now, onSetDesired, busy = false, controlError = '' }) {
  const label = LABELS[device.deviceId] ?? { name: device.deviceId, hint: device.deviceId, icon: Radar }
  const Icon = label.icon
  const alarm = device.online && device.state === 'alarm'
  const control = alarmControl(device)
  const weak = device.online && device.rssi != null && device.rssi < WEAK_RSSI

  return (
    <div className={cn('surface surface-hover rounded-xl', alarm && 'glow-alarm border-alarm/60')}>
      <div className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-xl border',
                alarm ? 'border-alarm/50 bg-alarm/15 text-alarm' : device.online ? 'glow border-white/15 bg-white/8' : 'bg-white/3 text-muted-foreground',
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold tracking-tight">{label.name}</p>
              <p className="font-mono text-xs text-muted-foreground">{label.hint}</p>
            </div>
          </div>
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
              device.online ? 'border-online/30 bg-online/10 text-online' : 'text-muted-foreground',
            )}
          >
            <span aria-hidden className={cn('size-1.5 rounded-full', device.online ? 'pulse-dot bg-online' : 'bg-muted-foreground/50')} />
            {device.online ? 'Online' : 'Offline'}
          </span>
        </div>

        {(device.state != null || (device.online && device.rssi != null)) && (
        <div className="flex items-end justify-between gap-3">
          {/* The camera reports no state, so it gets no State block. */}
          {device.state != null ? <div>
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">State</p>
            <p
              className={cn(
                'mt-1 text-xl font-semibold tracking-tight',
                alarm ? 'glow-text-alarm text-alarm uppercase' : device.online ? 'glow-text' : 'text-muted-foreground',
              )}
            >
              {device.online ? STATE_TEXT[device.state] ?? device.state : '—'}
            </p>
          </div> : <span />}
          {device.online && device.rssi != null && (
            <div className="text-right">
              <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Signal</p>
              <p className="mt-1 flex items-center justify-end gap-2 font-mono text-sm tabular-nums">
                <SignalBars rssi={device.rssi} weak={weak} />
                {device.rssi} dBm
              </p>
              {weak && <p className="text-xs text-foreground">weak signal</p>}
            </div>
          )}
        </div>
        )}

        {control && (
          <div className="space-y-2">
            <Button
              className="w-full"
              variant={control.action === 'disarmed' ? 'outline' : 'default'}
              disabled={control.disabled || busy}
              onClick={() => onSetDesired(device.deviceId, control.action)}
            >
              {busy ? 'Sending…' : control.label}
            </Button>
            {control.waiting && <p className="animate-pulse text-center text-xs text-muted-foreground" role="status">{control.note}</p>}
            {!control.waiting && control.note && <p className="text-xs text-muted-foreground">{control.note}</p>}
            {controlError && <p role="alert" className="text-xs text-alarm">{controlError}</p>}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t px-5 py-3 text-xs text-muted-foreground">
        <Clock className="size-3.5" aria-hidden />
        <span className="tabular-nums">{device.lastSeen ? `Last seen ${ago(now - new Date(device.lastSeen).getTime())}` : 'Never seen'}</span>
      </div>
    </div>
  )
}
