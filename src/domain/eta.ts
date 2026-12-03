import { serviceMinutesFor, type Delivery, type RoutePlan } from '../engine'
import { parseInstant } from './time'

// ---------------------------------------------------------------------------
// ETA and Deadline Risk ESTIMATION.
//
// This is arithmetic over the route the engine built, not a trained model and
// not a probability. There is no traffic or weather data.
//
//   arrival(k)   = departure(k-1) + travel(leg k) + buffer
//   departure(k) = arrival(k) + service(stop k)
//   departure(-1) = start time (a stated assumption, shown in the UI)
//   slack(k)     = deadline(k) - arrival(k)          [minutes]
//   lateness(k)  = max(0, -slack(k))
//
// travel(leg) uses the engine's road-class speeds. service(stop) is the
// delivery's own service minutes if set, otherwise the engine default.
// ---------------------------------------------------------------------------

export type RiskLevel = 'late' | 'at-risk' | 'watch' | 'on-time' | 'no-deadline' | 'invalid-deadline' | 'completed'

export interface RiskThresholds {
  /** Slack below this many minutes (but not negative) is "at risk". */
  atRiskMinutes: number
  /** Slack below this many minutes (but at least the at-risk threshold) is "watch". */
  watchMinutes: number
}
export const DEFAULT_THRESHOLDS: RiskThresholds = { atRiskMinutes: 15, watchMinutes: 30 }

/** Lower is worse. */
export const RISK_RANK: Record<RiskLevel, number> = { late: 0, 'invalid-deadline': 1, 'at-risk': 2, watch: 3, 'no-deadline': 4, 'on-time': 5, completed: 6 }

export const RISK_LABEL: Record<RiskLevel, string> = {
  late: 'Estimated late',
  'at-risk': 'At risk',
  watch: 'Watch',
  'on-time': 'On time',
  'no-deadline': 'No deadline',
  'invalid-deadline': 'Invalid deadline',
  completed: 'Completed',
}

export interface EtaOptions {
  /** Departure of the vehicle from the route's start node, in ms since epoch. */
  startMs: number
  /** Extra minutes added to every arrival (parking, access). Default 0. */
  bufferMinutesPerStop?: number
  thresholds?: RiskThresholds
}

export interface StopEta {
  deliveryId: string
  /** 1-based position on the route. */
  position: number
  travelMin: number
  bufferMin: number
  serviceMin: number
  arrivalMs: number
  departureMs: number
  deadlineMs: number | null
  deadlineError: string | null
  /** Minutes between the estimated arrival and the deadline. Positive means early. */
  slackMin: number | null
  lateMin: number | null
  risk: RiskLevel
  remainingKmAfter: number
  remainingMinAfter: number
}

export interface RouteEta {
  vehicleId: string
  startMs: number
  stops: StopEta[]
  /** Estimated time back at the depot. */
  returnMs: number
  totalKm: number
  totalMin: number
}

export function classifyRisk(slackMin: number, t: RiskThresholds = DEFAULT_THRESHOLDS): RiskLevel {
  if (slackMin < 0) return 'late'
  if (slackMin < t.atRiskMinutes) return 'at-risk'
  if (slackMin < t.watchMinutes) return 'watch'
  return 'on-time'
}

export function validateThresholds(t: RiskThresholds): string[] {
  const issues: string[] = []
  if (!Number.isFinite(t.atRiskMinutes) || t.atRiskMinutes < 0) issues.push('At-risk threshold must be zero or more minutes.')
  if (!Number.isFinite(t.watchMinutes) || t.watchMinutes < 0) issues.push('Watch threshold must be zero or more minutes.')
  if (Number.isFinite(t.atRiskMinutes) && Number.isFinite(t.watchMinutes) && t.watchMinutes < t.atRiskMinutes) issues.push('Watch threshold must not be smaller than the at-risk threshold.')
  return issues
}

export function computeRouteEta(route: RoutePlan, deliveries: Delivery[] | Map<string, Delivery>, options: EtaOptions): RouteEta {
  if (!Number.isFinite(options.startMs)) throw new Error('ETA needs a valid start time.')
  const byId = deliveries instanceof Map ? deliveries : new Map(deliveries.map((d) => [d.id, d]))
  const buffer = options.bufferMinutesPerStop ?? 0
  if (!Number.isFinite(buffer) || buffer < 0) throw new Error('Buffer must be zero or more minutes.')
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS

  const legMin = route.legs.map((l) => l.durationMin)
  const legKm = route.legs.map((l) => l.distanceKm)
  const stops: StopEta[] = []
  let clock = options.startMs
  for (let k = 0; k < route.stopIds.length; k++) {
    const d = byId.get(route.stopIds[k])
    const service = d ? serviceMinutesFor(d) : 0
    const arrivalMs = clock + (legMin[k] + buffer) * 60_000
    const departureMs = arrivalMs + service * 60_000

    let deadlineMs: number | null = null
    let deadlineError: string | null = null
    if (d?.deadline !== undefined) {
      const p = parseInstant(d.deadline)
      if (p.ok) deadlineMs = p.ms
      else deadlineError = p.reason
    }
    let slackMin: number | null = null
    let lateMin: number | null = null
    let risk: RiskLevel = 'no-deadline'
    if (deadlineError) risk = 'invalid-deadline'
    else if (deadlineMs !== null) {
      slackMin = (deadlineMs - arrivalMs) / 60_000
      lateMin = Math.max(0, -slackMin)
      risk = classifyRisk(slackMin, thresholds)
    }

    const restKm = legKm.slice(k + 1).reduce((a, b) => a + b, 0)
    const restMin = legMin.slice(k + 1).reduce((a, b) => a + b, 0) + route.stopIds.slice(k + 1).reduce((a, id) => a + (byId.get(id) ? serviceMinutesFor(byId.get(id)!) : 0), 0)
    stops.push({
      deliveryId: route.stopIds[k],
      position: k + 1,
      travelMin: legMin[k],
      bufferMin: buffer,
      serviceMin: service,
      arrivalMs,
      departureMs,
      deadlineMs,
      deadlineError,
      slackMin,
      lateMin,
      risk,
      remainingKmAfter: restKm,
      remainingMinAfter: restMin,
    })
    clock = departureMs
  }
  const returnLegMin = legMin.length > route.stopIds.length ? legMin[legMin.length - 1] : 0
  const returnMs = clock + returnLegMin * 60_000
  return {
    vehicleId: route.vehicleId,
    startMs: options.startMs,
    stops,
    returnMs,
    totalKm: legKm.reduce((a, b) => a + b, 0),
    totalMin: (returnMs - options.startMs) / 60_000,
  }
}

/** Risk of a delivery that is already completed. Late only if real completion data proves it. */
export function assessCompleted(d: Delivery): { risk: RiskLevel; lateMin: number | null; note: string } {
  if (d.deadline === undefined) return { risk: 'completed', lateMin: null, note: 'Completed; no deadline set.' }
  const dl = parseInstant(d.deadline)
  if (!dl.ok) return { risk: 'invalid-deadline', lateMin: null, note: dl.reason }
  if (d.completedAt === undefined) return { risk: 'completed', lateMin: null, note: 'Completed. No completion time recorded, so lateness is not judged.' }
  const done = parseInstant(d.completedAt)
  if (!done.ok) return { risk: 'completed', lateMin: null, note: `Completion time is invalid (${done.reason}), so lateness is not judged.` }
  const late = (done.ms - dl.ms) / 60_000
  return late > 0 ? { risk: 'late', lateMin: late, note: `Completed ${late.toFixed(0)} min after the deadline.` } : { risk: 'completed', lateMin: 0, note: 'Completed on or before the deadline.' }
}

export interface RiskSummary {
  withDeadline: number
  late: number
  atRisk: number
  watch: number
  onTime: number
  invalid: number
  totalLateMin: number
  worstSlackMin: number | null
}

export function summarizeRisk(etas: RouteEta[]): RiskSummary {
  const s: RiskSummary = { withDeadline: 0, late: 0, atRisk: 0, watch: 0, onTime: 0, invalid: 0, totalLateMin: 0, worstSlackMin: null }
  for (const e of etas)
    for (const st of e.stops) {
      if (st.risk === 'invalid-deadline') s.invalid++
      if (st.slackMin === null) continue
      s.withDeadline++
      if (st.risk === 'late') s.late++
      else if (st.risk === 'at-risk') s.atRisk++
      else if (st.risk === 'watch') s.watch++
      else s.onTime++
      s.totalLateMin += st.lateMin ?? 0
      s.worstSlackMin = s.worstSlackMin === null ? st.slackMin : Math.min(s.worstSlackMin, st.slackMin)
    }
  return s
}

export interface EtaChange {
  deliveryId: string
  before: StopEta | null
  after: StopEta | null
  /** Positive: arrives later after the change. */
  arrivalShiftMin: number | null
  direction: 'safer' | 'riskier' | 'same' | 'new' | 'dropped'
  /** Deliveries without a deadline have no risk to improve or worsen. */
  riskBefore: RiskLevel | null
  riskAfter: RiskLevel | null
}

/** Compare two sets of route ETAs delivery by delivery. */
export function compareEtas(before: RouteEta[], after: RouteEta[]): EtaChange[] {
  const index = (etas: RouteEta[]) => new Map(etas.flatMap((e) => e.stops.map((s) => [s.deliveryId, s] as const)))
  const b = index(before)
  const a = index(after)
  const ids = [...new Set([...b.keys(), ...a.keys()])].sort()
  return ids.map((id) => {
    const sb = b.get(id) ?? null
    const sa = a.get(id) ?? null
    let direction: EtaChange['direction'] = 'same'
    if (!sb) direction = 'new'
    else if (!sa) direction = 'dropped'
    else if (sb.slackMin !== null && sa.slackMin !== null) {
      const rb = RISK_RANK[sb.risk]
      const ra = RISK_RANK[sa.risk]
      direction = ra > rb ? 'safer' : ra < rb ? 'riskier' : 'same'
    }
    return {
      deliveryId: id,
      before: sb,
      after: sa,
      arrivalShiftMin: sb && sa ? (sa.arrivalMs - sb.arrivalMs) / 60_000 : null,
      direction,
      riskBefore: sb?.risk ?? null,
      riskAfter: sa?.risk ?? null,
    }
  })
}
