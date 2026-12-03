import { describe, expect, it } from 'vitest'
import { cityNetwork } from '../data/cityNetwork'
import { DEFAULT_DEPOT_ID, FLEET_TEMPLATES, SAMPLE_DELIVERIES } from '../data/sampleData'
import {
  DistanceMatrix,
  OptimizationError,
  RoadGraph,
  assignDeliveries,
  buildRoute,
  compare,
  dijkstraFrom,
  isConnected,
  optimize,
  pathTo,
  planBaseline,
  routeDistanceKm,
  shortestPath,
  twoOpt,
  twoOptTraced,
  validateRequest,
  type Plan,
  type PlanRequest,
} from './index'
import { delivery, lineNetwork, makeNetwork, request, twoOptFixture, vehicle } from './testUtils'

// ---------------------------------------------------------------------------
describe('Dijkstra', () => {
  it('prefers a longer chain of short roads over one long road', () => {
    const net = makeNetwork(['depot', 'a', 'b', 'c'], [
      ['depot', 'c', 10],
      ['depot', 'a', 2],
      ['a', 'b', 2],
      ['b', 'c', 2],
    ])
    const sp = shortestPath(new RoadGraph(net), 'depot', 'c')
    expect(sp.distanceKm).toBe(6)
    expect(sp.path).toEqual(['depot', 'a', 'b', 'c'])
  })

  it('returns distance 0 and a one-node path from a node to itself', () => {
    const sp = shortestPath(new RoadGraph(lineNetwork()), 'b', 'b')
    expect(sp.distanceKm).toBe(0)
    expect(sp.path).toEqual(['b'])
  })

  it('treats roads as two-way', () => {
    const g = new RoadGraph(lineNetwork())
    expect(shortestPath(g, 'd', 'depot').distanceKm).toBe(4)
  })

  it('reports unreachable nodes as Infinity with an empty path', () => {
    const net = makeNetwork(['depot', 'a', 'island'], [['depot', 'a', 1]])
    const tree = dijkstraFrom(new RoadGraph(net), 'depot')
    expect(tree.dist.has('island')).toBe(false)
    expect(pathTo(tree, 'island')).toEqual([])
    expect(shortestPath(new RoadGraph(net), 'depot', 'island').distanceKm).toBe(Infinity)
  })

  it('matches an independent Bellman-Ford on the real sample network', () => {
    const g = new RoadGraph(cityNetwork)
    const tree = dijkstraFrom(g, DEFAULT_DEPOT_ID)
    const bf = new Map(cityNetwork.nodes.map((n) => [n.id, Infinity]))
    bf.set(DEFAULT_DEPOT_ID, 0)
    for (let i = 0; i < cityNetwork.nodes.length; i++) {
      for (const e of cityNetwork.edges) {
        const a = bf.get(e.from)!
        const b = bf.get(e.to)!
        if (a + e.distanceKm < b) bf.set(e.to, a + e.distanceKm)
        if (b + e.distanceKm < a) bf.set(e.from, b + e.distanceKm)
      }
    }
    for (const [node, d] of bf) expect(tree.dist.get(node)).toBeCloseTo(d, 9)
  })
})

describe('disconnected networks', () => {
  const net = makeNetwork(['depot', 'a', 'island'], [['depot', 'a', 1]])

  it('isConnected is false when a node has no roads', () => {
    expect(isConnected(net)).toBe(false)
    expect(isConnected(lineNetwork())).toBe(true)
  })

  it('reports an unreachable stop as unassigned in both plans instead of throwing', () => {
    const result = optimize(request(net, [delivery('D1', 'a', 5), delivery('D2', 'island', 5)], [vehicle('V1', 50)]))
    for (const plan of [result.baseline, result.optimized]) {
      expect(plan.servedIds).toEqual(['D1'])
      expect(plan.unassignedIds).toEqual(['D2'])
      expect(plan.unassigned[0].code).toBe('unreachable')
      expect(plan.unassigned[0].message).toContain('ISLAND')
    }
    expect(result.warnings.some((w) => w.includes('D2'))).toBe(true)
    expect(result.comparison.valid).toBe(true) // same workload in both plans
    expect(result.comparison.optimizedUnassigned).toBe(1)
  })

  it('still produces a plan when every stop is unreachable', () => {
    const result = optimize(request(net, [delivery('D2', 'island', 5)], [vehicle('V1', 50)]))
    expect(result.optimized.routes).toEqual([])
    expect(result.optimized.unassignedIds).toEqual(['D2'])
    expect(Number.isNaN(result.comparison.savedKm)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
describe('route construction', () => {
  const net = lineNetwork()
  const matrix = new DistanceMatrix(new RoadGraph(net), ['depot', 'a', 'c'])
  const stops = [delivery('D1', 'c', 10), delivery('D2', 'a', 10)]
  const route = buildRoute({ vehicle: vehicle('V1', 100), stops, loadKg: 20 }, 'depot', matrix)

  it('starts and ends at the depot and visits stops in the given order', () => {
    expect(route.nodePath[0]).toBe('depot')
    expect(route.nodePath[route.nodePath.length - 1]).toBe('depot')
    expect(route.stopIds).toEqual(['D1', 'D2'])
    expect(route.nodePath).toEqual(['depot', 'a', 'b', 'c', 'b', 'a', 'depot'])
  })

  it('has legs whose distances add up to the route distance (3 + 2 + 1 km)', () => {
    expect(route.legs.map((l) => l.distanceKm)).toEqual([3, 2, 1])
    expect(route.distanceKm).toBe(6)
  })

  it('does not repeat the node shared by two legs when stitching the path', () => {
    expect(route.nodePath.filter((n) => n === 'c')).toHaveLength(1)
  })

  it('reports load and utilization against capacity', () => {
    expect(route.loadKg).toBe(20)
    expect(route.utilization).toBeCloseTo(0.2, 9)
  })

  it('builds an empty out-and-back route of 0 km for a vehicle with no stops', () => {
    const empty = buildRoute({ vehicle: vehicle('V1', 100), stops: [], loadKg: 0 }, 'depot', matrix)
    expect(empty.distanceKm).toBe(0)
    expect(empty.nodePath).toEqual(['depot'])
  })
})

// ---------------------------------------------------------------------------
describe('2-opt', () => {
  const net = lineNetwork()
  const matrix = new DistanceMatrix(new RoadGraph(net), ['depot', 'a', 'b', 'c', 'd'])
  // Visiting order b, d, a, c zig-zags along the line.
  const messy = [delivery('B', 'b', 1), delivery('D', 'd', 1), delivery('A', 'a', 1), delivery('C', 'c', 1)]

  it('shortens a zig-zag route and never makes it longer', () => {
    const before = routeDistanceKm(messy, 'depot', matrix)
    const after = routeDistanceKm(twoOpt(messy, 'depot', matrix), 'depot', matrix)
    expect(after).toBeLessThan(before)
    expect(after).toBeCloseTo(8, 9) // out to d and back is the best possible: 4 + 4
  })

  it('does not change the set of stops', () => {
    expect(twoOpt(messy, 'depot', matrix).map((s) => s.id).sort()).toEqual(['A', 'B', 'C', 'D'])
  })

  it('records every accepted move, and the deltas add up to the real change', () => {
    const r = twoOptTraced(messy, 'depot', matrix, 'V1')
    expect(r.moves.length).toBeGreaterThan(0)
    for (const m of r.moves) {
      expect(m.deltaKm).toBeLessThan(0)
      expect(m.vehicleId).toBe('V1')
    }
    const sum = r.moves.reduce((s, m) => s + m.deltaKm, 0)
    expect(r.distanceBeforeKm + sum).toBeCloseTo(r.distanceAfterKm, 9)
    expect(r.moves[r.moves.length - 1].routeKmAfter).toBeCloseTo(r.distanceAfterKm, 9)
    expect(r.distanceBeforeKm).toBeCloseTo(routeDistanceKm(messy, 'depot', matrix), 9)
  })

  it('makes no move on an already optimal route', () => {
    const good = [delivery('A', 'a', 1), delivery('B', 'b', 1), delivery('C', 'c', 1)]
    const r = twoOptTraced(good, 'depot', matrix)
    expect(r.moves).toEqual([])
    expect(r.stops.map((s) => s.id)).toEqual(['A', 'B', 'C'])
  })

  it('leaves routes with fewer than 3 stops untouched', () => {
    const two = [delivery('B', 'b', 1), delivery('A', 'a', 1)]
    expect(twoOpt(two, 'depot', matrix).map((s) => s.id)).toEqual(['B', 'A'])
    expect(twoOptTraced([], 'depot', matrix).distanceBeforeKm).toBe(0)
  })

  it('does not mutate its input', () => {
    const copy = messy.map((m) => m.id)
    twoOpt(messy, 'depot', matrix)
    expect(messy.map((m) => m.id)).toEqual(copy)
  })
})

// ---------------------------------------------------------------------------
describe('capacity-aware assignment', () => {
  const net = lineNetwork()
  const nodes = ['depot', 'a', 'b', 'c', 'd']
  const mk = (ds: ReturnType<typeof delivery>[]) => new DistanceMatrix(new RoadGraph(net), [...nodes, ...ds.map((d) => d.nodeId)])

  it('never loads a vehicle beyond its capacity', () => {
    const ds = [delivery('D1', 'a', 60), delivery('D2', 'b', 50), delivery('D3', 'c', 40), delivery('D4', 'd', 30)]
    const { drafts } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 100)], 'depot', mk(ds))
    for (const d of drafts) expect(d.loadKg).toBeLessThanOrEqual(d.vehicle.capacityKg)
    expect(drafts.reduce((s, d) => s + d.stops.length, 0)).toBe(4)
  })

  it('accepts a delivery that exactly fills the vehicle', () => {
    const ds = [delivery('D1', 'a', 100)]
    const { drafts, unassigned } = assignDeliveries(ds, [vehicle('V1', 100)], 'depot', mk(ds))
    expect(unassigned).toEqual([])
    expect(drafts[0].loadKg).toBe(100)
  })

  it('assigns high priority before low priority when capacity is short', () => {
    const ds = [delivery('LOW', 'a', 80, { priority: 'low' }), delivery('HIGH', 'b', 80, { priority: 'high' })]
    const { drafts, unassigned } = assignDeliveries(ds, [vehicle('V1', 100)], 'depot', mk(ds))
    expect(drafts[0].stops.map((s) => s.id)).toEqual(['HIGH'])
    expect(unassigned.map((u) => u.deliveryId)).toEqual(['LOW'])
  })

  it('records a decision trace for every delivery, with the capacity checks made', () => {
    const ds = [delivery('D1', 'a', 60), delivery('D2', 'b', 60)]
    const { trace } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 100)], 'depot', mk(ds))
    expect(trace).toHaveLength(2)
    expect(trace.map((t) => t.order)).toEqual([1, 2])
    // After D1 takes 60 kg of V1 (or V2), only 40 kg is left there, so D2 (60 kg) must go to the other vehicle.
    const [first, second] = trace
    expect(second.chosenVehicleId).not.toBe(first.chosenVehicleId)
    const rejected = second.candidates.find((c) => c.vehicleId === first.chosenVehicleId)!
    expect(rejected.fits).toBe(false)
    expect(rejected.remainingKg).toBe(40)
    expect(rejected.extraKm).toBeNull()
    expect(second.reason).toContain('Only')
    expect(second.reason).toContain(second.chosenVehicleId!)
  })

  it('picks the vehicle that adds the least distance', () => {
    // V1 already goes to d (far). Adding c costs 0 extra on V1's out-and-back, but 6 km on an empty V2.
    const ds = [delivery('FAR', 'd', 10, { priority: 'high' }), delivery('NEAR', 'c', 10)]
    const { drafts, trace } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 100)], 'depot', mk(ds))
    expect(drafts[0].stops.map((s) => s.id).sort()).toEqual(['FAR', 'NEAR'])
    expect(trace[1].extraKm).toBeCloseTo(0, 9)
  })

  it('gives an explicit reason when a delivery is heavier than every vehicle', () => {
    const ds = [delivery('HEAVY', 'a', 500)]
    const { unassigned, trace } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 200)], 'depot', mk(ds))
    expect(unassigned).toHaveLength(1)
    expect(unassigned[0].code).toBe('exceeds-all-capacities')
    expect(unassigned[0].message).toContain('500 kg')
    expect(unassigned[0].message).toContain('200 kg')
    expect(trace[0].chosenVehicleId).toBeNull()
  })

  it('gives a different reason when every vehicle is simply full', () => {
    const ds = [delivery('D1', 'a', 100, { priority: 'high' }), delivery('D2', 'b', 60)]
    const { unassigned } = assignDeliveries(ds, [vehicle('V1', 100)], 'depot', mk(ds))
    expect(unassigned[0].deliveryId).toBe('D2')
    expect(unassigned[0].code).toBe('insufficient-remaining-capacity')
    expect(unassigned[0].checks[0].remainingKg).toBe(0)
  })

  it('reports no-vehicles reason when the fleet is empty at assignment level', () => {
    const ds = [delivery('D1', 'a', 5)]
    const { unassigned } = assignDeliveries(ds, [], 'depot', mk(ds))
    expect(unassigned[0].code).toBe('no-vehicles')
  })
})

// ---------------------------------------------------------------------------
describe('baseline (first-come, first-served)', () => {
  const net = lineNetwork()
  const matrix = new DistanceMatrix(new RoadGraph(net), ['depot', 'a', 'b', 'c', 'd'])

  it('fills vehicles in order and never returns to an earlier one', () => {
    const ds = [delivery('D1', 'a', 6), delivery('D2', 'b', 6), delivery('D3', 'c', 4), delivery('D4', 'd', 4)]
    const plan = planBaseline(ds, [vehicle('V1', 10), vehicle('V2', 10)], 'depot', matrix)
    expect(plan.routes.map((r) => r.stopIds)).toEqual([['D1'], ['D2', 'D3']])
    expect(plan.unassignedIds).toEqual(['D4'])
    expect(plan.unassigned[0].code).toBe('baseline-forward-only')
    expect(plan.unassigned[0].message).toContain('V1')
  })
})

// ---------------------------------------------------------------------------
describe('invalid input', () => {
  const net = lineNetwork()
  const ok = () => request(net, [delivery('D1', 'a', 5)], [vehicle('V1', 50)])

  it('accepts a valid request', () => {
    expect(validateRequest(ok())).toEqual([])
  })

  const invalidCases: [string, PlanRequest, string][] = [
    ['negative capacity', { ...ok(), vehicles: [vehicle('V1', -5)] }, 'capacity'],
    ['zero capacity', { ...ok(), vehicles: [vehicle('V1', 0)] }, 'capacity'],
    ['NaN capacity', { ...ok(), vehicles: [vehicle('V1', NaN)] }, 'capacity'],
    ['Infinity capacity', { ...ok(), vehicles: [vehicle('V1', Infinity)] }, 'capacity'],
    ['zero weight', { ...ok(), deliveries: [delivery('D1', 'a', 0)] }, 'weight'],
    ['negative weight', { ...ok(), deliveries: [delivery('D1', 'a', -2)] }, 'weight'],
    ['NaN weight', { ...ok(), deliveries: [delivery('D1', 'a', NaN)] }, 'weight'],
    ['Infinity weight', { ...ok(), deliveries: [delivery('D1', 'a', Infinity)] }, 'weight'],
    ['unknown depot', { ...ok(), depotId: 'nowhere' }, 'Depot'],
    ['no vehicles', { ...ok(), vehicles: [] }, 'at least one vehicle'],
    ['stop off the network', { ...ok(), deliveries: [delivery('D1', 'ghost', 5)] }, 'not on the road network'],
    ['duplicate delivery id', { ...ok(), deliveries: [delivery('D1', 'a', 5), delivery('D1', 'b', 5)] }, 'duplicate delivery'],
    ['duplicate vehicle id', { ...ok(), vehicles: [vehicle('V1', 5), vehicle('V1', 9)] }, 'duplicate vehicle'],
  ]

  it.each(invalidCases)('rejects %s', (_label, req, text) => {
    const issues = validateRequest(req)
    expect(issues.some((i) => i.includes(text))).toBe(true)
    expect(() => optimize(req)).toThrow(OptimizationError)
  })

  it('lists every problem, not just the first', () => {
    const issues = validateRequest({ ...ok(), vehicles: [], deliveries: [delivery('D1', 'a', -1)] })
    expect(issues.length).toBeGreaterThanOrEqual(2)
  })

  it('exposes the issue list on the thrown error', () => {
    try {
      optimize({ ...ok(), vehicles: [] })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(OptimizationError)
      expect((e as OptimizationError).issues).toHaveLength(1)
    }
  })
})

// ---------------------------------------------------------------------------
describe('empty datasets', () => {
  const net = lineNetwork()

  it('plans nothing, without NaN, when there are no deliveries', () => {
    const r = optimize(request(net, [], [vehicle('V1', 50)]))
    expect(r.optimized.routes).toEqual([])
    expect(r.optimized.metrics.totalDistanceKm).toBe(0)
    expect(r.optimized.metrics.capacityUtilization).toBe(0)
    expect(r.comparison.reductionPct).toBeNull()
    expect(r.comparison.baselineKmPerDelivery).toBeNull()
    expect(r.warnings.join(' ')).toContain('no open deliveries')
    expect(Object.values(r.optimized.metrics).every((v) => Number.isFinite(v))).toBe(true)
  })

  it('does not plan deliveries that are already completed', () => {
    const r = optimize(request(net, [delivery('D1', 'a', 5, { completed: true })], [vehicle('V1', 50)]))
    expect(r.openDeliveryCount).toBe(0)
    expect(r.completedDeliveryCount).toBe(1)
    expect(r.optimized.servedIds).toEqual([])
  })
})

// ---------------------------------------------------------------------------
describe('comparison and fairness', () => {
  const net = lineNetwork()
  // Baseline: V1 takes 6 kg, V2 takes 6 kg and then 4 kg, last 4 kg cannot go back to V1.
  // Optimized: heaviest first, every parcel fits somewhere.
  const ds = [delivery('D1', 'a', 6), delivery('D2', 'b', 6), delivery('D3', 'c', 4), delivery('D4', 'd', 4)]
  const fleet = [vehicle('V1', 10), vehicle('V2', 10)]

  it('flags different workloads and withholds the percentage', () => {
    const r = optimize(request(net, ds, fleet))
    expect(r.baseline.metrics.deliveriesAssigned).toBe(3)
    expect(r.optimized.metrics.deliveriesAssigned).toBe(4)
    const c = r.comparison
    expect(c.valid).toBe(false)
    expect(c.reductionPct).toBeNull()
    expect(c.onlyOptimizedServed).toEqual(['D4'])
    expect(c.onlyBaselineServed).toEqual([])
    expect(c.baselineUnassigned).toBe(1)
    expect(c.optimizedUnassigned).toBe(0)
    expect(c.notes.join(' ')).toContain('do not serve the same deliveries')
    // The raw numbers are still reported rather than hidden.
    expect(c.savedKm).toBeCloseTo(r.baseline.metrics.totalDistanceKm - r.optimized.metrics.totalDistanceKm, 9)
  })

  it('reports a valid percentage when both plans serve the same deliveries', () => {
    const r = optimize(request(net, [delivery('B', 'b', 1), delivery('D', 'd', 1), delivery('A', 'a', 1), delivery('C', 'c', 1)], [vehicle('V1', 100)]))
    const c = r.comparison
    expect(c.valid).toBe(true)
    expect(c.direction).toBe('shorter')
    expect(c.reductionPct).toBeCloseTo((c.savedKm / r.baseline.metrics.totalDistanceKm) * 100, 9)
    expect(c.reductionPct!).toBeGreaterThan(0)
    expect(c.baselineFeasible && c.optimizedFeasible).toBe(true)
  })

  it('attributes the 2-opt gain separately and consistently', () => {
    const r = optimize(request(net, [delivery('B', 'b', 1), delivery('D', 'd', 1), delivery('A', 'a', 1), delivery('C', 'c', 1)], [vehicle('V1', 100)]))
    expect(r.comparison.initialKm).toBeCloseTo(r.initial.metrics.totalDistanceKm, 9)
    expect(r.comparison.twoOptSavedKm).toBeCloseTo(r.initial.metrics.totalDistanceKm - r.optimized.metrics.totalDistanceKm, 9)
    expect(r.comparison.twoOptSavedKm).toBeGreaterThanOrEqual(-1e-9)
    const moveSum = r.twoOptMoves.reduce((s, m) => s + m.deltaKm, 0)
    expect(-moveSum).toBeCloseTo(r.comparison.twoOptSavedKm, 9)
  })

  const fakePlan = (km: number, ids: string[], feasible = true): Plan => ({
    strategy: 'baseline',
    routes: [],
    unassignedIds: [],
    unassigned: [],
    servedIds: ids,
    capacityFeasible: feasible,
    metrics: {
      totalDistanceKm: km,
      totalDurationMin: 0,
      vehiclesUsed: ids.length ? 1 : 0,
      deliveriesAssigned: ids.length,
      deliveriesUnassigned: 0,
      avgStopsPerVehicle: 0,
      capacityUtilization: 0,
      kmPerDelivery: 0,
    },
  })

  it('is honest when the optimized plan is longer for the same deliveries', () => {
    const c = compare(fakePlan(10, ['X']), fakePlan(12, ['X']))
    expect(c.valid).toBe(true)
    expect(c.direction).toBe('longer')
    expect(c.savedKm).toBe(-2)
    expect(c.reductionPct).toBeCloseTo(-20, 9)
    expect(c.notes.join(' ')).toContain('longer')
  })

  it('never divides by a zero baseline', () => {
    const c = compare(fakePlan(0, []), fakePlan(0, []))
    expect(c.reductionPct).toBeNull()
    expect(Number.isFinite(c.savedKm)).toBe(true)
    expect(c.direction).toBe('equal')
  })

  it('marks a comparison invalid when a plan breaks capacity', () => {
    const c = compare(fakePlan(10, ['X']), fakePlan(8, ['X'], false))
    expect(c.valid).toBe(false)
    expect(c.reductionPct).toBeNull()
    expect(c.optimizedFeasible).toBe(false)
  })
})

// ---------------------------------------------------------------------------
describe('engine events', () => {
  const fx = twoOptFixture()
  const ds = [...fx.deliveries, delivery('HEAVY', 'a', 900)]
  const stages: string[] = []
  const streamed: number[] = []
  const r = optimize(request(fx.network, ds, [vehicle('V1', 100)]), (s) => stages.push(s), (e) => streamed.push(e.seq))

  it('calls the stage callback in pipeline order', () => {
    expect(stages).toEqual(['analyze', 'paths', 'assign', 'sequence', 'ready'])
  })

  it('streams every recorded event to the listener, in sequence', () => {
    expect(streamed).toEqual(r.events.map((e) => e.seq))
    expect(r.events.map((e) => e.seq)).toEqual(r.events.map((_, i) => i))
  })

  it('has non-decreasing measured timestamps', () => {
    for (let i = 1; i < r.events.length; i++) expect(r.events[i].atMs).toBeGreaterThanOrEqual(r.events[i - 1].atMs)
    expect(r.totalEngineMs).toBe(r.events[r.events.length - 1].atMs)
  })

  it('has one assign/unassigned event per planned delivery', () => {
    const assigned = r.events.filter((e) => e.kind === 'assign').map((e) => e.deliveryId)
    const refused = r.events.filter((e) => e.kind === 'unassigned').map((e) => e.deliveryId)
    expect(assigned.sort()).toEqual(['DA', 'DB', 'DC', 'DD', 'DE'])
    expect(refused).toEqual(['HEAVY'])
    expect(r.assignmentTrace).toHaveLength(6)
  })

  it('records exactly one event per accepted 2-opt move', () => {
    expect(r.events.filter((e) => e.kind === 'two-opt-move')).toHaveLength(r.twoOptMoves.length)
    expect(r.twoOptMoves.length).toBeGreaterThan(0)
  })

  it('records the real 2-opt improvement: before, after, and the move itself', () => {
    expect(r.twoOptMoves).toHaveLength(1)
    expect(r.comparison.initialKm).toBeCloseTo(29.7, 6)
    expect(r.optimized.metrics.totalDistanceKm).toBeCloseTo(27.4, 6)
    expect(r.twoOptRoutes[0].distanceBeforeKm).toBeCloseTo(29.7, 6)
    expect(r.twoOptRoutes[0].distanceAfterKm).toBeCloseTo(27.4, 6)
    expect(r.twoOptMoves[0].deltaKm).toBeCloseTo(-2.3, 6)
    expect(r.comparison.twoOptSavedKm).toBeCloseTo(2.3, 6)
    expect(r.initial.strategy).toBe('initial')
  })

  it('closes every stage that it opens', () => {
    for (const stage of ['analyze', 'paths', 'assign', 'sequence'] as const) {
      expect(r.events.filter((e) => e.stage === stage && e.kind === 'stage-start').length).toBe(1)
      expect(r.events.filter((e) => e.stage === stage && e.kind === 'stage-end').length).toBe(1)
    }
    expect(r.events[r.events.length - 1].kind).toBe('done')
  })
})

// ---------------------------------------------------------------------------
describe('sample data end to end', () => {
  const req = { network: cityNetwork, depotId: DEFAULT_DEPOT_ID, deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 4) }
  const r = optimize(req)

  it('serves each open delivery at most once and respects capacity', () => {
    const served = r.optimized.servedIds
    expect(new Set(served).size).toBe(served.length)
    expect(served.length + r.optimized.unassignedIds.length).toBe(r.openDeliveryCount)
    expect(r.optimized.capacityFeasible).toBe(true)
    expect(r.baseline.capacityFeasible).toBe(true)
  })

  it('computes route distance as the sum of its road edges', () => {
    const g = new RoadGraph(cityNetwork)
    for (const route of r.optimized.routes) {
      const sum = route.nodePath.slice(1).reduce((s, n, i) => s + g.edgeBetween(route.nodePath[i], n)!.distanceKm, 0)
      expect(sum).toBeCloseTo(route.distanceKm, 6)
    }
  })

  it('computes utilization from real load and capacity', () => {
    for (const route of r.optimized.routes) {
      const load = route.stopIds.reduce((s, id) => s + SAMPLE_DELIVERIES.find((d) => d.id === id)!.weightKg, 0)
      expect(route.loadKg).toBe(load)
      expect(route.utilization).toBeCloseTo(load / route.capacityKg, 9)
    }
  })

  it('leaves over-capacity deliveries unassigned with reasons when the fleet is too small', () => {
    const tight = optimize({ ...req, vehicles: FLEET_TEMPLATES.slice(0, 2) })
    expect(tight.optimized.metrics.deliveriesUnassigned).toBeGreaterThan(0)
    expect(tight.optimized.unassigned.every((u) => u.message.length > 0)).toBe(true)
    expect(tight.optimized.routes.every((rt) => rt.loadKg <= rt.capacityKg)).toBe(true)
  })
})
