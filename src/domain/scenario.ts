import type { Delivery, Priority } from '../engine'
import { buildTimeline, simulateAt } from './trackingSim'
import { ReoptimizationError, reoptimize, type DispatchState, type Disruption, type ReoptOptions, type ReoptimizationResult } from './reoptimize'

// ---------------------------------------------------------------------------
// Crisis Simulator session.
//
//   base     the plan the session started from. Deep-frozen: nothing can change it.
//   current  the simulated world after every event applied so far.
//   steps    each event with its full re-optimization result.
//
// Events are deterministic: the same base and the same events always give the
// same result. Everything here is SIMULATED. It is not an incident that happened.
// ---------------------------------------------------------------------------

export interface ScenarioStep {
  /** 1-based order of the event in this session. */
  index: number
  key: string
  disruption: Disruption
  atMin: number
  result: ReoptimizationResult
}

export interface ScenarioSession {
  readonly base: DispatchState
  readonly current: DispatchState
  readonly steps: readonly ScenarioStep[]
}

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v)
  }
  return value
}

export function createSession(base: DispatchState): ScenarioSession {
  const frozen = deepFreeze(structuredClone(base))
  return { base: frozen, current: frozen, steps: [] }
}

/** "Reset Scenario" and "Return to Original Plan": a fresh session on the untouched base. */
export const resetSession = (session: ScenarioSession): ScenarioSession => createSession(session.base)

/** Identifies the EFFECT of an event so the same one cannot be applied twice. */
export function eventKey(d: Disruption): string {
  switch (d.kind) {
    case 'breakdown':
    case 'vehicle-unavailable':
      return `down:${d.vehicleId}`
    case 'capacity-reduction':
      return `capacity:${d.vehicleId}:${d.newCapacityKg}`
    case 'urgent-delivery':
      return `urgent:${d.delivery.id}`
    case 'cancellation':
      return `cancel:${d.deliveryId}`
    case 'demand-increase':
      return `demand:${d.deliveryId ?? 'all'}:${d.factor}`
    case 'deviation':
      return `deviation:${d.vehicleId}:${d.offRouteNodeId}`
    case 'road-closure':
      return `closure:${d.edgeId}`
  }
}

export type ApplyOutcome = { ok: true; session: ScenarioSession; step: ScenarioStep } | { ok: false; error: string; issues: string[] }

export function applyEvent(session: ScenarioSession, disruption: Disruption, atMin: number, options?: ReoptOptions): ApplyOutcome {
  const key = eventKey(disruption)
  if (session.steps.some((s) => s.key === key)) {
    return { ok: false, error: 'This event was already applied in this scenario.', issues: ['Applying the same event twice would change nothing and distort the results. Reset the scenario to start again.'] }
  }
  let result: ReoptimizationResult
  try {
    result = reoptimize(session.current, disruption, atMin, options)
  } catch (e) {
    if (e instanceof ReoptimizationError) return { ok: false, error: 'This event cannot be applied.', issues: e.issues }
    throw e
  }
  const step: ScenarioStep = { index: session.steps.length + 1, key, disruption, atMin, result }
  // A plan that breaks a rule is shown but never becomes the world the next event builds on.
  const advance = result.violations.length === 0
  return { ok: true, step, session: { base: session.base, current: advance ? deepFreeze(structuredClone(result.nextState)) : session.current, steps: [...session.steps, step] } }
}

/** Deterministic id for a new urgent delivery: URG-001, URG-002, ... */
export function buildUrgentDelivery(state: DispatchState, spec: { nodeId: string; weightKg: number; priority?: Priority; deadline?: string }): Delivery {
  const n = state.deliveries.filter((d) => d.id.startsWith('URG-')).length + 1
  return {
    id: `URG-${String(n).padStart(3, '0')}`,
    nodeId: spec.nodeId,
    recipient: 'Urgent request (simulated)',
    weightKg: spec.weightKg,
    priority: spec.priority ?? 'high',
    ...(spec.deadline ? { deadline: spec.deadline } : {}),
  }
}

export interface SessionTotals {
  stepsApplied: number
  originalRemainingKm: number
  currentKm: number
  originalServed: number
  currentServed: number
  currentUnassigned: number
}

export function sessionTotals(session: ScenarioSession): SessionTotals {
  const sum = (plan: DispatchState['plan']) => plan.metrics
  return {
    stepsApplied: session.steps.length,
    originalRemainingKm: sum(session.base.plan).totalDistanceKm,
    currentKm: sum(session.current.plan).totalDistanceKm,
    originalServed: sum(session.base.plan).deliveriesAssigned,
    currentServed: sum(session.current.plan).deliveriesAssigned,
    currentUnassigned: sum(session.current.plan).deliveriesUnassigned,
  }
}

/**
 * What an event will touch, computed from the CURRENT plan and the simulated positions at that
 * minute. Shown before the event is run. It describes the situation; it does not predict the
 * outcome (only running the engine does that).
 */
export function describeImpact(state: DispatchState, d: Disruption, atMin: number): string[] {
  const out: string[] = []
  const sims = new Map(state.plan.routes.map((r) => [r.vehicleId, simulateAt(buildTimeline(r, state.network, state.deliveries), r, state.network, atMin)]))
  const weight = (id: string) => state.deliveries.find((x) => x.id === id)?.weightKg ?? 0
  const remaining = (vehicleId: string) => {
    const r = state.plan.routes.find((x) => x.vehicleId === vehicleId)
    const done = new Set(sims.get(vehicleId)?.completedStopIds ?? [])
    return r ? r.stopIds.filter((id) => !done.has(id)) : []
  }
  const done = [...sims.values()].reduce((n, x) => n + x.completedStopIds.length, 0)
  out.push(`The event happens ${Math.round(atMin)} minute${Math.round(atMin) === 1 ? '' : 's'} after the plan started. ${done} deliver${done === 1 ? 'y is' : 'ies are'} already completed by then and stay completed.`)
  switch (d.kind) {
    case 'breakdown':
    case 'vehicle-unavailable': {
      const left = remaining(d.vehicleId)
      out.push(left.length ? `${d.vehicleId} still has ${left.length} deliver${left.length === 1 ? 'y' : 'ies'} (${left.reduce((n, id) => n + weight(id), 0)} kg) to do: ${left.join(', ')}. They will be put back into the pool and re-assigned to other vehicles if capacity allows.` : `${d.vehicleId} has nothing left to deliver at this time, so no deliveries are affected.`)
      break
    }
    case 'capacity-reduction': {
      const load = remaining(d.vehicleId).reduce((n, id) => n + weight(id), 0)
      out.push(`${d.vehicleId} still carries ${load} kg of remaining deliveries. Its capacity drops to ${d.newCapacityKg} kg, ${load > d.newCapacityKg ? `${Math.round(load - d.newCapacityKg)} kg over the new limit, so some deliveries must move` : 'which the current load still fits'}.`)
      break
    }
    case 'urgent-delivery':
      out.push(`A ${d.delivery.priority}-priority delivery of ${d.delivery.weightKg} kg is added. The engine will place it where it adds the least distance among vehicles with enough room.`)
      break
    case 'cancellation': {
      const v = state.plan.routes.find((r) => r.stopIds.includes(d.deliveryId))?.vehicleId
      const finished = [...sims.values()].some((x) => x.completedStopIds.includes(d.deliveryId))
      out.push(finished ? `${d.deliveryId} is already delivered at this time, so it cannot be cancelled.` : `${d.deliveryId} is currently on ${v ?? 'no vehicle'}. Removing it shortens that route.`)
      break
    }
    case 'demand-increase': {
      const open = state.deliveries.filter((x) => !x.completed && (d.deliveryId === undefined || x.id === d.deliveryId))
      const before = open.reduce((n, x) => n + x.weightKg, 0)
      const cap = state.vehicles.filter((v) => v.available !== false).reduce((n, v) => n + v.capacityKg, 0)
      out.push(`${open.length} deliver${open.length === 1 ? 'y goes' : 'ies go'} from ${Math.round(before)} kg to about ${Math.round(before * d.factor)} kg. Available fleet capacity is ${cap} kg.`)
      break
    }
    case 'deviation': {
      const sim = sims.get(d.vehicleId)
      out.push(sim ? `${d.vehicleId} is simulated at ${d.offRouteNodeId} instead of its planned path (it was near ${sim.lastNodeId}). This is a scenario action, not a GPS reading.` : `${d.vehicleId} has no route in the current plan.`)
      break
    }
    case 'road-closure': {
      const users = state.plan.routes.filter((r) => state.network.edges.some((e) => e.id === d.edgeId && r.nodePath.some((n, i) => i > 0 && ((r.nodePath[i - 1] === e.from && n === e.to) || (r.nodePath[i - 1] === e.to && n === e.from)))))
      out.push(users.length ? `Road ${d.edgeId} is used by ${users.map((r) => r.vehicleId).join(', ')}. Distances are recomputed without it.` : `No current route uses road ${d.edgeId}, so routes are unlikely to change.`)
      break
    }
  }
  return out
}
