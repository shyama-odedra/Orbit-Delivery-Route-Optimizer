import type { Delivery, OptimizationResult, Vehicle } from '../engine'
import type { ConnectionStatus } from '../location/telemetryIngest'

// ---------------------------------------------------------------------------
// What the footer's plan snapshot and system status may say. Everything here is
// read from the planner's own inputs and the engine's own result. Nothing is
// estimated, rounded up or made to look live: when a number does not exist (no
// plan for the current inputs, plans that are not comparable), it is absent.
// ---------------------------------------------------------------------------

export type VsBaseline =
  /** Both plans serve the same deliveries within capacity, so a distance difference is a fair claim. */
  | { kind: 'like-for-like'; savedKm: number; reductionPct: number | null; direction: 'shorter' | 'longer' | 'equal'; served: number }
  /** The plans differ in what they serve. No distance claim and no percentage. */
  | { kind: 'not-comparable'; baselineServed: number; optimizedServed: number }

export interface PlanSnapshot {
  vehiclesUsed: number
  deliveriesServed: number
  deliveriesUnassigned: number
  distanceKm: number
  engineMs: number
  vsBaseline: VsBaseline
}

export interface OpsSummary {
  /** Deliveries that are not already completed: a property of the inputs, always known. */
  openDeliveries: number
  /** Vehicles that can take work (not marked unavailable): a property of the inputs, always known. */
  vehiclesAvailable: number
  /** Null when there is no plan for the current inputs (inputs changed, or the last run was rejected). */
  plan: PlanSnapshot | null
}

export function summarizeOps(input: {
  deliveries: ReadonlyArray<Pick<Delivery, 'completed'>>
  vehicles: ReadonlyArray<Pick<Vehicle, 'available'>>
  result: OptimizationResult | null
}): OpsSummary {
  const { deliveries, vehicles, result } = input
  const openDeliveries = deliveries.filter((d) => !d.completed).length
  const vehiclesAvailable = vehicles.filter((v) => v.available !== false).length
  if (!result) return { openDeliveries, vehiclesAvailable, plan: null }

  const m = result.optimized.metrics
  const c = result.comparison
  const vsBaseline: VsBaseline = c.valid
    ? { kind: 'like-for-like', savedKm: c.savedKm, reductionPct: c.reductionPct, direction: c.direction, served: c.optimizedServed }
    : { kind: 'not-comparable', baselineServed: c.baselineServed, optimizedServed: c.optimizedServed }

  return {
    openDeliveries,
    vehiclesAvailable,
    plan: {
      vehiclesUsed: m.vehiclesUsed,
      deliveriesServed: m.deliveriesAssigned,
      deliveriesUnassigned: m.deliveriesUnassigned,
      distanceKm: m.totalDistanceKm,
      engineMs: result.totalEngineMs,
      vsBaseline,
    },
  }
}

/** One line for the distance-versus-baseline figure, or why there is none. */
export function describeVsBaseline(v: VsBaseline): { value: string; note: string } {
  if (v.kind === 'not-comparable') {
    return { value: 'Not comparable', note: `baseline serves ${v.baselineServed}, Orbit ${v.optimizedServed}` }
  }
  const km = Math.abs(v.savedKm).toFixed(1)
  const pct = v.reductionPct === null ? '' : ` (${Math.abs(v.reductionPct).toFixed(1)}%)`
  if (v.direction === 'equal') return { value: 'Same distance', note: `same ${v.served} deliveries` }
  return { value: `${km} km ${v.direction}${pct}`, note: `same ${v.served} deliveries` }
}

// ---------------------------------------------------------------------------
// System status. Orbit has no server and no API, so there is nothing to ping.
// The only things that can be reported accurately are the in-browser engine and
// the telemetry source, and both come straight from their own state.
// ---------------------------------------------------------------------------

export type StatusTone = 'ok' | 'attention' | 'none'
export interface StatusLine {
  label: string
  value: string
  detail: string
  tone: StatusTone
}

export function engineStatus(result: OptimizationResult | null, error: string | null): StatusLine {
  const label = 'Routing engine'
  if (error) return { label, value: 'Last run rejected', detail: 'Runs in this browser. Fix the inputs and run again.', tone: 'attention' }
  if (!result) return { label, value: 'No plan for current inputs', detail: 'Runs in this browser. Run optimization to plan.', tone: 'attention' }
  return { label, value: 'Plan matches inputs', detail: `Runs in this browser. Last run ${result.totalEngineMs.toFixed(1)} ms.`, tone: 'ok' }
}

export function telemetryStatusLine(s: { status: ConnectionStatus; realSource: boolean; adapterLabel: string | null }): StatusLine {
  const label = 'Vehicle telemetry'
  switch (s.status) {
    case 'connected':
      return s.realSource
        ? { label, value: 'Real telemetry connected', detail: s.adapterLabel ?? 'Custom source', tone: 'ok' }
        : { label, value: 'Mock feed running', detail: 'Generated test data, not GPS.', tone: 'attention' }
    case 'silent':
      return { label, value: 'Connected, silent', detail: 'No valid report recently.', tone: 'attention' }
    case 'error':
      return { label, value: 'Source error', detail: 'The source was released.', tone: 'attention' }
    case 'disconnected':
      return { label, value: 'Disconnected', detail: 'Vehicle positions are simulated.', tone: 'none' }
    default:
      return { label, value: 'Not connected', detail: 'Vehicle positions are simulated.', tone: 'none' }
  }
}
