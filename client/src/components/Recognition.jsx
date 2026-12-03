import { Badge } from '@/components/ui/badge'
import { percent, summarize } from '@/lib/recognition'
import { cn } from '@/lib/utils'

// What the model saw in a photo, as one line under a timeline row. Nothing for photos that were never analysed.
export default function RecognitionSummary({ recognition }) {
  if (!recognition) return null
  if (recognition.status === 'pending') return <p className="animate-pulse text-xs text-muted-foreground">Analyzing…</p>
  if (recognition.status === 'failed') return <p className="text-xs text-muted-foreground">Recognition failed</p>
  const found = summarize(recognition.objects)
  if (found.length === 0) return <p className="text-xs text-muted-foreground">Nothing recognised</p>
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Recognised in the photo">
      {found.map(({ label, count, score }) => (
        <li key={label}>
          <Badge
            variant="outline"
            className={cn(
              'gap-1.5 border-white/20 bg-white/5 text-foreground',
              label === 'person' && 'border-alarm/50 bg-alarm/15 text-alarm',
            )}
          >
            {label}{count > 1 && ` ×${count}`}
            <span className="font-mono text-[10px] opacity-70">{percent(score)}</span>
          </Badge>
        </li>
      ))}
    </ul>
  )
}
