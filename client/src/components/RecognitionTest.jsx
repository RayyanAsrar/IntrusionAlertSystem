import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp } from 'lucide-react'
import { api } from '@/lib/api'
import { toJpeg } from '@/lib/image'
import { percent, SHOW_SCORE, visibleObjects } from '@/lib/recognition'
import { cn } from '@/lib/utils'
import Detections from '@/components/Detections'
import { Button } from '@/components/ui/button'

const FLOOR = 0.3 // the server doesn't report detections below this (RECOGNITION_MIN_SCORE)

// Try the model on any picture. Nothing is saved on the server.
export default function RecognitionTest({ onUnauthorized }) {
  const [preview, setPreview] = useState('') // object URL of the picture being shown
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [minScore, setMinScore] = useState(SHOW_SCORE)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef(null)
  const cameraInput = useRef(null)
  const latest = useRef(0) // a slow answer for a previous picture must not land on the current one

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function analyze(file) {
    if (!file) return
    const run = ++latest.current
    setError('')
    setResult(null)
    setBusy(true)
    try {
      const jpeg = await toJpeg(file).catch(() => { throw new Error('That file is not a picture this browser can open.') })
      if (run !== latest.current) return
      setPreview(URL.createObjectURL(jpeg))
      const data = await api('/api/recognize/test', { method: 'POST', body: jpeg })
      if (run === latest.current) setResult(data)
    } catch (e) {
      if (e.status === 401) onUnauthorized()
      else if (run === latest.current) setError(e.message)
    } finally {
      if (run === latest.current) setBusy(false)
    }
  }

  const pick = (e) => {
    analyze(e.target.files[0])
    e.target.value = '' // so choosing the same file again still counts as a change
  }

  const shown = result ? visibleObjects(result.objects, minScore) : []

  return (
    <main className="mt-4 space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); analyze(e.dataTransfer.files[0]) }}
        className={cn('flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center', dragging && 'border-online bg-muted')}
      >
        <p className="text-sm text-muted-foreground">Drop an image here, or choose one. It is analysed on the laptop and not saved.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={() => fileInput.current.click()}>
            <ImageUp className="size-4" />
            Choose image
          </Button>
          <Button size="sm" variant="outline" onClick={() => cameraInput.current.click()}>
            <Camera className="size-4" />
            Take photo
          </Button>
        </div>
        <input ref={fileInput} type="file" accept="image/*" onChange={pick} className="hidden" aria-label="Image file" />
        {/* On a phone `capture` opens the camera directly; a laptop just shows the file picker. */}
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={pick} className="hidden" aria-label="Camera photo" />
      </div>

      {error && <p role="alert" className="text-sm text-alarm">{error}</p>}
      {preview && <Detections src={preview} alt="Picture being tested" objects={result?.objects} minScore={minScore} />}
      {busy && <p role="status" className="animate-pulse text-sm text-muted-foreground">Analyzing…</p>}

      {result && (
        <section aria-label="Results" className="space-y-3 rounded-lg border bg-card p-3">
          <p className="text-xs text-muted-foreground">{result.model} · {(result.ms / 1000).toFixed(1)} s</p>
          <label className="flex items-center gap-3 text-sm">
            <span className="shrink-0">Minimum confidence</span>
            <input
              type="range"
              min={FLOOR}
              max={0.95}
              step={0.05}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="min-w-0 flex-1 accent-foreground"
            />
            <span className="w-10 text-right tabular-nums">{percent(minScore)}</span>
          </label>
          {shown.length === 0
            ? <p className="text-sm text-muted-foreground">Nothing recognised at this confidence.</p>
            : (
              <ul className="space-y-2">
                {shown.map((o, i) => (
                  <li key={i} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 text-sm">
                    <span className="truncate">{o.label}</span>
                    <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full bg-online" style={{ width: percent(o.score) }} />
                    </span>
                    <span className="text-right tabular-nums">{percent(o.score)}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}
    </main>
  )
}
