import type { TrackedVehicle } from './telemetryIngest'

/**
 * What the person sees for a vehicle's reported position. The ingestion store only knows
 * live / stale / no-data; "offline" is the same data, silent for much longer.
 */
export type GpsStatus = 'live' | 'stale' | 'offline' | 'no-data'

/** Silent for this long (by the report's own timestamp) counts as offline. */
export const OFFLINE_AFTER_MS = 5 * 60_000

export function gpsStatus(v: Pick<TrackedVehicle, 'freshness' | 'ageMs'>): GpsStatus {
  if (v.freshness === 'no-data' || v.ageMs === null) return 'no-data'
  if (v.ageMs > OFFLINE_AFTER_MS) return 'offline'
  return v.freshness === 'live' ? 'live' : 'stale'
}

export const GPS_STATUS_LABEL: Record<GpsStatus, string> = {
  live: 'Live GPS',
  stale: 'Stale',
  offline: 'Offline',
  'no-data': 'No data',
}

/** "3 s ago", "2 min ago". Never negative. */
export function ageText(ageMs: number | null): string {
  if (ageMs === null) return 'never'
  const s = Math.max(0, Math.round(ageMs / 1000))
  if (s < 90) return `${s} s ago`
  const m = Math.round(s / 60)
  return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}
