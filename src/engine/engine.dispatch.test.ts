import { describe, expect, it } from 'vitest'
import { OptimizationError, RoadGraph, DistanceMatrix, evaluateAssignments, optimize, twoOpt, routeDistanceKm, validateRequest, assignDeliveries, SERVICE_MINUTES_PER_STOP } from './index'
import { delivery, lineNetwork, makeNetwork, request, vehicle } from './testUtils'

// lineNetwork: depot - a - b - c - d, 1 km each.

describe('vehicles that start away from the depot', () => {
  it('builds the route from the start node, not the depot', () => {
    const r = optimize(request(lineNetwork(), [delivery('A', 'a', 1), delivery('B', 'b', 1)], [{ ...vehicle('V1', 100), startNodeId: 'c' }]))
    const route = r.optimized.routes[0]
    expect(route.startNodeId).toBe('c')
    expect(route.legs[0].fromNodeId).toBe('c')
    // c -> b -> a -> depot = 3 km, the best possible order
    expect(route.stopIds).toEqual(['B', 'A'])
    expect(route.distanceKm).toBeCloseTo(3, 9)
    expect(route.nodePath).toEqual(['c', 'b', 'a', 'depot'])
  })

  it('defaults the start node to the depot', () => {
    const r = optimize(request(lineNetwork(), [delivery('A', 'a', 1)], [vehicle('V1', 100)]))
    expect(r.optimized.routes[0].startNodeId).toBe('depot')
  })

  it('2-opt keeps both fixed ends: the start node and the depot', () => {
    const net = lineNetwork()
    const m = new DistanceMatrix(new RoadGraph(net), ['depot', 'a', 'b', 'c', 'd'])
    const stops = [delivery('A', 'a', 1), delivery('C', 'c', 1), delivery('B', 'b', 1)]
    const before = routeDistanceKm(stops, 'depot', m, 'd')
    const out = twoOpt(stops, 'depot', m, 'd')
    expect(routeDistanceKm(out, 'depot', m, 'd')).toBeLessThan(before)
    expect(routeDistanceKm(out, 'depot', m, 'd')).toBeCloseTo(4, 9) // d -> c -> b -> a -> depot
  })

  it('rejects a start node that is not on the network', () => {
    const issues = validateRequest(request(lineNetwork(), [delivery('A', 'a', 1)], [{ ...vehicle('V1', 100), startNodeId: 'nowhere' }]))
    expect(issues.some((i) => i.includes('start position'))).toBe(true)
  })

  it('treats a vehicle whose start is cut off from the depot network as unavailable, without crashing', () => {
    const net = makeNetwork(['depot', 'a', 'island'], [['depot', 'a', 1]])
    const r = optimize(request(net, [delivery('A', 'a', 1)], [{ ...vehicle('V1', 100), startNodeId: 'island' }, vehicle('V2', 100)]))
    expect(r.optimized.routes.map((x) => x.vehicleId)).toEqual(['V2'])
    expect(r.assignmentTrace[0].candidates.find((c) => c.vehicleId === 'V1')!.outcome).toBe('rejected-unavailable')
  })
})

describe('unavailable vehicles', () => {
  const net = lineNetwork()

  it('never receive deliveries, and the trace says why they were skipped', () => {
    const r = optimize(request(net, [delivery('A', 'a', 10), delivery('B', 'b', 10)], [{ ...vehicle('V1', 100), available: false, unavailableReason: 'breakdown' }, vehicle('V2', 100)]))
    expect(r.optimized.routes.map((x) => x.vehicleId)).toEqual(['V2'])
    expect(r.baseline.routes.map((x) => x.vehicleId)).toEqual(['V2'])
    const cand = r.assignmentTrace[0].candidates.find((c) => c.vehicleId === 'V1')!
    expect(cand.outcome).toBe('rejected-unavailable')
    expect(cand.fits).toBe(false)
    expect(r.assignmentTrace[0].reason).toContain('V1 (unavailable)')
  })

  it('reports vehicle-unavailable, not a crash, when every vehicle is down', () => {
    const r = optimize(request(net, [delivery('A', 'a', 10)], [{ ...vehicle('V1', 100), available: false, unavailableReason: 'breakdown' }]))
    expect(r.optimized.routes).toEqual([])
    expect(r.optimized.unassigned[0].code).toBe('vehicle-unavailable')
    expect(r.optimized.unassigned[0].message).toContain('breakdown')
    expect(r.baseline.unassigned[0].code).toBe('vehicle-unavailable')
  })

  it('names the unavailable vehicle when it was the only one big enough', () => {
    const r = optimize(request(net, [delivery('BIG', 'a', 80)], [{ ...vehicle('V1', 100), available: false }, vehicle('V2', 50)]))
    const u = r.optimized.unassigned[0]
    expect(u.code).toBe('vehicle-unavailable')
    expect(u.message).toContain('V1')
    expect(u.message).toContain('50 kg')
  })

  it('still says exceeds-all-capacities when no vehicle at all could carry it', () => {
    const r = optimize(request(net, [delivery('HUGE', 'a', 900)], [{ ...vehicle('V1', 100), available: false }, vehicle('V2', 50)]))
    expect(r.optimized.unassigned[0].code).toBe('exceeds-all-capacities')
  })

  it('mentions unavailable vehicles when the rest are simply full', () => {
    const r = optimize(request(net, [delivery('A', 'a', 100, { priority: 'high' }), delivery('B', 'b', 60)], [vehicle('V1', 100), { ...vehicle('V2', 200), available: false, unavailableReason: 'service' }]))
    const u = r.optimized.unassigned.find((x) => x.deliveryId === 'B')!
    expect(u.code).toBe('insufficient-remaining-capacity')
    expect(u.message).toContain('V2 (service)')
  })
})

describe('explainable assignment trace', () => {
  const net = lineNetwork()
  const m = (nodes: string[]) => new DistanceMatrix(new RoadGraph(net), ['depot', 'a', 'b', 'c', 'd', ...nodes])

  it('records capacity before and after for every vehicle that could take the delivery', () => {
    const ds = [delivery('D1', 'a', 30)]
    const { trace } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 50)], 'depot', m(['a']))
    const [v1, v2] = trace[0].candidates
    expect(v1.remainingKg).toBe(100)
    expect(v1.remainingAfterKg).toBe(70)
    expect(v2.remainingAfterKg).toBe(20)
  })

  it('marks exactly one candidate as chosen and says why the others lost', () => {
    const ds = [delivery('FAR', 'd', 10, { priority: 'high' }), delivery('NEAR', 'c', 10)]
    const { trace } = assignDeliveries(ds, [vehicle('V1', 100), vehicle('V2', 100), vehicle('V3', 5)], 'depot', m(['c', 'd']))
    const t = trace[1]
    expect(t.candidates.filter((c) => c.outcome === 'chosen')).toHaveLength(1)
    expect(t.candidates.find((c) => c.vehicleId === 'V1')!.outcome).toBe('chosen')
    expect(t.candidates.find((c) => c.vehicleId === 'V2')!.outcome).toBe('rejected-costlier')
    expect(t.candidates.find((c) => c.vehicleId === 'V3')!.outcome).toBe('rejected-capacity')
    expect(t.tieBreakerApplied).toBe(false)
  })

  it('flags the tie-break when two vehicles cost the same and the one with more room wins', () => {
    const ds = [delivery('D1', 'a', 10)]
    const { trace } = assignDeliveries(ds, [vehicle('SMALL', 100), vehicle('BIG', 200)], 'depot', m(['a']))
    expect(trace[0].chosenVehicleId).toBe('BIG')
    expect(trace[0].tieBreakerApplied).toBe(true)
    expect(trace[0].reason).toContain('Tie-break')
  })

  it('records an unassigned delivery with no chosen candidate', () => {
    const { trace, unassigned } = assignDeliveries([delivery('X', 'a', 500)], [vehicle('V1', 100)], 'depot', m(['a']))
    expect(trace[0].chosenVehicleId).toBeNull()
    expect(trace[0].candidates[0].outcome).toBe('rejected-capacity')
    expect(unassigned[0].code).toBe('exceeds-all-capacities')
  })
})

describe('evaluateAssignments (scoring a plan decided elsewhere)', () => {
  const net = lineNetwork()
  const base = (extra: Partial<Parameters<typeof request>[2][number]> = {}) => [{ ...vehicle('V1', 100), ...extra }, vehicle('V2', 100)]

  it('keeps the given order and measures it from each start node', () => {
    const req = request(net, [delivery('A', 'a', 5), delivery('B', 'b', 5)], base({ startNodeId: 'c' }))
    const p = evaluateAssignments(req, [{ vehicleId: 'V1', stopIds: ['A', 'B'] }])
    expect(p.strategy).toBe('previous')
    expect(p.routes[0].stopIds).toEqual(['A', 'B']) // not reordered, even though B-first is shorter
    expect(p.routes[0].distanceKm).toBeCloseTo(5, 9) // c to a = 2 km, a to b = 1 km, b to depot = 2 km
  })

  it('skips completed deliveries and reports unassigned ones as not in the plan', () => {
    const req = request(net, [delivery('A', 'a', 5, { completed: true }), delivery('B', 'b', 5), delivery('C', 'c', 5)], base())
    const p = evaluateAssignments(req, [{ vehicleId: 'V1', stopIds: ['A', 'B'] }])
    expect(p.servedIds).toEqual(['B'])
    expect(p.unassigned.map((u) => [u.deliveryId, u.code])).toEqual([['C', 'not-in-plan']])
  })

  it('reports work on an unavailable vehicle as unassigned instead of routing it', () => {
    const req = request(net, [delivery('A', 'a', 5)], base({ available: false, unavailableReason: 'breakdown' }))
    const p = evaluateAssignments(req, [{ vehicleId: 'V1', stopIds: ['A'] }])
    expect(p.routes).toEqual([])
    expect(p.unassigned[0].code).toBe('vehicle-unavailable')
    expect(p.unassigned[0].message).toContain('breakdown')
  })

  it('reports over-capacity honestly rather than hiding it', () => {
    const req = request(net, [delivery('A', 'a', 80), delivery('B', 'b', 80)], base())
    const p = evaluateAssignments(req, [{ vehicleId: 'V1', stopIds: ['A', 'B'] }])
    expect(p.capacityFeasible).toBe(false)
  })

  it('throws for an unknown vehicle id', () => {
    expect(() => evaluateAssignments(request(net, [delivery('A', 'a', 5)], base()), [{ vehicleId: 'NOPE', stopIds: ['A'] }])).toThrow(OptimizationError)
  })

  it('places a stop only once even if listed twice', () => {
    const req = request(net, [delivery('A', 'a', 5)], base())
    const p = evaluateAssignments(req, [{ vehicleId: 'V1', stopIds: ['A'] }, { vehicleId: 'V2', stopIds: ['A'] }])
    expect(p.servedIds).toEqual(['A'])
  })
})

describe('per-delivery service time', () => {
  const net = lineNetwork()
  it('uses the delivery override, otherwise the engine default', () => {
    const plain = optimize(request(net, [delivery('A', 'a', 1)], [vehicle('V1', 100)])).optimized.routes[0]
    const slow = optimize(request(net, [delivery('A', 'a', 1, { serviceMinutes: 20 })], [vehicle('V1', 100)])).optimized.routes[0]
    expect(slow.durationMin - plain.durationMin).toBeCloseTo(20 - SERVICE_MINUTES_PER_STOP, 9)
  })

  it('rejects negative, NaN and infinite service minutes', () => {
    for (const bad of [-1, NaN, Infinity]) {
      const issues = validateRequest(request(net, [delivery('A', 'a', 1, { serviceMinutes: bad })], [vehicle('V1', 100)]))
      expect(issues.some((i) => i.includes('service minutes'))).toBe(true)
    }
  })

  it('accepts zero service minutes', () => {
    expect(validateRequest(request(net, [delivery('A', 'a', 1, { serviceMinutes: 0 })], [vehicle('V1', 100)]))).toEqual([])
  })
})
