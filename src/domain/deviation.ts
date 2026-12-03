import type { VehiclePositionReport } from '../location/vehicleTelemetry'
import { parseInstant } from './time'

// ---------------------------------------------------------------------------
// Route deviation from real GPS reports.
//
// This only works when the planned route is expressed in the SAME geographic
// coordinates as the reports. Orbit's sample network is schematic (map units),
// so for it the assessment is "unavailable", never a guess.
// ---------------------------------------------------------------------------

export interface GeoPoint {
  latitude: number
  longitude: number
}

export interface DeviationConfig {
  /** Distance from the planned path that counts as off-route. Default 150 m. */
  thresholdM: number
  /** How many consecutive off-route reports make a SUSTAINED deviation. Default 3. */
  consecutiveReports: number
}
export const DEFAULT_DEVIATION: DeviationConfig = { thresholdM: 150, consecutiveReports: 3 }

export type DeviationAssessment =
  | { status: 'unavailable'; reason: string }
  | { status: 'no-valid-reports'; reason: string }
  | { status: 'on-route' | 'monitoring' | 'sustained-deviation'; consecutiveOffRoute: number; lastDistanceM: number; thresholdM: number; explanation: string }

const R = 6_371_008.8
const rad = (d: number) => (d * Math.PI) / 180

export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Shortest distance from a point to a polyline, using a local equirectangular projection (fine for short distances). */
export function distanceToPathM(p: GeoPoint, path: GeoPoint[]): number {
  if (path.length === 0) return Infinity
  if (path.length === 1) return haversineM(p, path[0])
  const k = Math.cos(rad(p.latitude))
  const proj = (q: GeoPoint) => ({ x: rad(q.longitude - p.longitude) * k * R, y: rad(q.latitude - p.latitude) * R })
  let best = Infinity
  for (let i = 0; i < path.length - 1; i++) {
    const a = proj(path[i])
    const b = proj(path[i + 1])
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len2))
    best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy))
  }
  return best
}

export function assessDeviation(
  reports: VehiclePositionReport[],
  expectedPath: GeoPoint[] | null,
  nowMs: number,
  staleAfterMs: number,
  config: DeviationConfig = DEFAULT_DEVIATION,
): DeviationAssessment {
  if (!expectedPath || expectedPath.length < 2) {
    return { status: 'unavailable', reason: 'The planned route has no geographic coordinates (the sample network is schematic), so a real deviation cannot be measured.' }
  }
  if (!(config.thresholdM > 0) || !Number.isFinite(config.thresholdM) || !Number.isInteger(config.consecutiveReports) || config.consecutiveReports < 1) {
    return { status: 'unavailable', reason: 'Deviation settings are invalid: the threshold must be positive and the report count a whole number of at least 1.' }
  }
  // Only valid, fresh reports may drive a live decision, oldest first.
  const usable = reports
    .map((r) => ({ r, t: parseInstant(r.recordedAt) }))
    .filter((x): x is { r: VehiclePositionReport; t: { ok: true; ms: number } } => x.t.ok)
    .filter((x) => Number.isFinite(x.r.latitude) && Number.isFinite(x.r.longitude) && Math.abs(x.r.latitude) <= 90 && Math.abs(x.r.longitude) <= 180)
    .filter((x) => nowMs - x.t.ms <= staleAfterMs && x.t.ms <= nowMs + 5_000)
    .sort((a, b) => a.t.ms - b.t.ms)
  if (usable.length === 0) return { status: 'no-valid-reports', reason: 'There are no valid, fresh position reports to judge.' }

  const distances = usable.map((x) => distanceToPathM(x.r, expectedPath))
  let consecutive = 0
  for (let i = distances.length - 1; i >= 0 && distances[i] > config.thresholdM; i--) consecutive++
  const last = distances[distances.length - 1]
  const status = consecutive >= config.consecutiveReports ? 'sustained-deviation' : consecutive > 0 ? 'monitoring' : 'on-route'
  const explanation =
    status === 'sustained-deviation'
      ? `The last ${consecutive} reports were all more than ${config.thresholdM} m from the planned path (latest ${Math.round(last)} m), which meets the rule of ${config.consecutiveReports} consecutive reports.`
      : status === 'monitoring'
        ? `${consecutive} of the required ${config.consecutiveReports} consecutive reports are beyond ${config.thresholdM} m (latest ${Math.round(last)} m). One stray report is not treated as a deviation.`
        : `The latest report is ${Math.round(last)} m from the planned path, within the ${config.thresholdM} m threshold.`
  return { status, consecutiveOffRoute: consecutive, lastDistanceM: last, thresholdM: config.thresholdM, explanation }
}
