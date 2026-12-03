import { RoadGraph } from './graph'
import { dijkstraFrom, pathTo, type ShortestPathTree } from './dijkstra'
import type {
  AssignmentTrace,
  CandidateCheck,
  Comparison,
  Delivery,
  EngineEvent,
  Leg,
  OptimizationResult,
  OptimizationStage,
  Plan,
  PlanMetrics,
  PlanRequest,
  RoutePlan,
  TwoOptMove,
  TwoOptRouteSummary,
  UnassignedInfo,
  Vehicle,
  VehicleCheck,
} from './types'

// ---------------------------------------------------------------------------
// Pipeline (the order you would explain it in an interview):
//
//   Road network -> Graph -> Dijkstra (distance matrix)
//     -> Delivery assignment (capacity-aware cheapest insertion, with a decision trace)
//     -> Route optimization (2-opt)
//     -> Metrics -> Baseline vs optimized comparison
//
// Everything here is plain TypeScript with no UI imports.
// ---------------------------------------------------------------------------

/** Time spent at each stop handing over the parcel. */
export const SERVICE_MINUTES_PER_STOP = 6

/** Average driving speed by road class, used only for time estimates. */
export const SPEED_KPH = { arterial: 38, street: 26 } as const

export type { OptimizationStage } from './types'

const EPS = 1e-9

// ===========================================================================
// 1. SHORTEST-PATH DISTANCE MATRIX (Dijkstra, run once per stop)
// ===========================================================================

/**
 * Holds one Dijkstra result per "interesting" node (depot + every delivery
 * node). After this, "how far is stop A from stop B?" is a map lookup and
 * "which roads do I drive?" is a walk over the stored `prev` pointers.
 */
export class DistanceMatrix {
  private trees = new Map<string, ShortestPathTree>()

  constructor(
    readonly graph: RoadGraph,
    nodeIds: string[],
  ) {
    for (const id of new Set(nodeIds)) this.trees.set(id, dijkstraFrom(graph, id))
  }

  distance(a: string, b: string): number {
    return this.trees.get(a)?.dist.get(b) ?? Infinity
  }

  path(a: string, b: string): string[] {
    return pathTo(this.trees.get(a)!, b)
  }
}

// ===========================================================================
// 2. EVENT RECORDING
// ===========================================================================

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Collects what the engine really does, with measured timestamps. */
class Recorder {
  readonly events: EngineEvent[] = []
  private readonly t0 = clock()

  constructor(private readonly listener?: (event: EngineEvent) => void) {}

  elapsed(): number {
    return clock() - this.t0
  }

  emit(event: Omit<EngineEvent, 'seq' | 'atMs'>): EngineEvent {
    const full: EngineEvent = { seq: this.events.length, atMs: Math.round(this.elapsed() * 1000) / 1000, ...event }
    this.events.push(full)
    this.listener?.(full)
    return full
  }
}

const km = (n: number) => `${n.toFixed(1)} km`
const kg = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} kg`

// ===========================================================================
// 3. ROUTE CONSTRUCTION
// ===========================================================================

/** A vehicle and the deliveries it has been given so far (before routes are built). */
export interface Draft {
  vehicle: Vehicle
  stops: Delivery[]
  loadKg: number
}

function newDrafts(vehicles: Vehicle[]): Draft[] {
  return vehicles.map((vehicle) => ({ vehicle, stops: [], loadKg: 0 }))
}

/** Driving minutes along a node path, using each road's class speed. */
function travelMinutes(graph: RoadGraph, nodePath: string[]): number {
  let minutes = 0
  for (let i = 0; i < nodePath.length - 1; i++) {
    const edge = graph.edgeBetween(nodePath[i], nodePath[i + 1])!
    minutes += (edge.distanceKm / SPEED_KPH[edge.kind]) * 60
  }
  return minutes
}

/**
 * Turn "vehicle + ordered stops" into a full route:
 *   depot -> stop 1 -> stop 2 -> ... -> stop N -> depot
 * Each leg is the Dijkstra shortest path between consecutive stops.
 * Every stop must be reachable from the depot (the pipeline guarantees this).
 */
export function serviceMinutesFor(d: Delivery): number {
  return typeof d.serviceMinutes === 'number' && Number.isFinite(d.serviceMinutes) && d.serviceMinutes >= 0 ? d.serviceMinutes : SERVICE_MINUTES_PER_STOP
}

const startOf = (d: Draft, depotId: string) => d.vehicle.startNodeId ?? depotId

export function buildRoute(draft: Draft, depotId: string, matrix: DistanceMatrix): RoutePlan {
  const startId = startOf(draft, depotId)
  const waypoints = [startId, ...draft.stops.map((s) => s.nodeId), depotId]
  const legs: Leg[] = []
  const nodePath: string[] = []

  for (let i = 0; i < waypoints.length - 1; i++) {
    const from = waypoints[i]
    const to = waypoints[i + 1]
    const path = matrix.path(from, to)
    legs.push({
      fromNodeId: from,
      toNodeId: to,
      nodePath: path,
      distanceKm: matrix.distance(from, to),
      durationMin: travelMinutes(matrix.graph, path),
    })
    // Legs share their end/start node, so skip the first node of every leg after the first.
    nodePath.push(...(i === 0 ? path : path.slice(1)))
  }

  const distanceKm = legs.reduce((sum, l) => sum + l.distanceKm, 0)
  const driving = legs.reduce((sum, l) => sum + l.durationMin, 0)

  return {
    vehicleId: draft.vehicle.id,
    startNodeId: startId,
    stopIds: draft.stops.map((s) => s.id),
    legs,
    nodePath,
    distanceKm,
    durationMin: driving + draft.stops.reduce((sum, st) => sum + serviceMinutesFor(st), 0),
    loadKg: draft.loadKg,
    capacityKg: draft.vehicle.capacityKg,
    utilization: draft.vehicle.capacityKg > 0 ? draft.loadKg / draft.vehicle.capacityKg : 0,
  }
}

function summarize(routes: RoutePlan[], unassigned: number): PlanMetrics {
  const totalDistanceKm = routes.reduce((s, r) => s + r.distanceKm, 0)
  const totalDurationMin = routes.reduce((s, r) => s + r.durationMin, 0)
  const assigned = routes.reduce((s, r) => s + r.stopIds.length, 0)
  const load = routes.reduce((s, r) => s + r.loadKg, 0)
  const capacity = routes.reduce((s, r) => s + r.capacityKg, 0)
  return {
    totalDistanceKm,
    totalDurationMin,
    vehiclesUsed: routes.length,
    deliveriesAssigned: assigned,
    deliveriesUnassigned: unassigned,
    avgStopsPerVehicle: routes.length ? assigned / routes.length : 0,
    capacityUtilization: capacity > 0 ? load / capacity : 0,
    kmPerDelivery: assigned > 0 ? totalDistanceKm / assigned : 0,
  }
}

function assemblePlan(
  strategy: Plan['strategy'],
  drafts: Draft[],
  unassigned: UnassignedInfo[],
  depotId: string,
  matrix: DistanceMatrix,
): Plan {
  // Vehicles with no deliveries are simply not dispatched.
  const routes = drafts.filter((d) => d.stops.length > 0).map((d) => buildRoute(d, depotId, matrix))
  return {
    strategy,
    routes,
    unassignedIds: unassigned.map((u) => u.deliveryId),
    unassigned,
    servedIds: routes.flatMap((r) => r.stopIds),
    capacityFeasible: routes.every((r) => r.loadKg <= r.capacityKg + EPS),
    metrics: summarize(routes, unassigned.length),
  }
}

// ===========================================================================
// 4. CAPACITY CHECKING AND UNASSIGNED REASONS
// ===========================================================================

const remainingKg = (d: Draft) => d.vehicle.capacityKg - d.loadKg
const isAvailable = (d: Draft) => d.vehicle.available !== false
const fits = (d: Draft, delivery: Delivery) => isAvailable(d) && delivery.weightKg <= remainingKg(d) + EPS

function checkVehicle(d: Draft, delivery: Delivery): VehicleCheck {
  return {
    vehicleId: d.vehicle.id,
    capacityKg: d.vehicle.capacityKg,
    loadKg: d.loadKg,
    remainingKg: remainingKg(d),
    fits: fits(d, delivery),
    ...(isAvailable(d) ? {} : { unavailable: true }),
  }
}

const roomSummary = (checks: VehicleCheck[]) => checks.map((c) => `${c.vehicleId} ${kg(Math.max(0, c.remainingKg))}`).join(', ')

/** Reason for a delivery that no vehicle could take in the optimized assignment. */
function reasonOptimized(delivery: Delivery, drafts: Draft[], unreachableFromVehicles = false): UnassignedInfo {
  const checks = drafts.map((d) => checkVehicle(d, delivery))
  const base = { deliveryId: delivery.id, weightKg: delivery.weightKg, checks }
  if (checks.length === 0) {
    return { ...base, code: 'no-vehicles', message: `${delivery.id}: there are no vehicles to carry it.` }
  }
  const available = drafts.filter(isAvailable)
  const down = drafts.filter((d) => !isAvailable(d))
  const downText = down.map((d) => `${d.vehicle.id}${d.vehicle.unavailableReason ? ` (${d.vehicle.unavailableReason})` : ''}`).join(', ')
  if (available.length === 0) {
    return { ...base, code: 'vehicle-unavailable', message: `${delivery.id}: every vehicle is unavailable (${downText}), so nothing can carry it.` }
  }
  const largest = Math.max(...available.map((d) => d.vehicle.capacityKg))
  if (delivery.weightKg > largest + EPS) {
    const onlyDown = down.filter((d) => d.vehicle.capacityKg + EPS >= delivery.weightKg)
    if (onlyDown.length > 0) {
      return {
        ...base,
        code: 'vehicle-unavailable',
        message: `${delivery.id} weighs ${kg(delivery.weightKg)}. Only unavailable vehicle(s) could carry it: ${onlyDown.map((d) => d.vehicle.id).join(', ')}. The largest available vehicle holds ${kg(largest)}.`,
      }
    }
    return {
      ...base,
      code: 'exceeds-all-capacities',
      message: `${delivery.id} weighs ${kg(delivery.weightKg)}, more than the largest vehicle capacity (${kg(largest)}). No assignment can carry it.`,
    }
  }
  if (unreachableFromVehicles) {
    return { ...base, code: 'unreachable', message: `${delivery.id}: vehicles with enough room cannot reach it from where they start on this road network.` }
  }
  const downNote = down.length ? ` ${down.length} vehicle${down.length === 1 ? ' was' : 's were'} unavailable and not considered: ${downText}.` : ''
  return {
    ...base,
    code: 'insufficient-remaining-capacity',
    message: `${delivery.id} needs ${kg(delivery.weightKg)} but when it was considered the room left was ${roomSummary(checks.filter((c) => !c.unavailable))}. Earlier (higher-priority or heavier) deliveries had already filled the fleet.${downNote}`,
  }
}

// ===========================================================================
// 5. BASELINE: first-come, first-served dispatch (what we compare against)
// ===========================================================================
//
//  - Deliveries are taken in the order they were received.
//  - Vehicles are filled in fleet order: stay on the current vehicle until the
//    next parcel no longer fits, then move on to the next vehicle. It never
//    goes back to an earlier vehicle.
//  - Each driver visits their stops in the order received (no re-sequencing).
//
// The legs between stops still use Dijkstra, so the baseline is not a straw
// man: it drives real shortest paths, it just plans badly.

export function planBaseline(
  open: Delivery[],
  vehicles: Vehicle[],
  depotId: string,
  matrix: DistanceMatrix,
  extraUnassigned: UnassignedInfo[] = [],
): Plan {
  const drafts = newDrafts(vehicles)
  const unassigned: UnassignedInfo[] = []
  let current = 0

  for (const delivery of open) {
    let idx = current
    while (idx < drafts.length && !fits(drafts[idx], delivery)) idx++
    if (idx >= drafts.length) {
      const base = reasonOptimized(delivery, drafts)
      // Distinguish "nobody has room" from "an earlier vehicle had room but the baseline never goes back".
      const earlierHadRoom = base.code === 'insufficient-remaining-capacity' && drafts.slice(0, current).some((d) => fits(d, delivery))
      unassigned.push(
        earlierHadRoom
          ? {
              ...base,
              code: 'baseline-forward-only',
              message: `${delivery.id} needs ${kg(delivery.weightKg)}. The baseline only moves forward through the fleet and never returns to an earlier vehicle, although room was left on: ${roomSummary(base.checks.filter((c) => c.fits))}.`,
            }
          : {
              ...base,
              message: base.message.replace(/ Earlier \(higher-priority or heavier\) deliveries had already filled the fleet\./, ' Vehicles ahead of it in the fleet order were already full.'),
            },
      )
      continue
    }
    current = idx
    drafts[idx].stops.push(delivery)
    drafts[idx].loadKg += delivery.weightKg
  }

  return assemblePlan('baseline', drafts, [...unassigned, ...extraUnassigned], depotId, matrix)
}

// ===========================================================================
// 6. DELIVERY ASSIGNMENT: capacity-aware cheapest insertion
// ===========================================================================
//
//  1. Sort deliveries: high priority first, then heaviest first, so urgent and
//     bulky parcels claim capacity before the small ones.
//  2. For each delivery, look at every vehicle that still has room for it
//     (capacity check) and every position in that vehicle's current route.
//  3. Pick the vehicle and position that add the LEAST extra distance:
//        extra = d(prev, new) + d(new, next) - d(prev, next)
//  4. If two options cost the same, prefer the vehicle with more room left.
//  5. If no vehicle has room, the delivery stays unassigned, with a reason.
//
// Every decision is recorded in an AssignmentTrace.

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const

function sortForAssignment(open: Delivery[]): Delivery[] {
  return [...open].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.weightKg - a.weightKg)
}

function bestInsertion(stops: Delivery[], candidate: Delivery, startId: string, depotId: string, matrix: DistanceMatrix): { cost: number; index: number } {
  const seq = [startId, ...stops.map((s) => s.nodeId), depotId]
  let best = { cost: Infinity, index: 0 }
  // Insert between seq[i] and seq[i + 1]; index i in `stops` is the new stop's position.
  for (let i = 0; i < seq.length - 1; i++) {
    const cost =
      matrix.distance(seq[i], candidate.nodeId) + matrix.distance(candidate.nodeId, seq[i + 1]) - matrix.distance(seq[i], seq[i + 1])
    if (cost < best.cost - EPS) best = { cost, index: i }
  }
  return best
}

export function assignDeliveries(
  open: Delivery[],
  vehicles: Vehicle[],
  depotId: string,
  matrix: DistanceMatrix,
  rec?: Recorder,
): { drafts: Draft[]; unassigned: UnassignedInfo[]; trace: AssignmentTrace[] } {
  const drafts = newDrafts(vehicles)
  const unassigned: UnassignedInfo[] = []
  const trace: AssignmentTrace[] = []
  const TIE = 1e-6

  sortForAssignment(open).forEach((delivery, orderIndex) => {
    const candidates: CandidateCheck[] = []
    let choice: { draft: Draft; cost: number; index: number } | null = null
    let sawUnreachable = false

    for (const draft of drafts) {
      const check = checkVehicle(draft, delivery)
      if (!check.fits) {
        // Either the vehicle is out of service, or it lacks the capacity.
        candidates.push({ ...check, insertionIndex: null, extraKm: null, remainingAfterKg: null, outcome: check.unavailable ? 'rejected-unavailable' : 'rejected-capacity' })
        continue
      }
      const { cost, index } = bestInsertion(draft.stops, delivery, startOf(draft, depotId), depotId, matrix)
      if (!Number.isFinite(cost)) {
        sawUnreachable = true
        candidates.push({ ...check, insertionIndex: null, extraKm: null, remainingAfterKg: null, outcome: 'rejected-unreachable' })
        continue
      }
      candidates.push({ ...check, insertionIndex: index, extraKm: cost, remainingAfterKg: remainingKg(draft) - delivery.weightKg, outcome: 'rejected-costlier' })
      const better = !choice || cost < choice.cost - TIE || (Math.abs(cost - choice.cost) <= TIE && remainingKg(draft) > remainingKg(choice.draft))
      if (better) choice = { draft, cost, index }
    }

    const order = orderIndex + 1
    if (!choice) {
      const info = reasonOptimized(delivery, drafts, sawUnreachable)
      unassigned.push(info)
      trace.push({
        order,
        deliveryId: delivery.id,
        weightKg: delivery.weightKg,
        priority: delivery.priority,
        candidates,
        chosenVehicleId: null,
        chosenIndex: null,
        extraKm: null,
        tieBreakerApplied: false,
        reason: info.message,
      })
      rec?.emit({ kind: 'unassigned', stage: 'assign', deliveryId: delivery.id, message: info.message, data: { weightKg: delivery.weightKg, code: info.code } })
      return
    }

    const chosen = choice as { draft: Draft; cost: number; index: number }
    const chosenId = chosen.draft.vehicle.id
    const chosenCandidate = candidates.find((c) => c.vehicleId === chosenId)!
    chosenCandidate.outcome = 'chosen'
    const fitting = candidates.filter((c) => c.extraKm !== null)
    const tiedWith = fitting.filter((c) => c.vehicleId !== chosenId && Math.abs((c.extraKm ?? Infinity) - chosen.cost) <= TIE)
    const tieBreakerApplied = tiedWith.length > 0
    const others = fitting.filter((c) => c.vehicleId !== chosenId).sort((a, b) => (a.extraKm ?? Infinity) - (b.extraKm ?? Infinity))

    let reason: string
    if (fitting.length === 1) {
      reason = `Only ${chosenId} could take it (${kg(remainingKg(chosen.draft))} left before, ${kg(delivery.weightKg)} needed, ${kg(chosenCandidate.remainingAfterKg ?? 0)} left after). Insertion adds ${km(chosen.cost)}.`
    } else if (tieBreakerApplied) {
      reason = `${chosenId} and ${tiedWith.map((c) => c.vehicleId).join(', ')} tied at +${km(chosen.cost)}. Tie-break: ${chosenId} had the most room left (${kg(remainingKg(chosen.draft))} before the delivery).`
    } else {
      reason = `Lowest added distance: +${km(chosen.cost)} on ${chosenId}, against +${km(others[0].extraKm ?? 0)} on ${others[0].vehicleId} (${fitting.length} of ${candidates.length} vehicles could take it).`
    }
    const rejected = candidates.filter((c) => c.outcome !== 'chosen' && c.outcome !== 'rejected-costlier')
    if (rejected.length > 0) {
      reason += ` Skipped: ${rejected.map((c) => `${c.vehicleId} (${c.outcome === 'rejected-unavailable' ? 'unavailable' : c.outcome === 'rejected-unreachable' ? 'cannot reach it' : 'not enough capacity'})`).join(', ')}.`
    }

    chosen.draft.stops.splice(chosen.index, 0, delivery)
    chosen.draft.loadKg += delivery.weightKg
    trace.push({
      order,
      deliveryId: delivery.id,
      weightKg: delivery.weightKg,
      priority: delivery.priority,
      candidates,
      chosenVehicleId: chosenId,
      chosenIndex: chosen.index,
      extraKm: chosen.cost,
      tieBreakerApplied,
      reason,
    })
    rec?.emit({
      kind: 'assign',
      stage: 'assign',
      deliveryId: delivery.id,
      vehicleId: chosenId,
      message: `${delivery.id} (${delivery.priority}, ${kg(delivery.weightKg)}) -> ${chosenId}. ${reason}`,
      data: { extraKm: Math.round(chosen.cost * 1000) / 1000, order, tieBreaker: tieBreakerApplied },
    })
  })

  return { drafts, unassigned, trace }
}

// ===========================================================================
// 7. ROUTE OPTIMIZATION: 2-opt
// ===========================================================================
//
// Take two road legs of the route, reverse the stops between them, and keep
// the change if the total gets shorter. Repeat until no swap helps.
// Roads are two-way, so reversing a segment only changes the two legs at its ends:
//   before: a -> b ... c -> d      after: a -> c ... b -> d

export interface TwoOptResult {
  stops: Delivery[]
  moves: TwoOptMove[]
  distanceBeforeKm: number
  distanceAfterKm: number
  passes: number
}

/** Distance of depot -> stops -> depot. */
export function routeDistanceKm(stops: Delivery[], depotId: string, matrix: DistanceMatrix, startId: string = depotId): number {
  const seq = [startId, ...stops.map((s) => s.nodeId), depotId]
  let total = 0
  for (let i = 0; i < seq.length - 1; i++) total += matrix.distance(seq[i], seq[i + 1])
  return total
}

export function twoOptTraced(
  stops: Delivery[],
  depotId: string,
  matrix: DistanceMatrix,
  vehicleId = '',
  onMove?: (move: TwoOptMove) => void,
  startId: string = depotId,
): TwoOptResult {
  const route = [...stops]
  const distanceBeforeKm = routeDistanceKm(route, depotId, matrix, startId)
  const moves: TwoOptMove[] = []
  if (route.length < 3) return { stops: route, moves, distanceBeforeKm, distanceAfterKm: distanceBeforeKm, passes: 0 }

  const nodeAt = (i: number) => (i < 0 ? startId : i >= route.length ? depotId : route[i].nodeId)

  let current = distanceBeforeKm
  let passes = 0
  let improved = true
  while (improved) {
    improved = false
    passes++
    for (let i = 0; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const a = nodeAt(i - 1)
        const b = nodeAt(i)
        const c = nodeAt(j)
        const d = nodeAt(j + 1)
        const delta = matrix.distance(a, c) + matrix.distance(b, d) - matrix.distance(a, b) - matrix.distance(c, d)
        if (delta < -EPS) {
          const segment = route.slice(i, j + 1)
          const reversed = [...segment].reverse()
          route.splice(i, reversed.length, ...reversed)
          current += delta
          improved = true
          const move: TwoOptMove = {
            vehicleId,
            moveNumber: moves.length + 1,
            pass: passes,
            fromPosition: i + 1,
            toPosition: j + 1,
            reversedStopIds: segment.map((s) => s.id),
            deltaKm: delta,
            routeKmAfter: current,
          }
          moves.push(move)
          onMove?.(move)
        }
      }
    }
  }
  // Recompute rather than trusting the running sum, so the reported figure is exact.
  return { stops: route, moves, distanceBeforeKm, distanceAfterKm: routeDistanceKm(route, depotId, matrix, startId), passes }
}

/** Improve one route's stop order. See `twoOptTraced` for a version that records each move. */
export function twoOpt(stops: Delivery[], depotId: string, matrix: DistanceMatrix, startId: string = depotId): Delivery[] {
  return twoOptTraced(stops, depotId, matrix, '', undefined, startId).stops
}

// ===========================================================================
// 8. BASELINE VS OPTIMIZED COMPARISON
// ===========================================================================
//
// Distance saved is only a fair claim when both plans deliver the same parcels.
// If they do not, the raw difference is still reported, but the percentage is
// withheld and the difference in workload is spelled out.

export function compare(baseline: Plan, optimized: Plan, initial?: Plan): Comparison {
  const bm = baseline.metrics
  const om = optimized.metrics
  const savedKm = bm.totalDistanceKm - om.totalDistanceKm
  const baseServed = new Set(baseline.servedIds)
  const optServed = new Set(optimized.servedIds)
  const onlyBaselineServed = baseline.servedIds.filter((id) => !optServed.has(id))
  const onlyOptimizedServed = optimized.servedIds.filter((id) => !baseServed.has(id))
  const sameWorkload = onlyBaselineServed.length === 0 && onlyOptimizedServed.length === 0
  const valid = sameWorkload && baseline.capacityFeasible && optimized.capacityFeasible

  const notes: string[] = []
  if (!sameWorkload) {
    notes.push(
      `The plans do not serve the same deliveries (baseline ${bm.deliveriesAssigned}, optimized ${om.deliveriesAssigned}). Distance is not a like-for-like comparison, so no percentage saving is reported.`,
    )
    if (onlyOptimizedServed.length) notes.push(`Only the optimized plan serves: ${onlyOptimizedServed.join(', ')}.`)
    if (onlyBaselineServed.length) notes.push(`Only the baseline serves: ${onlyBaselineServed.join(', ')}.`)
  }
  if (!baseline.capacityFeasible) notes.push('The baseline plan exceeds a vehicle capacity.')
  if (!optimized.capacityFeasible) notes.push('The optimized plan exceeds a vehicle capacity.')

  let reductionPct: number | null = null
  if (valid) {
    if (bm.totalDistanceKm > 0) reductionPct = (savedKm / bm.totalDistanceKm) * 100
    else notes.push('Baseline distance is zero, so a percentage cannot be calculated.')
  }
  const direction: Comparison['direction'] = Math.abs(savedKm) < 1e-6 ? 'equal' : savedKm > 0 ? 'shorter' : 'longer'
  if (valid && direction === 'longer') notes.push('The optimized plan is longer than the baseline for the same deliveries.')

  const initialKm = (initial ?? optimized).metrics.totalDistanceKm
  return {
    savedKm,
    reductionPct,
    vehiclesSaved: bm.vehiclesUsed - om.vehiclesUsed,
    valid,
    direction,
    baselineServed: bm.deliveriesAssigned,
    optimizedServed: om.deliveriesAssigned,
    baselineUnassigned: bm.deliveriesUnassigned,
    optimizedUnassigned: om.deliveriesUnassigned,
    onlyBaselineServed,
    onlyOptimizedServed,
    baselineFeasible: baseline.capacityFeasible,
    optimizedFeasible: optimized.capacityFeasible,
    baselineKmPerDelivery: bm.deliveriesAssigned > 0 ? bm.totalDistanceKm / bm.deliveriesAssigned : null,
    optimizedKmPerDelivery: om.deliveriesAssigned > 0 ? om.totalDistanceKm / om.deliveriesAssigned : null,
    initialKm,
    twoOptSavedKm: initialKm - om.totalDistanceKm,
    notes,
  }
}

// ===========================================================================
// 9. VALIDATION
// ===========================================================================

/** Thrown for input that cannot be planned at all. `issues` lists every problem found. */
export class OptimizationError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.join(' '))
    this.name = 'OptimizationError'
  }
}

const isPositiveFinite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/**
 * Problems that make a plan impossible or meaningless. A stop that is merely
 * unreachable is NOT listed here: it is reported as unassigned instead.
 */
export function validateRequest(request: PlanRequest): string[] {
  const issues: string[] = []
  const nodeIds = new Set(request.network.nodes.map((n) => n.id))
  if (!nodeIds.has(request.depotId)) issues.push('Depot is not part of the road network.')
  if (request.vehicles.length === 0) issues.push('Add at least one vehicle.')

  const seenDeliveries = new Set<string>()
  for (const d of request.deliveries) {
    if (seenDeliveries.has(d.id)) issues.push(`${d.id}: duplicate delivery id.`)
    seenDeliveries.add(d.id)
    if (!nodeIds.has(d.nodeId)) issues.push(`${d.id}: destination is not on the road network.`)
    if (!isPositiveFinite(d.weightKg)) issues.push(`${d.id}: weight must be a finite number greater than zero.`)
  }
  for (const d of request.deliveries) {
    if (d.serviceMinutes !== undefined && !(typeof d.serviceMinutes === 'number' && Number.isFinite(d.serviceMinutes) && d.serviceMinutes >= 0)) {
      issues.push(`${d.id}: service minutes must be a finite number, zero or more.`)
    }
  }
  const seenVehicles = new Set<string>()
  for (const v of request.vehicles) {
    if (v.startNodeId !== undefined && !nodeIds.has(v.startNodeId)) issues.push(`${v.id}: start position is not on the road network.`)
    if (seenVehicles.has(v.id)) issues.push(`${v.id}: duplicate vehicle id.`)
    seenVehicles.add(v.id)
    if (!isPositiveFinite(v.capacityKg)) issues.push(`${v.id}: capacity must be a finite number greater than zero.`)
  }
  return issues
}

// ===========================================================================
// 10. SCORING AN EXPLICIT ASSIGNMENT
// ===========================================================================

export interface AssignmentInput {
  vehicleId: string
  /** Delivery ids in visiting order. */
  stopIds: string[]
}

/**
 * Build a Plan from assignments that were decided elsewhere (for example "the routes as they
 * were before a breakdown") so its distance and duration are measured by the same engine, from
 * each vehicle's start node. Nothing is optimized or reordered. Capacity is NOT enforced here:
 * an over-full vehicle is reported through `capacityFeasible`.
 *
 * Completed or unknown deliveries are skipped. Stops that are unreachable from the vehicle, or
 * assigned to an unavailable vehicle, are reported as unassigned with a reason.
 */
export function evaluateAssignments(request: PlanRequest, assignments: AssignmentInput[], strategy: Plan['strategy'] = 'previous'): Plan {
  const issues = validateRequest(request)
  if (issues.length) throw new OptimizationError(issues)
  const graph = new RoadGraph(request.network)
  const open = request.deliveries.filter((d) => !d.completed)
  const byId = new Map(open.map((d) => [d.id, d]))
  const startNodes = request.vehicles.flatMap((v) => (v.startNodeId ? [v.startNodeId] : []))
  const matrix = new DistanceMatrix(graph, [request.depotId, ...open.map((d) => d.nodeId), ...startNodes])
  const drafts = newDrafts(request.vehicles)
  const unassigned: UnassignedInfo[] = []
  const placed = new Set<string>()

  for (const a of assignments) {
    const draft = drafts.find((d) => d.vehicle.id === a.vehicleId)
    if (!draft) throw new OptimizationError([`Assignment refers to an unknown vehicle: ${a.vehicleId}.`])
    for (const id of a.stopIds) {
      const d = byId.get(id)
      if (!d || placed.has(id)) continue
      placed.add(id)
      const base = { deliveryId: d.id, weightKg: d.weightKg, checks: [checkVehicle(draft, d)] }
      if (!isAvailable(draft)) {
        unassigned.push({ ...base, code: 'vehicle-unavailable', message: `${d.id} was on ${draft.vehicle.id}, which is unavailable${draft.vehicle.unavailableReason ? ` (${draft.vehicle.unavailableReason})` : ''}.` })
      } else if (!Number.isFinite(matrix.distance(startOf(draft, request.depotId), d.nodeId))) {
        unassigned.push({ ...base, code: 'unreachable', message: `${d.id} cannot be reached by ${draft.vehicle.id} from where it starts.` })
      } else {
        draft.stops.push(d)
        draft.loadKg += d.weightKg
      }
    }
  }
  for (const d of open) {
    if (!placed.has(d.id)) unassigned.push({ deliveryId: d.id, weightKg: d.weightKg, code: 'not-in-plan', message: `${d.id} is not part of this plan.`, checks: [] })
  }
  return assemblePlan(strategy, drafts, unassigned, request.depotId, matrix)
}

// ===========================================================================
// ENTRY POINT
// ===========================================================================

/**
 * Plan the day.
 *
 * `onStage` and `onEvent` are called synchronously as the engine really reaches
 * each stage or makes each decision. The same events are returned in
 * `result.events`, with measured timings.
 *
 * Throws OptimizationError for invalid input. Stops that cannot be reached
 * from the depot do not throw: they are reported as unassigned in both plans.
 */
export function optimize(
  request: PlanRequest,
  onStage?: (stage: OptimizationStage) => void,
  onEvent?: (event: EngineEvent) => void,
): OptimizationResult {
  const rec = new Recorder(onEvent)
  const stageStart = new Map<OptimizationStage, number>()
  const begin = (stage: OptimizationStage, message: string) => {
    stageStart.set(stage, rec.elapsed())
    onStage?.(stage)
    rec.emit({ kind: 'stage-start', stage, message })
  }
  const end = (stage: OptimizationStage, message: string, data?: EngineEvent['data']) => {
    const ms = Math.round((rec.elapsed() - (stageStart.get(stage) ?? 0)) * 1000) / 1000
    rec.emit({ kind: 'stage-end', stage, message, data: { durationMs: ms, ...data } })
  }
  const warnings: string[] = []
  const warn = (stage: OptimizationStage, message: string) => {
    warnings.push(message)
    rec.emit({ kind: 'warning', stage, message })
  }

  // --- analyze ------------------------------------------------------------
  begin('analyze', 'Validating input')
  const issues = validateRequest(request)
  if (issues.length) {
    rec.emit({ kind: 'warning', stage: 'analyze', message: `Input rejected: ${issues.join(' ')}` })
    throw new OptimizationError(issues)
  }
  const graph = new RoadGraph(request.network)
  const open = request.deliveries.filter((d) => !d.completed)
  const completedCount = request.deliveries.length - open.length
  end('analyze', `Input valid: ${open.length} open deliveries, ${completedCount} already completed, ${request.vehicles.length} vehicles`, {
    open: open.length,
    completed: completedCount,
    vehicles: request.vehicles.length,
  })
  if (open.length === 0) warn('analyze', 'There are no open deliveries to plan.')

  // --- paths --------------------------------------------------------------
  begin('paths', 'Running Dijkstra from the depot and every stop')
  const startNodes = request.vehicles.flatMap((v) => (v.startNodeId ? [v.startNodeId] : []))
  const matrix = new DistanceMatrix(graph, [request.depotId, ...open.map((d) => d.nodeId), ...startNodes])
  // A vehicle whose start position is cut off from the depot's road network cannot do any work.
  const vehicles: Vehicle[] = request.vehicles.map((v) =>
    v.startNodeId && !Number.isFinite(matrix.distance(request.depotId, v.startNodeId))
      ? { ...v, available: false, unavailableReason: v.unavailableReason ?? 'its start position is not connected to the depot network' }
      : v,
  )
  const reachable: Delivery[] = []
  const unreachable: UnassignedInfo[] = []
  for (const d of open) {
    if (Number.isFinite(matrix.distance(request.depotId, d.nodeId))) {
      reachable.push(d)
      continue
    }
    const place = graph.nodes.get(d.nodeId)?.name ?? d.nodeId
    const info: UnassignedInfo = {
      deliveryId: d.id,
      weightKg: d.weightKg,
      code: 'unreachable',
      message: `${d.id}: ${place} cannot be reached from the depot on this road network (no connecting roads), so it was not assigned to any vehicle.`,
      checks: [],
    }
    unreachable.push(info)
    warn('paths', info.message)
  }
  end('paths', `Shortest paths computed for ${new Set([request.depotId, ...open.map((d) => d.nodeId)]).size} distinct locations; ${unreachable.length} unreachable`, {
    locations: new Set([request.depotId, ...open.map((d) => d.nodeId)]).size,
    unreachable: unreachable.length,
  })

  // --- assign -------------------------------------------------------------
  begin('assign', 'Building the baseline plan and assigning deliveries with cheapest insertion')
  const baseline = planBaseline(reachable, vehicles, request.depotId, matrix, unreachable)
  rec.emit({
    kind: 'summary',
    stage: 'assign',
    message: `Baseline (first-come, first-served): ${baseline.metrics.deliveriesAssigned} served, ${baseline.metrics.deliveriesUnassigned} unassigned, ${km(baseline.metrics.totalDistanceKm)}`,
    data: { baselineKm: Math.round(baseline.metrics.totalDistanceKm * 1000) / 1000, served: baseline.metrics.deliveriesAssigned },
  })
  rec.emit({ kind: 'summary', stage: 'assign', message: 'Ordering deliveries: high priority first, then heaviest first' })
  const { drafts, unassigned, trace } = assignDeliveries(reachable, vehicles, request.depotId, matrix, rec)
  const initial = assemblePlan('initial', drafts, [...unassigned, ...unreachable], request.depotId, matrix)
  end('assign', `Cheapest insertion: ${initial.metrics.deliveriesAssigned} served, ${initial.metrics.deliveriesUnassigned} unassigned, ${km(initial.metrics.totalDistanceKm)} before 2-opt`, {
    served: initial.metrics.deliveriesAssigned,
    unassigned: initial.metrics.deliveriesUnassigned,
    initialKm: Math.round(initial.metrics.totalDistanceKm * 1000) / 1000,
  })

  // --- sequence (2-opt) ---------------------------------------------------
  begin('sequence', 'Improving each route with 2-opt')
  const twoOptMoves: TwoOptMove[] = []
  const twoOptRoutes: TwoOptRouteSummary[] = []
  for (const draft of drafts) {
    if (draft.stops.length === 0) continue
    const result = twoOptTraced(draft.stops, request.depotId, matrix, draft.vehicle.id, (move) => {
      twoOptMoves.push(move)
      rec.emit({
        kind: 'two-opt-move',
        stage: 'sequence',
        vehicleId: move.vehicleId,
        message: `${move.vehicleId}: reversed stops ${move.fromPosition} to ${move.toPosition} (${move.reversedStopIds.join(', ')}), ${km(move.deltaKm)} on the route; route is now ${km(move.routeKmAfter)}`,
        data: { deltaKm: Math.round(move.deltaKm * 1000) / 1000, routeKmAfter: Math.round(move.routeKmAfter * 1000) / 1000, pass: move.pass },
      })
    }, startOf(draft, request.depotId))
    draft.stops = result.stops
    const summary: TwoOptRouteSummary = {
      vehicleId: draft.vehicle.id,
      distanceBeforeKm: result.distanceBeforeKm,
      distanceAfterKm: result.distanceAfterKm,
      moves: result.moves.length,
      passes: result.passes,
    }
    twoOptRoutes.push(summary)
    rec.emit({
      kind: 'two-opt-route',
      stage: 'sequence',
      vehicleId: draft.vehicle.id,
      message:
        draft.stops.length < 3
          ? `${draft.vehicle.id}: ${draft.stops.length} stop${draft.stops.length === 1 ? '' : 's'}, too few for 2-opt to change the order (${km(result.distanceBeforeKm)})`
          : `${draft.vehicle.id}: ${km(result.distanceBeforeKm)} -> ${km(result.distanceAfterKm)} after ${result.moves.length} accepted move${result.moves.length === 1 ? '' : 's'} in ${result.passes} pass${result.passes === 1 ? '' : 'es'}`,
      data: { beforeKm: Math.round(result.distanceBeforeKm * 1000) / 1000, afterKm: Math.round(result.distanceAfterKm * 1000) / 1000, moves: result.moves.length },
    })
  }
  const optimized = assemblePlan('optimized', drafts, [...unassigned, ...unreachable], request.depotId, matrix)
  end('sequence', `2-opt accepted ${twoOptMoves.length} move${twoOptMoves.length === 1 ? '' : 's'}: ${km(initial.metrics.totalDistanceKm)} -> ${km(optimized.metrics.totalDistanceKm)}`, {
    moves: twoOptMoves.length,
    optimizedKm: Math.round(optimized.metrics.totalDistanceKm * 1000) / 1000,
  })

  // --- ready --------------------------------------------------------------
  begin('ready', 'Comparing plans')
  const comparison = compare(baseline, optimized, initial)
  const doneEvent = rec.emit({
    kind: 'done',
    stage: 'ready',
    message: comparison.valid
      ? `Done. Same ${comparison.optimizedServed} deliveries in both plans; ${comparison.direction === 'equal' ? 'no difference in distance' : `${km(Math.abs(comparison.savedKm))} ${comparison.direction}`}.`
      : `Done. Plans serve different workloads (${comparison.baselineServed} baseline vs ${comparison.optimizedServed} optimized); distance is not directly comparable.`,
    data: { comparable: comparison.valid },
  })
  // The total is the timestamp of the final event, so the two can never disagree.
  const totalEngineMs = doneEvent.atMs

  return {
    request,
    baseline,
    initial,
    optimized,
    comparison,
    assignmentTrace: trace,
    twoOptMoves,
    twoOptRoutes,
    events: rec.events,
    warnings,
    openDeliveryCount: open.length,
    completedDeliveryCount: completedCount,
    totalEngineMs,
  }
}
