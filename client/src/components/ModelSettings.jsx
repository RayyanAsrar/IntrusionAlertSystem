import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import PageHeading from '@/components/PageHeading'

const STATUS = {
  ready: 'Ready',
  loading: 'Loading… (the first time includes a download)',
  downloaded: 'Downloaded',
  'not-downloaded': 'Not downloaded (needs internet once)',
  error: 'Could not load',
}
const POLL_MS = 2000

// Which model the server uses for new photos and for the test page. The list comes from the server's registry.
export default function ModelSettings({ onUnauthorized }) {
  const [data, setData] = useState(null) // { enabled, selected, models }
  const [choice, setChoice] = useState(null) // clicked but not yet saved
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const fail = useCallback((e) => {
    if (e.status === 401) onUnauthorized()
    else setError(e.message)
  }, [onUnauthorized])

  const load = useCallback(async () => {
    try {
      setData(await api('/api/models'))
      setError('')
    } catch (e) {
      fail(e)
    }
  }, [fail])

  useEffect(() => { api('/api/models').then(setData, fail) }, [fail]) // first load

  // Loading happens in the background on the server, so ask again until the selected model is ready (or has failed).
  const current = data?.models.find((m) => m.id === data.selected)
  const settling = !!data?.enabled && !['ready', 'error'].includes(current?.status)
  useEffect(() => {
    if (!settling) return
    const t = setTimeout(load, POLL_MS)
    return () => clearTimeout(t)
  }, [settling, data, load])

  async function save() {
    setSaving(true)
    setError('')
    try {
      setData(await api('/api/models/selected', { method: 'PUT', body: { id: picked } }))
      setChoice(null)
    } catch (e) {
      fail(e)
    } finally {
      setSaving(false)
    }
  }

  const picked = choice ?? data?.selected
  // Saving the same model again is how to retry one that failed to load.
  const canSave = !!data && !saving && (picked !== data.selected || current?.status === 'error')

  return (
    <main className="max-w-3xl">
      <PageHeading
        eyebrow="Object detection"
        title="Detection model"
        description="Choose the model that analyses new photos and the test page. Everything runs on this laptop."
      />
      <div className="space-y-4">
      {error && <p role="alert" className="rounded-lg border border-alarm/40 bg-alarm/10 px-4 py-3 text-sm text-alarm">{error}</p>}
      {!data && !error && [0, 1].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      {data && (
        <>
          {!data.enabled && (
            <p className="surface rounded-xl px-4 py-3 text-sm text-muted-foreground">Recognition is turned off on the server (RECOGNITION_ENABLED=false).</p>
          )}
          <fieldset className="space-y-3">
            <legend className="mb-3 text-sm font-semibold tracking-wide uppercase">Recognition model</legend>
            {data.models.map((m) => (
              <label
                key={m.id}
                className={cn(
                  'surface surface-hover flex cursor-pointer gap-4 rounded-xl p-5',
                  picked === m.id && 'glow border-white/50',
                )}
              >
                <input
                  type="radio"
                  name="model"
                  value={m.id}
                  checked={picked === m.id}
                  onChange={() => setChoice(m.id)}
                  className="mt-1 size-4 accent-white"
                />
                <span className="min-w-0 flex-1 space-y-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold tracking-tight">{m.name}</span>
                    {data.selected === m.id && <Badge className="text-[10px] tracking-wider uppercase">Selected</Badge>}
                  </span>
                  <span className="block text-sm text-muted-foreground">{m.description}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono">{m.sizeMB} MB</span>
                    <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5">recognises 80 everyday object types</span>
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5',
                        m.status === 'ready' && 'border-online/30 bg-online/10 text-online',
                        m.status === 'error' && 'border-alarm/40 bg-alarm/10 text-alarm',
                        m.status === 'loading' && 'animate-pulse border-white/30 text-foreground',
                      )}
                    >
                      {STATUS[m.status] ?? m.status}
                    </span>
                  </span>
                  {m.status === 'error' && m.error && <span className="block text-xs break-words text-alarm">{m.error}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex justify-end">
            <Button className="min-w-32" onClick={save} disabled={!canSave}>{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        </>
      )}
      </div>
    </main>
  )
}
