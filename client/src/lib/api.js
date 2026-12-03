// Same-origin fetch (Vite proxies /api in dev, Express serves everything in production), so the httpOnly
// session cookie travels automatically and the page never sees it.
export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  // A Blob (an image) is sent as it is, under its own type; anything else goes as JSON.
  const raw = body instanceof Blob
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': raw ? body.type : 'application/json' } : undefined,
    body: raw ? body : body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`)
  return data
}
