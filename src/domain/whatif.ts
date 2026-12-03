import { optimize, OptimizationError, type Delivery, type OptimizationResult, type Priority, type RoadNetwork, type Vehicle, type VehicleType } from '../engine'
import { computeRouteEta, summarizeRisk, DEFAULT_THRESHOLDS, validateThresholds, type RiskSummary, type RiskThresholds, type RouteEta } from './eta'
import { validateFleet } from './fleet'
import { parseInstant } from './time'

// ===========================================================================
// WHAT-IF DECISION LAB
// Each scenario is a COPY of the planner's inputs plus the changes the user
// made. Running it calls the real engine. Nothing is shared between scenarios
// and the planner's own data is never modified.
// ===========================================================================

export interface CostAssumptions {
  /** Cost per kilometre, per vehicle type. */
  perKmByType?: Partial<Record<VehicleType, number>>
  /** One-off cost for every vehicle that is dispatched. */
  fixedPerVehicle?: number
  /** Cost per hour of route time (driving plus service). */
  hourly?: number
  /** Cost per delivery that is estimated to arrive after its deadline. */
  perLateDelivery?: number
}

export interface DeliveryEdit {
  weightKg?: number
  priority?: Priority
  removed?: boolean
  /** An ISO 8601 deadline with offset, or null to clear one. */
  deadline?: string | null
}

export interface WhatIfScenario {
  id: string
  name: string
  vehicles: Vehicle[]
  /** Multiplies the weight of every delivery that has no explicit weight edit. 1 = unchanged. */
  demandFactor: number
  deliveryEdits: Record<string, DeliveryEdit>
  depotId: string
  costs: CostAssumptions
  startMs: number
  thresholds: RiskThresholds
  bufferMinutesPerStop: number
}

export interface WhatIfBase {
  network: RoadNetwork
  depotId: string
  deliveries: Delivery[]
  vehicles: Vehicle[]
  startMs: number
}

export function scenarioFromBase(base: WhatIfBase, id: string, name: string): WhatIfScenario {
  return structuredClone({
    id,
    name,
    vehicles: base.vehicles.map((v) => ({ id: v.id, type: v.type, capacityKg: v.capacityKg })),
    demandFactor: 1,
    deliveryEdits: {},
    depotId: base.depotId,
    costs: {},
    startMs: base.startMs,
    thresholds: DEFAULT_THRESHOLDS,
    bufferMinutesPerStop: 0,
  })
}

export function validateScenario(base: WhatIfBase, s: WhatIfScenario): string[] {
  const issues = validateFleet(s.vehicles).map((i) => i.message)
  if (s.vehicles.length === 0) issues.push('Add at least one vehicle.')
  if (!(Number.isFinite(s.demandFactor) && s.demandFactor > 0 && s.demandFactor <= 10)) issues.push('Demand factor must be above 0 and at most 10.')
  if (!base.network.nodes.some((n) => n.id === s.depotId && n.kind === 'depot')) issues.push('Choose a depot from the network.')
  if (!Number.isFinite(s.startMs)) issues.push('Start time is not valid.')
  issues.push(...validateThresholds(s.thresholds))
  if (!(Number.isFinite(s.bufferMinutesPerStop) && s.bufferMinutesPerStop >= 0)) issues.push('Buffer must be zero or more minutes.')
  for (const [id, e] of Object.entries(s.deliveryEdits)) {
    if (!base.deliveries.some((d) => d.id === id)) issues.push(`Edit refers to an unknown delivery: ${id}.`)
    if (e.weightKg !== undefined && !(Number.isFinite(e.weightKg) && e.weightKg > 0)) issues.push(`${id}: weight must be a finite number greater than zero.`)
    if (typeof e.deadline === 'string') {
      const p = parseInstant(e.deadline)
      if (!p.ok) issues.push(`${id}: deadline. ${p.reason}`)
    }
  }
  const c = s.costs
  const nonNeg = (n: number | undefined) => n === undefined || (Number.isFinite(n) && n >= 0)
  if (!nonNeg(c.fixedPerVehicle) || !nonNeg(c.hourly) || !nonNeg(c.perLateDelivery) || Object.values(c.perKmByType ?? {}).some((n) => !nonNeg(n))) issues.push('Cost assumptions must be zero or more.')
  return issues
}

/** The deliveries this scenario plans, after demand and edits. */
export function applyScenarioToDeliveries(base: WhatIfBase, s: WhatIfScenario): Delivery[] {
  const out: Delivery[] = []
  for (const original of base.deliveries) {
    const e = s.deliveryEdits[original.id]
    if (e?.removed) continue
    const d: Delivery = { ...original }
    if (!d.completed) d.weightKg = e?.weightKg ?? Math.round(original.weightKg * s.demandFactor * 10) / 10
    if (e?.priority) d.priority = e.priority
    if (e?.deadline === null) delete d.deadline
    else if (typeof e?.deadline === 'string') d.deadline = e.deadline
    out.push(d)
  }
  return out
}

export interface InputChange {
  what: string
}

export function describeChanges(base: WhatIfBase, s: WhatIfScenario): InputChange[] {
  const out: InputChange[] = []
  const count = (vs: Vehicle[], t: VehicleType) => vs.filter((v) => v.type === t).length
  const baseFleet = `${base.vehicles.length} vehicles (${count(base.vehicles, 'Van')} van, ${count(base.vehicles, 'Truck')} truck, ${base.vehicles.reduce((n, v) => n + v.capacityKg, 0)} kg)`
  const fleet = `${s.vehicles.length} vehicles (${count(s.vehicles, 'Van')} van, ${count(s.vehicles, 'Truck')} truck, ${s.vehicles.reduce((n, v) => n + v.capacityKg, 0)} kg)`
  if (baseFleet !== fleet || JSON.stringify(base.vehicles.map((v) => [v.id, v.type, v.capacityKg])) !== JSON.stringify(s.vehicles.map((v) => [v.id, v.type, v.capacityKg]))) out.push({ what: `Fleet: ${baseFleet} became ${fleet}.` })
  if (s.demandFactor !== 1) out.push({ what: `Demand: every delivery weight multiplied by ${s.demandFactor}.` })
  const edits = Object.entries(s.deliveryEdits)
  const removed = edits.filter(([, e]) => e.removed).map(([id]) => id)
  if (removed.length) out.push({ what: `Removed deliveries: ${removed.join(', ')}.` })
  for (const [id, e] of edits) {
    if (e.removed) continue
    const parts = [e.weightKg !== undefined ? `weight ${e.weightKg} kg` : '', e.priority ? `priority ${e.priority}` : '', e.deadline === null ? 'deadline cleared' : typeof e.deadline === 'string' ? 'deadline set' : ''].filter(Boolean)
    if (parts.length) out.push({ what: `${id}: ${parts.join(', ')}.` })
  }
  if (s.depotId !== base.depotId) out.push({ what: `Depot changed from ${base.depotId} to ${s.depotId}.` })
  return out
}

// ---------------------------------------------------------------------------
// Cost
//
//   cost = sum over dispatched vehicles of:
//            fixedPerVehicle
//          + perKm[vehicle type] x route distance (km)
//          + hourly x route time (hours, driving plus service)
//        + perLateDelivery x number of deliveries estimated late
//
// Only the assumptions the user filled in are used. With none, cost is
// "unavailable". These are ESTIMATES from user-supplied assumptions, not
// invoices and not market prices.
// ---------------------------------------------------------------------------

export interface CostBreakdown {
  total: number
  fixed: number
  distance: number
  time: number
  late: number
  componentsUsed: string[]
}
export type CostResult = { available: true; cost: CostBreakdown } | { available: false; reason: string }

export function computeCost(costs: CostAssumptions, result: OptimizationResult, lateCount: number): CostResult {
  const kmRates = costs.perKmByType ?? {}
  const hasKm = Object.keys(kmRates).length > 0
  const hasAny = hasKm || costs.fixedPerVehicle !== undefined || costs.hourly !== undefined || costs.perLateDelivery !== undefined
  if (!hasAny) return { available: false, reason: 'No cost assumptions are configured. Enter them to see an estimate.' }
  const routes = result.optimized.routes
  const types = new Map(result.request.vehicles.map((v) => [v.id, v.type]))
  if (hasKm) {
    const missing = [...new Set(routes.map((r) => types.get(r.vehicleId)!))].filter((t) => kmRates[t] === undefined)
    if (missing.length) return { available: false, reason: `Cost per km is missing for ${missing.join(', ')}, which this plan uses.` }
  }
  const used: string[] = []
  let fixed = 0, distance = 0, time = 0, late = 0
  if (costs.fixedPerVehicle !== undefined) { fixed = routes.length * costs.fixedPerVehicle; used.push('fixed cost per dispatched vehicle') }
  if (hasKm) { distance = routes.reduce((s, r) => s + (kmRates[types.get(r.vehicleId)!] ?? 0) * r.distanceKm, 0); used.push('cost per km by vehicle type') }
  if (costs.hourly !== undefined) { time = routes.reduce((s, r) => s + costs.hourly! * (r.durationMin / 60), 0); used.push('hourly cost') }
  if (costs.perLateDelivery !== undefined) { late = lateCount * costs.perLateDelivery; used.push('cost per late delivery') }
  return { available: true, cost: { total: fixed + distance + time + late, fixed, distance, time, late, componentsUsed: used } }
}

// ---------------------------------------------------------------------------
// Running a scenario
// ---------------------------------------------------------------------------

export interface WhatIfMetrics {
  vehiclesConfigured: number
  vehiclesUsed: number
  usedByType: Record<string, number>
  fleetCapacityKg: number
  openDeliveries: number
  totalWeightKg: number
  served: number
  unassigned: number
  servedIds: string[]
  unassignedReasons: { deliveryId: string; message: string }[]
  distanceKm: number
  drivingMin: number
  serviceMin: number
  durationMin: number
  utilization: number
  capacityFeasible: boolean
  risk: RiskSummary
  cost: CostResult
}

export type WhatIfOutcome =
  | { ok: true; scenario: WhatIfScenario; metrics: WhatIfMetrics; result: OptimizationResult; etas: RouteEta[]; changes: InputChange[]; assumptions: string[] }
  | { ok: false; scenario: WhatIfScenario; issues: string[] }

export function runWhatIf(base: WhatIfBase, scenario: WhatIfScenario): WhatIfOutcome {
  const s = structuredClone(scenario)
  const issues = validateScenario(base, s)
  if (issues.length) return { ok: false, scenario: s, issues }
  const deliveries = applyScenarioToDeliveries(structuredClone(base), s)
  let result: OptimizationResult
  try {
    result = optimize({ network: structuredClone(base.network), depotId: s.depotId, deliveries, vehicles: structuredClone(s.vehicles) })
  } catch (e) {
    if (e instanceof OptimizationError) return { ok: false, scenario: s, issues: e.issues }
    throw e
  }
  const plan = result.optimized
  const byId = new Map(deliveries.map((d) => [d.id, d]))
  const etas = plan.routes.map((r) => computeRouteEta(r, byId, { startMs: s.startMs, bufferMinutesPerStop: s.bufferMinutesPerStop, thresholds: s.thresholds }))
  const risk = summarizeRisk(etas)
  const driving = plan.routes.reduce((n, r) => n + r.legs.reduce((a, l) => a + l.durationMin, 0), 0)
  const duration = plan.routes.reduce((n, r) => n + r.durationMin, 0)
  const types = new Map(s.vehicles.map((v) => [v.id, v.type]))
  const usedByType: Record<string, number> = {}
  for (const r of plan.routes) usedByType[types.get(r.vehicleId)!] = (usedByType[types.get(r.vehicleId)!] ?? 0) + 1
  const open = deliveries.filter((d) => !d.completed)
  const metrics: WhatIfMetrics = {
    vehiclesConfigured: s.vehicles.length,
    vehiclesUsed: plan.routes.length,
    usedByType,
    fleetCapacityKg: s.vehicles.reduce((n, v) => n + v.capacityKg, 0),
    openDeliveries: open.length,
    totalWeightKg: open.reduce((n, d) => n + d.weightKg, 0),
    served: plan.metrics.deliveriesAssigned,
    unassigned: plan.metrics.deliveriesUnassigned,
    servedIds: [...plan.servedIds],
    unassignedReasons: plan.unassigned.map((u) => ({ deliveryId: u.deliveryId, message: u.message })),
    distanceKm: plan.metrics.totalDistanceKm,
    drivingMin: driving,
    serviceMin: duration - driving,
    durationMin: duration,
    utilization: plan.metrics.capacityUtilization,
    capacityFeasible: plan.capacityFeasible,
    risk,
    cost: computeCost(s.costs, result, risk.late),
  }
  const assumptions = [
    'Sample road network, schematic. No live traffic.',
    `Travel time uses road-class speeds; service time is ${base.deliveries.some((d) => d.serviceMinutes !== undefined) ? 'per delivery where set, otherwise' : ''} the engine default per stop.`,
    `Departure time ${new Date(s.startMs).toISOString()} (assumed).`,
    `Deadline risk thresholds: at risk under ${s.thresholds.atRiskMinutes} min of slack, watch under ${s.thresholds.watchMinutes} min.`,
    metrics.cost.available ? `Cost is an estimate from your assumptions: ${metrics.cost.cost.componentsUsed.join('; ')}.` : 'Cost: not configured.',
  ]
  return { ok: true, scenario: s, metrics, result, etas, changes: describeChanges(base, s), assumptions }
}

// ---------------------------------------------------------------------------
// Comparison and insights
// ---------------------------------------------------------------------------

export interface ScenarioDelta {
  scenarioId: string
  vsReferenceId: string
  distanceKm: number
  durationMin: number
  vehiclesUsed: number
  served: number
  unassigned: number
  late: number
  cost: number | null
  /** True only when both scenarios serve exactly the same deliveries and are capacity feasible. */
  likeForLike: boolean
  /** Percentage change in distance. Null unless likeForLike and the reference distance is above zero. */
  distancePct: number | null
  note: string | null
}

export function compareToReference(outcomes: WhatIfOutcome[], referenceId: string): ScenarioDelta[] {
  const ok = outcomes.filter((o): o is Extract<WhatIfOutcome, { ok: true }> => o.ok)
  const ref = ok.find((o) => o.scenario.id === referenceId)
  if (!ref) return []
  return ok
    .filter((o) => o.scenario.id !== referenceId)
    .map((o) => {
      const a = new Set(ref.metrics.servedIds)
      const same = a.size === o.metrics.servedIds.length && o.metrics.servedIds.every((id) => a.has(id))
      const likeForLike = same && ref.metrics.capacityFeasible && o.metrics.capacityFeasible
      const costDelta = ref.metrics.cost.available && o.metrics.cost.available ? o.metrics.cost.cost.total - ref.metrics.cost.cost.total : null
      return {
        scenarioId: o.scenario.id,
        vsReferenceId: referenceId,
        distanceKm: o.metrics.distanceKm - ref.metrics.distanceKm,
        durationMin: o.metrics.durationMin - ref.metrics.durationMin,
        vehiclesUsed: o.metrics.vehiclesUsed - ref.metrics.vehiclesUsed,
        served: o.metrics.served - ref.metrics.served,
        unassigned: o.metrics.unassigned - ref.metrics.unassigned,
        late: o.metrics.risk.late - ref.metrics.risk.late,
        cost: costDelta,
        likeForLike,
        distancePct: likeForLike && ref.metrics.distanceKm > 0 ? ((o.metrics.distanceKm - ref.metrics.distanceKm) / ref.metrics.distanceKm) * 100 : null,
        note: likeForLike ? null : `Serves ${o.metrics.served} deliveries against ${ref.metrics.served} in the reference, so distance and cost are not a like-for-like comparison.`,
      }
    })
}

export interface Insight {
  text: string
  /** The computed values this sentence is based on. */
  evidence: string[]
}

const fkm = (n: number) => `${n.toFixed(1)} km`
const pct = (n: number) => `${Math.round(n * 100)}%`

export function buildInsights(outcomes: WhatIfOutcome[]): Insight[] {
  const ok = outcomes.filter((o): o is Extract<WhatIfOutcome, { ok: true }> => o.ok)
  const out: Insight[] = []
  if (ok.length < 2) return out
  const name = (o: (typeof ok)[number]) => o.scenario.name
  const ev = (o: (typeof ok)[number], k: string, v: string | number) => `${name(o)}.${k} = ${v}`

  // Coverage
  const maxServed = Math.max(...ok.map((o) => o.metrics.served))
  const topCoverage = ok.filter((o) => o.metrics.served === maxServed)
  if (topCoverage.length < ok.length) {
    out.push({
      text: `${topCoverage.map(name).join(' and ')} served the most deliveries (${maxServed} of ${topCoverage[0].metrics.openDeliveries}). ${ok.filter((o) => o.metrics.served < maxServed).map((o) => `${name(o)} served ${o.metrics.served}`).join('; ')}.`,
      evidence: ok.map((o) => ev(o, 'served', o.metrics.served)),
    })
  } else {
    out.push({ text: `All scenarios served the same number of deliveries (${maxServed}).`, evidence: ok.map((o) => ev(o, 'served', o.metrics.served)) })
  }
  // Capacity shortfall
  for (const o of ok.filter((x) => x.metrics.unassigned > 0)) {
    const short = o.metrics.totalWeightKg > o.metrics.fleetCapacityKg
    out.push({
      text: `${name(o)} left ${o.metrics.unassigned} deliver${o.metrics.unassigned === 1 ? 'y' : 'ies'} unassigned. ${short ? `Total load ${Math.round(o.metrics.totalWeightKg)} kg is above fleet capacity ${Math.round(o.metrics.fleetCapacityKg)} kg: the fleet is too small.` : `Total load (${Math.round(o.metrics.totalWeightKg)} kg) is within fleet capacity (${Math.round(o.metrics.fleetCapacityKg)} kg), so the cause is how parcels fit into individual vehicles (see the reasons).`}`,
      evidence: [ev(o, 'unassigned', o.metrics.unassigned), ev(o, 'totalWeightKg', Math.round(o.metrics.totalWeightKg)), ev(o, 'fleetCapacityKg', Math.round(o.metrics.fleetCapacityKg))],
    })
  }
  // Only scenarios that serve everything compete on distance, cost and vehicles.
  const full = ok.filter((o) => o.metrics.unassigned === 0 && o.metrics.capacityFeasible)
  if (full.length === 0) {
    out.push({ text: 'No scenario serves every delivery, so none is recommended. Compare coverage first.', evidence: ok.map((o) => ev(o, 'unassigned', o.metrics.unassigned)) })
    return out
  }
  if (full.length < ok.length) out.push({ text: `Distance, vehicles and cost are only compared across scenarios that serve every delivery: ${full.map(name).join(', ')}. ${ok.filter((o) => !full.includes(o)).map(name).join(', ')} ${ok.length - full.length === 1 ? 'is' : 'are'} excluded because ${ok.length - full.length === 1 ? 'it leaves' : 'they leave'} deliveries unserved.`, evidence: ok.map((o) => ev(o, 'unassigned', o.metrics.unassigned)) })
  if (full.length >= 2) {
    const minKm = Math.min(...full.map((o) => o.metrics.distanceKm))
    const shortest = full.filter((o) => Math.abs(o.metrics.distanceKm - minKm) < 1e-6)
    out.push({ text: `Shortest total distance among full-coverage scenarios: ${shortest.map(name).join(' and ')} at ${fkm(minKm)}. ${full.filter((o) => !shortest.includes(o)).map((o) => `${name(o)} is ${fkm(o.metrics.distanceKm - minKm)} longer`).join('; ')}${full.length > shortest.length ? '.' : ''}`, evidence: full.map((o) => ev(o, 'distanceKm', o.metrics.distanceKm.toFixed(1))) })
    const minV = Math.min(...full.map((o) => o.metrics.vehiclesUsed))
    const fewest = full.filter((o) => o.metrics.vehiclesUsed === minV)
    if (fewest.length < full.length) out.push({ text: `Fewest vehicles dispatched: ${fewest.map(name).join(' and ')} (${minV}).`, evidence: full.map((o) => ev(o, 'vehiclesUsed', o.metrics.vehiclesUsed)) })
    // Does adding vehicles help?
    for (const a of full) for (const b of full) {
      if (a.metrics.vehiclesConfigured < b.metrics.vehiclesConfigured) {
        const dKm = a.metrics.distanceKm - b.metrics.distanceKm
        out.push({
          text:
            dKm > 1e-6
              ? `${name(b)} has more vehicles than ${name(a)} (${b.metrics.vehiclesConfigured} against ${a.metrics.vehiclesConfigured}) and drives ${fkm(dKm)} less, but its capacity utilization is ${pct(b.metrics.utilization)} against ${pct(a.metrics.utilization)}.`
              : `${name(b)} has more vehicles than ${name(a)} (${b.metrics.vehiclesConfigured} against ${a.metrics.vehiclesConfigured}) but does not reduce distance (${fkm(b.metrics.distanceKm)} against ${fkm(a.metrics.distanceKm)}); the extra capacity lowers utilization from ${pct(a.metrics.utilization)} to ${pct(b.metrics.utilization)}.`,
          evidence: [ev(a, 'vehiclesConfigured', a.metrics.vehiclesConfigured), ev(b, 'vehiclesConfigured', b.metrics.vehiclesConfigured), ev(a, 'distanceKm', a.metrics.distanceKm.toFixed(1)), ev(b, 'distanceKm', b.metrics.distanceKm.toFixed(1)), ev(a, 'utilization', pct(a.metrics.utilization)), ev(b, 'utilization', pct(b.metrics.utilization))],
        })
      }
    }
  }
  // Cost
  const withCost = ok.filter((o) => o.metrics.cost.available)
  if (withCost.length === ok.length) {
    const costOf = (o: (typeof ok)[number]) => (o.metrics.cost.available ? o.metrics.cost.cost.total : Infinity)
    const eligible = full.length ? full : []
    if (eligible.length) {
      const best = eligible.reduce((a, b) => (costOf(b) < costOf(a) ? b : a))
      const cheapestOverall = ok.reduce((a, b) => (costOf(b) < costOf(a) ? b : a))
      out.push({ text: `Lowest estimated cost among full-coverage scenarios: ${name(best)} at ${costOf(best).toFixed(2)} (units of your cost assumptions).`, evidence: ok.map((o) => ev(o, 'cost', costOf(o).toFixed(2))) })
      if (cheapestOverall !== best || (!full.includes(cheapestOverall) && cheapestOverall.metrics.served < maxServed)) {
        out.push({ text: `${name(cheapestOverall)} has the lowest raw cost (${costOf(cheapestOverall).toFixed(2)}) but only because it serves ${cheapestOverall.metrics.served} of ${cheapestOverall.metrics.openDeliveries} deliveries. That saving comes at the expense of coverage.`, evidence: [ev(cheapestOverall, 'served', cheapestOverall.metrics.served), ev(cheapestOverall, 'cost', costOf(cheapestOverall).toFixed(2))] })
      }
      const lateOf = (o: (typeof ok)[number]) => o.metrics.risk.late
      if (ok.some((o) => o.metrics.risk.withDeadline > 0) && lateOf(best) > Math.min(...full.map(lateOf))) out.push({ text: `${name(best)} is cheapest but has ${lateOf(best)} estimated late deliver${lateOf(best) === 1 ? 'y' : 'ies'}; another full-coverage scenario has ${Math.min(...full.map(lateOf))}. Cheaper here costs deadline performance.`, evidence: full.map((o) => ev(o, 'late', lateOf(o))) })
    }
  } else {
    out.push({ text: 'Cost is not compared: not every scenario has cost assumptions configured.', evidence: ok.map((o) => `${name(o)}.cost = ${o.metrics.cost.available ? 'available' : 'unavailable'}`) })
  }
  return out
}

export type { Priority }
