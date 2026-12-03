import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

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
    <main className="mt-4 space-y-3">
      {error && <p role="alert" className="text-sm text-alarm">{error}</p>}
      {!data && !error && [0, 1].map((i) => <Skeleton key={i} className="h-[104px]" />)}
      {data && (
        <>
          {!data.enabled && <p className="text-sm text-muted-foreground">Recognition is turned off on the server (RECOGNITION_ENABLED=false).</p>}
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-muted-foreground">Recognition model</legend>
            {data.models.map((m) => (
              <label
                key={m.id}
                className={cn('flex cursor-pointer gap-3 rounded-lg border bg-card p-3', picked === m.id && 'border-online')}
              >
                <input
                  type="radio"
                  name="model"
                  value={m.id}
                  checked={picked === m.id}
                  onChange={() => setChoice(m.id)}
                  className="mt-1 accent-foreground"
                />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{m.name}</span>
                    {data.selected === m.id && <Badge variant="secondary">Selected</Badge>}
                  </span>
                  <span className="block text-xs text-muted-foreground">{m.description}</span>
                  <span className="block text-xs text-muted-foreground">
                    {m.sizeMB} MB · recognises 80 everyday object types ·{' '}
                    <span className={cn(m.status === 'ready' && 'text-online', m.status === 'error' && 'text-alarm', m.status === 'loading' && 'animate-pulse')}>
                      {STATUS[m.status] ?? m.status}
                    </span>
                  </span>
                  {m.status === 'error' && m.error && <span className="block text-xs break-words text-alarm">{m.error}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <Button size="sm" onClick={save} disabled={!canSave}>{saving ? 'Saving…' : 'Save'}</Button>
        </>
      )}
    </main>
  )
}
