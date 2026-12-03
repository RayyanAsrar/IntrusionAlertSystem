import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp } from 'lucide-react'
import { api } from '@/lib/api'
import { toJpeg } from '@/lib/image'
import { percent, SHOW_SCORE, visibleObjects } from '@/lib/recognition'
import { cn } from '@/lib/utils'
import Detections from '@/components/Detections'
import PageHeading from '@/components/PageHeading'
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
    <main>
      <PageHeading
        eyebrow="Object detection"
        title="Test recognition"
        description="Try the detector on any picture. It runs on this laptop and nothing is saved."
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); analyze(e.dataTransfer.files[0]) }}
        className={cn(
          'surface flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-white/15 p-10 text-center transition-all',
          dragging && 'glow-strong border-white/60',
        )}
      >
        <span className={cn('flex size-14 items-center justify-center rounded-2xl border border-white/15 bg-white/5 transition-shadow', dragging ? 'glow-strong' : 'glow')}>
          <ImageUp className="size-6" aria-hidden />
        </span>
        <div className="space-y-1">
          <p className="font-semibold">Drop an image here</p>
          <p className="text-sm text-muted-foreground">or choose one below. It is analysed on the laptop and not saved.</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => fileInput.current.click()}>
            <ImageUp className="size-4" />
            Choose image
          </Button>
          <Button variant="outline" onClick={() => cameraInput.current.click()}>
            <Camera className="size-4" />
            Take photo
          </Button>
        </div>
        <input ref={fileInput} type="file" accept="image/*" onChange={pick} className="hidden" aria-label="Image file" />
        {/* On a phone `capture` opens the camera directly; a laptop just shows the file picker. */}
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" onChange={pick} className="hidden" aria-label="Camera photo" />
      </div>

      {error && <p role="alert" className="rounded-lg border border-alarm/40 bg-alarm/10 px-4 py-3 text-sm text-alarm">{error}</p>}
      {preview && <Detections src={preview} alt="Picture being tested" objects={result?.objects} minScore={minScore} />}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
      {busy && (
        <p role="status" className="surface flex items-center gap-3 rounded-xl p-4 text-sm text-muted-foreground">
          <span aria-hidden className="pulse-dot size-2 rounded-full bg-foreground" />
          <span className="animate-pulse">Analyzing…</span>
        </p>
      )}
      {!busy && !result && (
        <div className="surface rounded-xl p-5 text-sm text-muted-foreground">
          <p className="mb-1 font-semibold text-foreground">Results</p>
          What the model finds will be listed here, with a confidence score for each object.
        </div>
      )}

      {result && (
        <section aria-label="Results" className="surface space-y-4 rounded-xl p-5">
          <div className="flex items-baseline justify-between gap-2 border-b pb-3">
            <h3 className="font-semibold">Results</h3>
            <p className="font-mono text-xs text-muted-foreground">{result.model} · {(result.ms / 1000).toFixed(1)} s</p>
          </div>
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
            <span className="w-10 text-right font-mono tabular-nums">{percent(minScore)}</span>
          </label>
          {shown.length === 0
            ? <p className="text-sm text-muted-foreground">Nothing recognised at this confidence.</p>
            : (
              <ul className="space-y-2">
                {shown.map((o, i) => (
                  <li key={i} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2 text-sm">
                    <span className="truncate">{o.label}</span>
                    <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <span className="block h-full rounded-full bg-white shadow-[0_0_10px_oklch(1_0_0/70%)]" style={{ width: percent(o.score) }} />
                    </span>
                    <span className="text-right font-mono text-xs tabular-nums">{percent(o.score)}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}
      </aside>
      </div>
    </main>
  )
}
