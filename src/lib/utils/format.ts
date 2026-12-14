export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i >= 3 ? 1 : 0)} ${units[i]}`
}

export function formatTime(ts: number, now: number = Date.now()): string {
  const d = new Date(ts)
  const sameDay = new Date(now).toDateString() === d.toDateString()
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Short title derived from the first user message. */
export function deriveTitle(text: string, max = 48): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return 'New chat'
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

export type DateBucket = 'Today' | 'Yesterday' | 'Previous 7 days' | 'Previous 30 days' | 'Older'

export function dateBucket(ts: number, now: number = Date.now()): DateBucket {
  const startOfToday = new Date(now)
  startOfToday.setHours(0, 0, 0, 0)
  const day = 86_400_000
  const t0 = startOfToday.getTime()
  if (ts >= t0) return 'Today'
  if (ts >= t0 - day) return 'Yesterday'
  if (ts >= t0 - 7 * day) return 'Previous 7 days'
  if (ts >= t0 - 30 * day) return 'Previous 30 days'
  return 'Older'
}

/** Groups items (already sorted newest first) into date buckets, preserving order. */
export function groupByDate<T>(items: T[], getTs: (t: T) => number, now: number = Date.now()): Array<{ label: DateBucket; items: T[] }> {
  const groups: Array<{ label: DateBucket; items: T[] }> = []
  for (const item of items) {
    const label = dateBucket(getTs(item), now)
    const g = groups.at(-1)
    if (g?.label === label) g.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}
