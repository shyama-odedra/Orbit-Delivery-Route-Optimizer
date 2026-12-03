import {
  RoadGraph,
  compare,
  evaluateAssignments,
  optimize,
  type Comparison,
  type Delivery,
  type OptimizationResult,
  type Plan,
  type PlanRequest,
  type RoadNetwork,
  type Vehicle,
} from '../engine'
import { DEFAULT_THRESHOLDS, compareEtas, computeRouteEta, summarizeRisk, type EtaChange, type RiskSummary, type RiskThresholds, type RouteEta } from './eta'
import { buildTimeline, simulateAt, type SimulatedState } from './trackingSim'
import { parseInstant, toIso } from './time'

// ===========================================================================
// RE-OPTIMIZATION
//
// What is PRESERVED
//   - deliveries already completed at the moment of the event (they stay completed)
//   - each vehicle's last reached graph node (planning restarts from there, not the depot)
//   - vehicle capacities and availability, except where the event changes them
//   - the road network, except where the event closes a road
//
// What is REPLANNED
//   - every delivery that is not completed, from scratch, by the same engine as
//     the first plan: capacity-aware cheapest insertion, then 2-opt per route.
//     (Heuristics: good plans, not provably optimal.)
//
// Simplifying assumptions (stated, not hidden)
//   - A vehicle that is at a node between two stops is planned from the last
//     node it reached. Orbit's engine plans on graph nodes, so mid-road
//     positions are not represented.
//   - Parcels on a broken-down vehicle are assumed transferable to other
//     vehicles. The transfer (a meeting point, time lost) is NOT modelled.
//   - Capacity applies to parcels still to be delivered.
//   - The time of the event is a simulated number of minutes after the plan started.
// ===========================================================================

export interface DispatchState {
  network: RoadNetwork
  depotId: string
  vehicles: Vehicle[]
  deliveries: Delivery[]
  /** The current optimized plan for exactly these inputs. */
  plan: Plan
  /** When the routes in `plan` depart (ms since epoch). */
  startMs: number
}

export type Disruption =
  | { kind: 'breakdown'; vehicleId: string }
  | { kind: 'vehicle-unavailable'; vehicleId: string; reason?: string }
  | { kind: 'capacity-reduction'; vehicleId: string; newCapacityKg: number }
  | { kind: 'urgent-delivery'; delivery: Delivery }
  | { kind: 'cancellation'; deliveryId: string }
  | { kind: 'demand-increase'; factor: number; deliveryId?: string }
  | { kind: 'deviation'; vehicleId: string; offRouteNodeId: string }
  | { kind: 'road-closure'; edgeId: string }

export class ReoptimizationError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.join(' '))
    this.name = 'ReoptimizationError'
  }
}

export interface ReoptOptions {
  thresholds?: RiskThresholds
  bufferMinutesPerStop?: number
}

export type ReoptStatus = 'handled' | 'partial' | 'failed'

export interface ReoptChanges {
  reassigned: { deliveryId: string; from: string; to: string; reason: string }[]
  newlyUnassigned: { deliveryId: string; from: string | null; reason: string }[]
  newlyServed: { deliveryId: string; to: string; reason: string }[]
  /** Vehicles that are out of dispatch and had deliveries left to do. */
  removedFromDispatch: string[]
  /** Vehicles whose remaining stop sequence is different after the change. */
  changedRoutes: string[]
  affectedDeliveryIds: string[]
}

export interface ReoptimizationResult {
  disruption: Disruption
  /** Minutes after the plan started at which the event happened. */
  atMin: number
  title: string
  description: string
  /** Positions of vehicles at the moment of the event, from the simulated timeline. */
  positions: SimulatedState[]
  completedBefore: string[]
  /** The ORIGINAL plan's remaining work, measured from each vehicle's position under the new conditions. */
  before: Plan
  /** The new plan. */
  after: Plan
  engine: OptimizationResult
  comparison: Comparison
  changes: ReoptChanges
  status: ReoptStatus
  /** Constraint violations found in the new plan. If not empty, status is always "failed". */
  violations: string[]
  /** Deliveries that had to be served (served before, or newly added) but are not served now. */
  unserved: { deliveryId: string; reason: string }[]
  etaBefore: RouteEta[]
  etaAfter: RouteEta[]
  etaChanges: EtaChange[]
  riskBefore: RiskSummary
  riskAfter: RiskSummary
  explanation: string[]
  /** The state after the change, ready to be the input of the next event. */
  nextState: DispatchState
}

const EPS = 1e-9
const km = (n: number) => `${n.toFixed(1)} km`
const min = (n: number) => `${Math.round(n)} min`

function cloneState<T>(v: T): T {
  return structuredClone(v)
}

/** Check a plan against the hard rules. Returns every violation found. */
export function verifyPlan(plan: Plan, request: PlanRequest): string[] {
  const issues: string[] = []
  const vehicles = new Map(request.vehicles.map((v) => [v.id, v]))
  const deliveries = new Map(request.deliveries.map((d) => [d.id, d]))
  const graph = new RoadGraph(request.network)
  const seen = new Set<string>()
  for (const r of plan.routes) {
    const v = vehicles.get(r.vehicleId)
    if (!v) {
      issues.push(`${r.vehicleId} is on a route but is not in the fleet.`)
      continue
    }
    if (v.available === false) issues.push(`${v.id} is unavailable but has ${r.stopIds.length} deliveries.`)
    const load = r.stopIds.reduce((s, id) => s + (deliveries.get(id)?.weightKg ?? 0), 0)
    if (load > v.capacityKg + EPS) issues.push(`${v.id} carries ${load} kg, over its ${v.capacityKg} kg capacity.`)
    for (const id of r.stopIds) {
      const d = deliveries.get(id)
      if (!d) issues.push(`${id} is on ${v.id}'s route but does not exist.`)
      else if (d.completed) issues.push(`${id} is completed but was planned again.`)
      if (seen.has(id)) issues.push(`${id} appears on more than one route.`)
      seen.add(id)
    }
    for (let i = 0; i < r.nodePath.length - 1; i++) {
      if (!graph.edgeBetween(r.nodePath[i], r.nodePath[i + 1])) issues.push(`${v.id}'s route uses a road that does not exist (${r.nodePath[i]} to ${r.nodePath[i + 1]}).`)
    }
  }
  return issues
}

/** A deterministic node next to the vehicle's last node that is not on its remaining route, for simulating a deviation. */
export function suggestDeviationNode(state: DispatchState, vehicleId: string, atMin: number): string | null {
  const route = state.plan.routes.find((r) => r.vehicleId === vehicleId)
  if (!route) return null
  const sim = simulateAt(buildTimeline(route, state.network, state.deliveries), route, state.network, atMin)
  const onRoute = new Set(route.nodePath)
  const next: string[] = []
  for (const e of state.network.edges) {
    if (e.from === sim.lastNodeId) next.push(e.to)
    else if (e.to === sim.lastNodeId) next.push(e.from)
  }
  return [...new Set(next)].filter((n) => !onRoute.has(n)).sort()[0] ?? null
}

function describe(d: Disruption, vehicles: Vehicle[]): { title: string; description: string } {
  switch (d.kind) {
    case 'breakdown':
      return { title: `Breakdown: ${d.vehicleId}`, description: `${d.vehicleId} breaks down and leaves dispatch. Its remaining deliveries must be covered by other vehicles.` }
    case 'vehicle-unavailable':
      return { title: `Unavailable: ${d.vehicleId}`, description: `${d.vehicleId} becomes unavailable${d.reason ? ` (${d.reason})` : ''}. Its remaining deliveries must be covered by other vehicles.` }
    case 'capacity-reduction': {
      const was = vehicles.find((v) => v.id === d.vehicleId)?.capacityKg
      return { title: `Capacity cut: ${d.vehicleId}`, description: `${d.vehicleId} capacity drops${was !== undefined ? ` from ${was} kg` : ''} to ${d.newCapacityKg} kg.` }
    }
    case 'urgent-delivery':
      return { title: `Urgent delivery: ${d.delivery.id}`, description: `A new ${d.delivery.priority}-priority delivery of ${d.delivery.weightKg} kg arrives after dispatch.` }
    case 'cancellation':
      return { title: `Cancellation: ${d.deliveryId}`, description: `Delivery ${d.deliveryId} is cancelled and removed from the plan.` }
    case 'demand-increase':
      return { title: 'Demand increase', description: `${d.deliveryId ? `Delivery ${d.deliveryId}` : 'Every open delivery'} becomes ${d.factor}x heavier.` }
    case 'deviation':
      return { title: `Deviation (simulated): ${d.vehicleId}`, description: `${d.vehicleId} is simulated at ${d.offRouteNodeId}, off its planned path. This is a scenario action, not a GPS reading.` }
    case 'road-closure':
      return { title: `Road closed: ${d.edgeId}`, description: `Road ${d.edgeId} is closed. Distances and reachability are recomputed on the remaining roads.` }
  }
}

interface Applied {
  network: RoadNetwork
  vehicles: Vehicle[]
  deliveries: Delivery[]
  added: string[]
  cancelled: string[]
}

function applyDisruption(d: Disruption, network: RoadNetwork, vehicles: Vehicle[], deliveries: Delivery[]): Applied {
  const out: Applied = { network, vehicles, deliveries, added: [], cancelled: [] }
  const vehicle = (id: string) => {
    const v = out.vehicles.find((x) => x.id === id)
    if (!v) throw new ReoptimizationError([`Unknown vehicle: ${id}.`])
    return v
  }
  switch (d.kind) {
    case 'breakdown':
    case 'vehicle-unavailable': {
      const v = vehicle(d.vehicleId)
      if (v.available === false) throw new ReoptimizationError([`${v.id} is already unavailable.`])
      v.available = false
      v.unavailableReason = d.kind === 'breakdown' ? 'breakdown' : d.reason ?? 'temporarily unavailable'
      break
    }
    case 'capacity-reduction': {
      const v = vehicle(d.vehicleId)
      if (!(Number.isFinite(d.newCapacityKg) && d.newCapacityKg > 0)) throw new ReoptimizationError(['The new capacity must be a finite number greater than zero. To remove a vehicle, mark it unavailable instead.'])
      if (d.newCapacityKg >= v.capacityKg) throw new ReoptimizationError([`${v.id} has ${v.capacityKg} kg. The new capacity must be lower to be a reduction.`])
      v.capacityKg = d.newCapacityKg
      break
    }
    case 'urgent-delivery': {
      const n = d.delivery
      const issues: string[] = []
      if (!n.id || n.id.trim() === '') issues.push('The urgent delivery needs an id.')
      if (out.deliveries.some((x) => x.id === n.id)) issues.push(`${n.id} already exists.`)
      if (!out.network.nodes.some((x) => x.id === n.nodeId)) issues.push('The urgent delivery destination is not on the road network.')
      if (!(Number.isFinite(n.weightKg) && n.weightKg > 0)) issues.push('The urgent delivery weight must be a finite number greater than zero.')
      if (n.deadline !== undefined) {
        const p = parseInstant(n.deadline)
        if (!p.ok) issues.push(`Deadline: ${p.reason}`)
      }
      if (issues.length) throw new ReoptimizationError(issues)
      out.deliveries.push({ ...n, completed: false })
      out.added.push(n.id)
      break
    }
    case 'cancellation': {
      const x = out.deliveries.find((e) => e.id === d.deliveryId)
      if (!x) throw new ReoptimizationError([`Unknown delivery: ${d.deliveryId}.`])
      if (x.completed) throw new ReoptimizationError([`${x.id} was already delivered before this event, so it cannot be cancelled.`])
      out.deliveries = out.deliveries.filter((e) => e.id !== d.deliveryId)
      out.cancelled.push(x.id)
      break
    }
    case 'demand-increase': {
      if (!(Number.isFinite(d.factor) && d.factor > 1 && d.factor <= 10)) throw new ReoptimizationError(['The demand factor must be greater than 1 and at most 10.'])
      const targets = out.deliveries.filter((x) => !x.completed && (d.deliveryId === undefined || x.id === d.deliveryId))
      if (d.deliveryId !== undefined && targets.length === 0) throw new ReoptimizationError([`${d.deliveryId} is unknown or already delivered.`])
      for (const x of targets) x.weightKg = Math.round(x.weightKg * d.factor * 10) / 10
      break
    }
    case 'deviation': {
      const v = vehicle(d.vehicleId)
      if (v.available === false) throw new ReoptimizationError([`${v.id} is unavailable, so it cannot deviate.`])
      if (!out.network.nodes.some((x) => x.id === d.offRouteNodeId)) throw new ReoptimizationError([`${d.offRouteNodeId} is not on the road network.`])
      v.startNodeId = d.offRouteNodeId
      break
    }
    case 'road-closure': {
      if (!out.network.edges.some((e) => e.id === d.edgeId)) throw new ReoptimizationError([`Unknown road: ${d.edgeId}.`])
      out.network = { ...out.network, edges: out.network.edges.filter((e) => e.id !== d.edgeId) }
      break
    }
  }
  return out
}

export function reoptimize(state: DispatchState, disruption: Disruption, atMin: number, options: ReoptOptions = {}): ReoptimizationResult {
  if (!Number.isFinite(atMin) || atMin < 0) throw new ReoptimizationError(['The time of the event must be zero or more minutes.'])
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS
  const work = cloneState({ network: state.network, vehicles: state.vehicles, deliveries: state.deliveries })

  // 1. Where is everyone, and what is already done, at the moment of the event?
  const positions: SimulatedState[] = state.plan.routes.map((r) => simulateAt(buildTimeline(r, state.network, state.deliveries), r, state.network, atMin))
  const completedNow = new Map<string, number>()
  for (const p of positions) for (const id of p.completedStopIds) completedNow.set(id, p.completedAtMin[id])
  for (const d of work.deliveries) {
    const m = completedNow.get(d.id)
    if (m !== undefined && !d.completed) {
      d.completed = true
      d.completedAt = toIso(state.startMs + m * 60_000)
    }
  }
  // 2. Vehicles restart from the last node they reached (the depot if they are back or have not started).
  for (const v of work.vehicles) {
    const p = positions.find((x) => x.vehicleId === v.id)
    if (!p) continue
    if (p.lastNodeId === state.depotId) delete v.startNodeId
    else v.startNodeId = p.lastNodeId
  }
  const originalRemaining = state.plan.routes.map((r) => ({ vehicleId: r.vehicleId, stopIds: r.stopIds.filter((id) => !completedNow.has(id)) }))
  const origVehicleOf = new Map(originalRemaining.flatMap((a) => a.stopIds.map((id) => [id, a.vehicleId] as const)))

  // 3. Apply the event to a copy.
  const applied = applyDisruption(disruption, work.network, work.vehicles, work.deliveries)
  const request: PlanRequest = { network: applied.network, depotId: state.depotId, deliveries: applied.deliveries, vehicles: applied.vehicles }

  // 4. "Before" = the original remaining work under the new conditions. "After" = replanned.
  const before = evaluateAssignments(request, originalRemaining, 'previous')
  const engine = optimize(request)
  const after = engine.optimized
  const comparison = compare(before, after)

  // 5. Changes.
  const traceOf = new Map(engine.assignmentTrace.map((t) => [t.deliveryId, t]))
  const newVehicleOf = new Map(after.routes.flatMap((r) => r.stopIds.map((id) => [id, r.vehicleId] as const)))
  const open = new Set(applied.deliveries.filter((d) => !d.completed).map((d) => d.id))
  const reassigned: ReoptChanges['reassigned'] = []
  const newlyUnassigned: ReoptChanges['newlyUnassigned'] = []
  const newlyServed: ReoptChanges['newlyServed'] = []
  for (const id of [...open].sort()) {
    const from = origVehicleOf.get(id) ?? null
    const to = newVehicleOf.get(id) ?? null
    const reason = traceOf.get(id)?.reason ?? ''
    if (from && to && from !== to) reassigned.push({ deliveryId: id, from, to, reason })
    else if (from && !to) newlyUnassigned.push({ deliveryId: id, from, reason: after.unassigned.find((u) => u.deliveryId === id)?.message ?? 'Not served.' })
    else if (!from && to) newlyServed.push({ deliveryId: id, to, reason })
  }
  const removedFromDispatch = applied.vehicles.filter((v) => v.available === false && (originalRemaining.find((a) => a.vehicleId === v.id)?.stopIds.length ?? 0) > 0).map((v) => v.id)
  const afterStops = new Map(after.routes.map((r) => [r.vehicleId, r.stopIds.join('>')]))
  const changedRoutes = applied.vehicles.map((v) => v.id).filter((id) => (afterStops.get(id) ?? '') !== (originalRemaining.find((a) => a.vehicleId === id)?.stopIds.join('>') ?? ''))
  const affected = new Set<string>([...reassigned.map((x) => x.deliveryId), ...newlyUnassigned.map((x) => x.deliveryId), ...newlyServed.map((x) => x.deliveryId)])
  for (const v of removedFromDispatch) for (const id of originalRemaining.find((a) => a.vehicleId === v)?.stopIds ?? []) affected.add(id)
  const changes: ReoptChanges = { reassigned, newlyUnassigned, newlyServed, removedFromDispatch, changedRoutes, affectedDeliveryIds: [...affected].sort() }

  // 6. Safety: never report success for a plan that breaks a rule.
  const violations = verifyPlan(after, request)
  const afterServed = new Set(after.servedIds)
  const required = [...new Set([...origVehicleOf.keys(), ...applied.added])].filter((id) => open.has(id))
  const unserved = required.filter((id) => !afterServed.has(id)).map((id) => ({ deliveryId: id, reason: after.unassigned.find((u) => u.deliveryId === id)?.message ?? 'Not served.' }))
  const availableVehicles = applied.vehicles.filter((v) => v.available !== false)
  let status: ReoptStatus = 'handled'
  if (violations.length > 0 || availableVehicles.length === 0 || (required.length > 0 && afterServed.size === 0)) status = 'failed'
  else if (unserved.length > 0) status = 'partial'

  // 7. ETA before and after, from the simulated moment of the event.
  const nowMs = state.startMs + atMin * 60_000
  const byBefore = new Map(applied.deliveries.map((d) => [d.id, d]))
  const etaOpts = { startMs: nowMs, bufferMinutesPerStop: options.bufferMinutesPerStop, thresholds }
  const etaBefore = before.routes.map((r) => computeRouteEta(r, byBefore, etaOpts))
  const etaAfter = after.routes.map((r) => computeRouteEta(r, byBefore, etaOpts))
  const etaChanges = compareEtas(etaBefore, etaAfter)
  const riskBefore = summarizeRisk(etaBefore)
  const riskAfter = summarizeRisk(etaAfter)

  // 8. Explanation: every sentence below comes from a computed value.
  const { title, description } = describe(disruption, state.vehicles)
  const explanation: string[] = [description]
  explanation.push(
    `Preserved: ${completedNow.size} deliver${completedNow.size === 1 ? 'y' : 'ies'} already completed at minute ${Math.round(atMin)} stay completed${completedNow.size ? ` (${[...completedNow.keys()].sort().join(', ')})` : ''}. Vehicles are re-planned from the last node they reached, not from the depot.`,
  )
  if (removedFromDispatch.length) explanation.push(`${removedFromDispatch.join(', ')} left dispatch with ${removedFromDispatch.reduce((n, v) => n + (originalRemaining.find((a) => a.vehicleId === v)?.stopIds.length ?? 0), 0)} deliveries still to do. These were put back into the pool and re-assigned.`)
  explanation.push(`Replanned with ${applied.deliveries.filter((d) => !d.completed).length} open deliveries and ${availableVehicles.length} available vehicle${availableVehicles.length === 1 ? '' : 's'} using capacity-aware cheapest insertion followed by 2-opt.`)
  for (const r of reassigned) explanation.push(`${r.deliveryId} moved from ${r.from} to ${r.to}. ${r.reason}`)
  const churn = reassigned.filter((r) => !removedFromDispatch.includes(r.from))
  if (removedFromDispatch.length > 0 && churn.length > 0) {
    explanation.push(`${churn.length} of ${reassigned.length} reassignments involve vehicles that were still available. The remaining work is re-optimized from scratch rather than changed as little as possible, so unaffected deliveries can move too.`)
  }
  for (const r of newlyServed) explanation.push(`${r.deliveryId} was added to ${r.to}. ${r.reason}`)
  for (const u of unserved) explanation.push(`${u.deliveryId} could NOT be served. ${u.reason}`)
  if (changes.changedRoutes.length === 0 && reassigned.length === 0) explanation.push('No route changed: the existing plan already handles this event.')
  if (comparison.valid) {
    explanation.push(
      `Remaining distance ${km(before.metrics.totalDistanceKm)} before, ${km(after.metrics.totalDistanceKm)} after (${comparison.savedKm >= 0 ? 'saves' : 'adds'} ${km(Math.abs(comparison.savedKm))}). Both plans serve the same ${after.metrics.deliveriesAssigned} deliveries, so this is a like-for-like comparison.`,
    )
  } else {
    explanation.push(
      `Distance went from ${km(before.metrics.totalDistanceKm)} to ${km(after.metrics.totalDistanceKm)}, but the plans do not serve the same deliveries (${before.metrics.deliveriesAssigned} before, ${after.metrics.deliveriesAssigned} after), so this is NOT a saving or a loss and no percentage is given.`,
    )
  }
  explanation.push(`Estimated remaining time: ${min(before.metrics.totalDurationMin)} before, ${min(after.metrics.totalDurationMin)} after (road-class speeds, no live traffic).`)
  if (riskBefore.withDeadline + riskAfter.withDeadline > 0) {
    explanation.push(`Deadline risk: ${riskBefore.late} late and ${riskBefore.atRisk} at risk before; ${riskAfter.late} late and ${riskAfter.atRisk} at risk after.`)
    for (const c of etaChanges.filter((x) => x.direction === 'riskier' || x.direction === 'safer')) explanation.push(`${c.deliveryId} became ${c.direction}: ${c.riskBefore} to ${c.riskAfter}, arrival ${c.arrivalShiftMin! >= 0 ? '+' : ''}${Math.round(c.arrivalShiftMin!)} min.`)
  }
  for (const v of violations) explanation.push(`CONSTRAINT VIOLATION: ${v}`)
  if (status === 'failed' && availableVehicles.length === 0) explanation.push('No vehicle is available, so no replacement plan exists.')

  return {
    disruption,
    atMin,
    title,
    description,
    positions,
    completedBefore: [...completedNow.keys()].sort(),
    before,
    after,
    engine,
    comparison,
    changes,
    status,
    violations,
    unserved,
    etaBefore,
    etaAfter,
    etaChanges,
    riskBefore,
    riskAfter,
    explanation,
    nextState: { network: request.network, depotId: state.depotId, vehicles: request.vehicles, deliveries: request.deliveries, plan: after, startMs: nowMs },
  }
}
