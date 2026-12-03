import { useState } from 'react'
import { ScanSearch } from 'lucide-react'
import { api } from '@/lib/api'
import Detections from '@/components/Detections'
import RecognitionSummary from '@/components/Recognition'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'

// Contents of the photo dialog. Mounted afresh each time it opens, so errors don't carry over to another photo.
export default function PhotoDialog({ photoId, title, when, recognition, onUnauthorized }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canAnalyze = !recognition || recognition.status === 'failed'

  async function analyze() {
    setBusy(true)
    setError('')
    try {
      await api(`/api/photos/${photoId}/recognize`, { method: 'POST' }) // the result arrives over the live connection
    } catch (e) {
      if (e.status === 401) onUnauthorized()
      else setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="space-y-1 pr-8">
        <DialogTitle className="glow-text text-xl font-semibold tracking-tight">{title}</DialogTitle>
        <DialogDescription className="font-mono text-xs tabular-nums">{when}</DialogDescription>
      </div>
      <Detections src={`/api/photos/${photoId}/file`} alt="Captured photo" objects={recognition?.objects} />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white/3 p-3">
        <RecognitionSummary recognition={recognition} />
        {recognition?.status === 'done' && (
          <span className="font-mono text-xs text-muted-foreground">{recognition.model} · {(recognition.ms / 1000).toFixed(1)} s</span>
        )}
        {canAnalyze && (
          <Button size="sm" onClick={analyze} disabled={busy}>
            <ScanSearch className="size-4" />
            Analyze
          </Button>
        )}
      </div>
      {recognition?.status === 'failed' && recognition.error && <p className="text-xs text-muted-foreground">{recognition.error}</p>}
      {error && <p role="alert" className="text-xs text-alarm">{error}</p>}
    </>
  )
}
