// ---------------------------------------------------------------------------
// Instants. Orbit stores times as ISO 8601 strings WITH an explicit UTC offset
// ("2026-10-14T10:30:00+05:30" or "...Z"). A string without an offset is
// rejected, because it would silently mean "the viewer's local time".
// ---------------------------------------------------------------------------

export type ParsedInstant = { ok: true; ms: number } | { ok: false; reason: string }

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

export function parseInstant(value: unknown): ParsedInstant {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, reason: 'A date and time is required.' }
  const m = ISO.exec(value.trim())
  if (!m) return { ok: false, reason: 'Use a date and time with a UTC offset, for example 2026-10-14T10:30:00+05:30 or ending in Z.' }
  const [y, mo, d, h, mi, s] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)]
  if (mo < 1 || mo > 12) return { ok: false, reason: 'Month must be 1 to 12.' }
  if (d < 1 || d > daysInMonth(y, mo)) return { ok: false, reason: `Day ${d} does not exist in month ${mo} of ${y}.` }
  if (h > 23 || mi > 59 || s > 59) return { ok: false, reason: 'Time of day is out of range.' }
  if (m[7] !== 'Z') {
    const oh = Number(m[7].slice(1, 3))
    const om = Number(m[7].slice(4, 6))
    if (oh > 23 || om > 59) return { ok: false, reason: 'UTC offset is out of range.' }
  }
  const ms = Date.parse(value.trim())
  return Number.isFinite(ms) ? { ok: true, ms } : { ok: false, reason: 'Not a valid date and time.' }
}

export const toIso = (ms: number): string => new Date(ms).toISOString()

/** "HH:MM" in the viewer's local time zone. Display only. */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

/** Value for an <input type="datetime-local"> in the viewer's local zone. */
export function toLocalInputValue(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Convert a datetime-local value (interpreted in the viewer's zone) to an unambiguous UTC ISO string. */
export function fromLocalInputValue(v: string): ParsedInstant & { iso?: string } {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return { ok: false, reason: 'Enter a complete date and time.' }
  const ms = new Date(v).getTime()
  if (!Number.isFinite(ms)) return { ok: false, reason: 'Not a valid date and time.' }
  return { ok: true, ms, iso: toIso(ms) }
}
