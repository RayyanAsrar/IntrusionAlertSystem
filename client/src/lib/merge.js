// Pure timeline merge rules. Pairing can finish in either order on the server, so live messages arrive as:
//   event first:  event:new (photoId null)  ->  photo:new (eventId = that event)
//   photo first:  photo:new (eventId null)  ->  event:new (photoId = that photo)
// Instead of special-casing each, every change goes through normalize(), which enforces the invariants:
//   1. one row per item (the later copy wins, except an event never loses a photoId it already has),
//   2. a photo that an event points at is not shown as its own row,
//   3. newest first.
export const itemKey = (i) => `${i.kind}:${i._id}`

const byNewest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt)

export function normalize(items) {
  const rows = new Map()
  for (const item of items) {
    const old = rows.get(itemKey(item))
    rows.set(itemKey(item), old && item.kind === 'event' ? { ...old, ...item, photoId: item.photoId ?? old.photoId } : item)
  }
  const claimed = new Set()
  for (const r of rows.values()) if (r.kind === 'event' && r.photoId) claimed.add(r.photoId)
  return [...rows.values()].filter((r) => !(r.kind === 'photo' && claimed.has(r._id))).sort(byNewest)
}

// `link` is a photoId learned from an earlier photo:new whose event row we didn't have yet (messages can cross).
export const addEvent = (items, ev, { fresh = false, link = null } = {}) =>
  normalize([...items, { ...ev, photoId: ev.photoId ?? link, fresh }])

export function addPhoto(items, ph) {
  if (!ph.eventId) return normalize([...items, ph]) // unpaired so far: its own row
  // Paired: attach to its event's row. If that event isn't loaded yet, the caller remembers the link.
  return normalize(items.map((r) => (r.kind === 'event' && r._id === ph.eventId ? { ...r, photoId: ph._id } : r)))
}

// A refetched first page is authoritative for the rows it contains; rows from older pages we already loaded stay.
export const mergePage = (items, pageItems) => normalize([...items, ...pageItems])
