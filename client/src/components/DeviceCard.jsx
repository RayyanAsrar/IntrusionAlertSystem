import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { alarmControl } from '@/lib/alarmControl'
import { cn } from '@/lib/utils'

const LABELS = {
  s3: { name: 'Laser tripwire', hint: 's3' },
  cam1: { name: 'Camera', hint: 'cam1' },
}
const WEAK_RSSI = -75 // dBm: below this the board's WiFi gets flaky

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}

// Online/offline comes from the server. `now` is already corrected to the server's clock by the caller.
export default function DeviceCard({ device, now, onSetDesired, busy = false, controlError = '' }) {
  const label = LABELS[device.deviceId] ?? { name: device.deviceId, hint: device.deviceId }
  const alarm = device.online && device.state === 'alarm'
  const control = alarmControl(device)
  const weak = device.online && device.rssi != null && device.rssi < WEAK_RSSI

  return (
    <Card className={cn('py-0', alarm && 'border-alarm/60')}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className={cn('size-2 shrink-0 rounded-full', device.online ? 'bg-online' : 'bg-muted-foreground/40')}
            />
            <span className="truncate text-sm font-medium">{label.name}</span>
            <span className="text-xs text-muted-foreground">{label.hint}</span>
          </div>
          <span className={cn('text-xs', device.online ? 'text-online' : 'text-muted-foreground')}>
            {device.online ? 'Online' : 'Offline'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {device.online && device.state && (
            <Badge
              variant="outline"
              className={cn(alarm && 'border-alarm/60 bg-alarm/15 text-alarm')}
            >
              {device.state}
            </Badge>
          )}
          {device.online && device.rssi != null && (
            <span>
              {device.rssi} dBm{weak && <span className="ml-1 text-foreground">· weak signal</span>}
            </span>
          )}
          <span>{device.lastSeen ? `Last seen ${ago(now - new Date(device.lastSeen).getTime())}` : 'Never seen'}</span>
        </div>

        {control && (
          <div className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between gap-3">
              <Button
                size="sm"
                variant={control.action === 'disarmed' ? 'outline' : 'default'}
                disabled={control.disabled || busy}
                onClick={() => onSetDesired(device.deviceId, control.action)}
              >
                {busy ? 'Sending…' : control.label}
              </Button>
              {control.waiting && <span className="text-xs text-muted-foreground" role="status">{control.note}</span>}
            </div>
            {!control.waiting && control.note && <p className="text-xs text-muted-foreground">{control.note}</p>}
            {controlError && <p role="alert" className="text-xs text-alarm">{controlError}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
