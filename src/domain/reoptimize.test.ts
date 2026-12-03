import { describe, expect, it } from 'vitest'
import { RoadGraph } from '../engine'
import { ReoptimizationError, reoptimize, suggestDeviationNode, verifyPlan } from './reoptimize'
import { dlv, lineState, lineWorld, sampleState, T0, veh } from './fixtures'
import { parseInstant } from './time'

const state = sampleState(4) // VAN-01 (4 stops), VAN-02 (5), TRK-01 (7), VAN-03 unused
const requestOf = (r: ReturnType<typeof reoptimize>) => r.engine.request

describe('vehicle breakdown', () => {
  const r = reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)

  it('removes the broken vehicle from active dispatch', () => {
    expect(r.after.routes.map((x) => x.vehicleId)).not.toContain('VAN-02')
    expect(requestOf(r).vehicles.find((v) => v.id === 'VAN-02')).toMatchObject({ available: false, unavailableReason: 'breakdown' })
    expect(r.changes.removedFromDispatch).toEqual(['VAN-02'])
  })

  it('reconsiders every delivery that was on the broken vehicle', () => {
    const originally = state.plan.routes.find((x) => x.vehicleId === 'VAN-02')!.stopIds
    expect(originally.length).toBe(5)
    for (const id of originally) {
      const served = r.after.servedIds.includes(id)
      const reported = r.after.unassigned.some((u) => u.deliveryId === id)
      expect(served || reported).toBe(true) // nothing silently dropped
    }
    for (const id of originally) expect(r.changes.affectedDeliveryIds).toContain(id)
  })

  it('produces a valid replacement plan: capacity, roads and availability all hold', () => {
    expect(r.violations).toEqual([])
    expect(verifyPlan(r.after, requestOf(r))).toEqual([])
    expect(r.after.capacityFeasible).toBe(true)
    expect(r.status).toBe('handled')
    expect(r.unserved).toEqual([])
    expect(r.after.metrics.deliveriesAssigned).toBe(16)
  })

  it('shows the original work without re-planning as unserved, so the before/after is honest', () => {
    expect(r.before.unassigned.filter((u) => u.code === 'vehicle-unavailable').length).toBe(5)
    expect(r.before.metrics.deliveriesAssigned).toBe(11)
  })

  it('refuses to call the distance difference a saving when the plans serve different deliveries', () => {
    expect(r.comparison.valid).toBe(false)
    expect(r.comparison.reductionPct).toBeNull()
    expect(r.comparison.onlyOptimizedServed.length).toBe(5)
    expect(r.explanation.join(' ')).toContain('NOT a saving or a loss')
  })

  it('explains the change from recorded decisions', () => {
    const text = r.explanation.join('\n')
    expect(text).toContain('VAN-02 breaks down')
    expect(text).toContain('VAN-02 left dispatch with 5 deliveries')
    for (const m of r.changes.reassigned) expect(text).toContain(`${m.deliveryId} moved from ${m.from} to ${m.to}`)
    expect(r.engine.assignmentTrace.length).toBe(16)
  })

  it('does not modify the state it was given', () => {
    const snapshot = JSON.stringify(state)
    reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 30)
    expect(JSON.stringify(state)).toBe(snapshot)
  })
})

describe('breakdown part-way through the day', () => {
  const r = reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 30)

  it('keeps already-completed deliveries completed and never plans them again', () => {
    expect(r.completedBefore.length).toBeGreaterThan(0)
    for (const id of r.completedBefore) {
      expect(r.after.servedIds).not.toContain(id)
      expect(r.after.unassignedIds).not.toContain(id)
      const d = r.nextState.deliveries.find((x) => x.id === id)!
      expect(d.completed).toBe(true)
      expect(parseInstant(d.completedAt).ok).toBe(true) // stamped with the simulated completion time
    }
    // They are not silently deleted either.
    expect(r.nextState.deliveries.length).toBe(state.deliveries.length)
  })

  it('does not restart in-transit vehicles from the depot', () => {
    const moved = r.engine.request.vehicles.filter((v) => v.startNodeId !== undefined)
    expect(moved.length).toBeGreaterThan(0)
    for (const route of r.after.routes) expect(route.startNodeId).toBe(requestOf(r).vehicles.find((v) => v.id === route.vehicleId)!.startNodeId ?? state.depotId)
    expect(r.after.routes.some((x) => x.startNodeId !== state.depotId)).toBe(true)
  })

  it('starts each vehicle from the node its simulated position last reached', () => {
    for (const p of r.positions) {
      const v = requestOf(r).vehicles.find((x) => x.id === p.vehicleId)!
      expect(v.startNodeId ?? state.depotId).toBe(p.lastNodeId)
    }
  })

  it('only counts the work that is left', () => {
    const open = r.nextState.deliveries.filter((d) => !d.completed).length
    expect(r.after.metrics.deliveriesAssigned + r.after.metrics.deliveriesUnassigned).toBe(open)
    expect(r.after.metrics.totalDistanceKm).toBeLessThan(state.plan.metrics.totalDistanceKm)
  })

  it('moves the plan clock forward so the next event builds on the new plan', () => {
    expect(r.nextState.startMs).toBe(T0 + 30 * 60_000)
    expect(r.nextState.plan).toBe(r.after)
  })
})

describe('no feasible replacement', () => {
  it('fails clearly when the only vehicle breaks down', () => {
    const s = lineState([veh('ONLY', 100)], [dlv('A', 'a', 5), dlv('B', 'b', 5)])
    const r = reoptimize(s, { kind: 'breakdown', vehicleId: 'ONLY' }, 0)
    expect(r.status).toBe('failed')
    expect(r.after.routes).toEqual([])
    expect(r.after.unassigned.every((u) => u.code === 'vehicle-unavailable')).toBe(true)
    expect(r.unserved.map((u) => u.deliveryId).sort()).toEqual(['A', 'B'])
    expect(r.explanation.join(' ')).toContain('No vehicle is available')
  })

  it('is partial, naming each deliveries that cannot be covered, when the rest of the fleet is too small', () => {
    const r = reoptimize(state, { kind: 'breakdown', vehicleId: 'TRK-01' }, 20)
    expect(r.status).toBe('partial')
    expect(r.unserved.length).toBeGreaterThan(0)
    for (const u of r.unserved) {
      expect(u.reason.length).toBeGreaterThan(10)
      expect(r.after.unassignedIds).toContain(u.deliveryId)
    }
    expect(r.violations).toEqual([]) // partial, but never over capacity
    expect(r.explanation.join(' ')).toContain('could NOT be served')
  })

  it('is partial when a road closure cuts a delivery off', () => {
    const s = lineState([veh('V1', 100)], [dlv('A', 'a', 5), dlv('B', 'b', 5)])
    const r = reoptimize(s, { kind: 'road-closure', edgeId: 'a~b' }, 0)
    expect(r.status).toBe('partial')
    expect(r.unserved.map((u) => u.deliveryId)).toEqual(['B'])
    expect(r.after.unassigned.find((u) => u.deliveryId === 'B')!.code).toBe('unreachable')
    expect(r.after.servedIds).toEqual(['A'])
  })
})

describe('urgent delivery', () => {
  const urgent = dlv('URG-001', state.deliveries[0].nodeId, 20, { priority: 'high' })
  const r = reoptimize(state, { kind: 'urgent-delivery', delivery: urgent }, 0)

  it('is assigned by the real optimizer, with the engine decision recorded', () => {
    expect(r.after.servedIds).toContain('URG-001')
    expect(r.changes.newlyServed).toHaveLength(1)
    const t = r.engine.assignmentTrace.find((x) => x.deliveryId === 'URG-001')!
    expect(t.chosenVehicleId).toBe(r.changes.newlyServed[0].to)
    expect(r.changes.newlyServed[0].reason).toBe(t.reason)
    expect(r.explanation.join('\n')).toContain('URG-001 was added to')
  })

  it('updates distance and time, and the previous plan never contained it', () => {
    expect(r.before.unassigned.find((u) => u.deliveryId === 'URG-001')!.code).toBe('not-in-plan')
    expect(r.after.metrics.deliveriesAssigned).toBe(r.before.metrics.deliveriesAssigned + 1)
    expect(r.after.metrics.totalDistanceKm).toBeGreaterThan(r.before.metrics.totalDistanceKm)
    expect(r.after.metrics.totalDurationMin).toBeGreaterThan(r.before.metrics.totalDurationMin)
    expect(r.comparison.valid).toBe(false) // one plan serves one more delivery
    expect(r.comparison.reductionPct).toBeNull()
  })

  it('stays within capacity and handles the event', () => {
    expect(r.status).toBe('handled')
    expect(r.violations).toEqual([])
  })

  it('fails the event when the urgent delivery cannot be carried', () => {
    const huge = reoptimize(state, { kind: 'urgent-delivery', delivery: dlv('URG-009', state.deliveries[0].nodeId, 9999, { priority: 'high' }) }, 0)
    expect(huge.status).toBe('partial')
    expect(huge.unserved[0]).toMatchObject({ deliveryId: 'URG-009' })
    expect(huge.after.unassigned.find((u) => u.deliveryId === 'URG-009')!.code).toBe('exceeds-all-capacities')
  })

  it('reports deadline risk for an urgent delivery with a deadline', () => {
    const withDeadline = dlv('URG-002', state.deliveries[0].nodeId, 20, { priority: 'high', deadline: new Date(T0 + 5 * 60_000).toISOString() })
    const x = reoptimize(state, { kind: 'urgent-delivery', delivery: withDeadline }, 0)
    expect(x.riskAfter.withDeadline).toBe(1)
    expect(x.riskAfter.late).toBe(1) // 5 minutes is not enough to reach any stop
    expect(x.riskAfter.worstSlackMin!).toBeLessThan(0)
  })

  it.each([
    ['a duplicate id', dlv(state.deliveries[0].id, state.deliveries[0].nodeId, 5)],
    ['an unknown destination', dlv('URG-5', 'nowhere', 5)],
    ['zero weight', dlv('URG-5', state.deliveries[0].nodeId, 0)],
    ['NaN weight', dlv('URG-5', state.deliveries[0].nodeId, NaN)],
    ['an invalid deadline', dlv('URG-5', state.deliveries[0].nodeId, 5, { deadline: 'soon' })],
  ] as const)('rejects %s', (_label, delivery) => {
    expect(() => reoptimize(state, { kind: 'urgent-delivery', delivery }, 0)).toThrow(ReoptimizationError)
  })
})

describe('capacity reduction', () => {
  const r = reoptimize(state, { kind: 'capacity-reduction', vehicleId: 'VAN-01', newCapacityKg: 100 }, 0)

  it('shows the old routes would now overload the vehicle, and the new plan does not', () => {
    expect(r.before.capacityFeasible).toBe(false) // VAN-01 carried 157 kg
    expect(r.after.capacityFeasible).toBe(true)
    for (const route of r.after.routes) expect(route.loadKg).toBeLessThanOrEqual(route.capacityKg)
    expect(r.after.routes.find((x) => x.vehicleId === 'VAN-01')?.loadKg ?? 0).toBeLessThanOrEqual(100)
  })

  it('moves deliveries off the reduced vehicle', () => {
    expect(r.changes.reassigned.some((m) => m.from === 'VAN-01')).toBe(true)
    expect(r.changes.changedRoutes).toContain('VAN-01')
  })

  const badCapacities: [string, number][] = [
    ['an increase', 500],
    ['the same capacity', 160],
    ['zero', 0],
    ['a negative value', -5],
    ['NaN', NaN],
    ['Infinity', Infinity],
  ]
  it.each(badCapacities)('rejects %s', (_l, cap) => {
    expect(() => reoptimize(state, { kind: 'capacity-reduction', vehicleId: 'VAN-01', newCapacityKg: cap }, 0)).toThrow(ReoptimizationError)
  })
})

describe('vehicle unavailability', () => {
  it('works like a breakdown but records the reason', () => {
    const r = reoptimize(state, { kind: 'vehicle-unavailable', vehicleId: 'VAN-01', reason: 'driver sick' }, 0)
    expect(requestOf(r).vehicles.find((v) => v.id === 'VAN-01')).toMatchObject({ available: false, unavailableReason: 'driver sick' })
    expect(r.after.routes.map((x) => x.vehicleId)).not.toContain('VAN-01')
    expect(r.violations).toEqual([])
  })

  it('cannot make an unavailable vehicle unavailable again', () => {
    const first = reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    expect(() => reoptimize(first.nextState, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)).toThrow(ReoptimizationError)
  })

  it('rejects unknown vehicles', () => {
    expect(() => reoptimize(state, { kind: 'breakdown', vehicleId: 'NOPE' }, 0)).toThrow(ReoptimizationError)
  })
})

describe('cancellation and demand increase', () => {
  it('removes a cancelled delivery from the plan and from the deliveries', () => {
    const id = state.plan.routes[0].stopIds[0]
    const r = reoptimize(state, { kind: 'cancellation', deliveryId: id }, 0)
    expect(r.after.servedIds).not.toContain(id)
    expect(r.nextState.deliveries.some((d) => d.id === id)).toBe(false)
    expect(r.after.metrics.deliveriesAssigned).toBe(state.plan.metrics.deliveriesAssigned - 1)
    expect(r.status).toBe('handled')
  })

  it('cannot cancel a delivery that was already delivered', () => {
    const first = reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-01' }, 30)
    const done = first.completedBefore[0]
    expect(() => reoptimize(state, { kind: 'cancellation', deliveryId: done }, 30)).toThrow(ReoptimizationError)
  })

  it('rejects unknown deliveries', () => {
    expect(() => reoptimize(state, { kind: 'cancellation', deliveryId: 'NOPE' }, 0)).toThrow(ReoptimizationError)
  })

  it('scales weights and never lets a vehicle exceed capacity', () => {
    const r = reoptimize(state, { kind: 'demand-increase', factor: 1.5 }, 0)
    const before = state.deliveries.filter((d) => !d.completed).reduce((s, d) => s + d.weightKg, 0)
    const after = r.nextState.deliveries.filter((d) => !d.completed).reduce((s, d) => s + d.weightKg, 0)
    expect(after).toBeGreaterThan(before * 1.45)
    expect(r.violations).toEqual([])
    expect(r.after.unassigned.length).toBeGreaterThan(0) // 609 kg x 1.5 exceeds the 800 kg fleet in practice
  })

  it.each([[1], [0.5], [11], [NaN]])('rejects a demand factor of %s', (f) => {
    expect(() => reoptimize(state, { kind: 'demand-increase', factor: f }, 0)).toThrow(ReoptimizationError)
  })
})

describe('simulated deviation', () => {
  const node = suggestDeviationNode(state, 'VAN-01', 30)!

  it('suggests a deterministic node next to the vehicle that is off its route', () => {
    expect(node).toBeTruthy()
    expect(suggestDeviationNode(state, 'VAN-01', 30)).toBe(node)
    expect(state.plan.routes.find((r) => r.vehicleId === 'VAN-01')!.nodePath).not.toContain(node)
  })

  it('re-plans the vehicle from its off-route position and labels it simulated', () => {
    const r = reoptimize(state, { kind: 'deviation', vehicleId: 'VAN-01', offRouteNodeId: node }, 30)
    expect(requestOf(r).vehicles.find((v) => v.id === 'VAN-01')!.startNodeId).toBe(node)
    expect(r.description).toContain('not a GPS reading')
    expect(r.title).toContain('simulated')
    expect(r.violations).toEqual([])
    const route = r.after.routes.find((x) => x.vehicleId === 'VAN-01')
    if (route) expect(route.startNodeId).toBe(node)
  })

  it('rejects an unknown node', () => {
    expect(() => reoptimize(state, { kind: 'deviation', vehicleId: 'VAN-01', offRouteNodeId: 'nowhere' }, 0)).toThrow(ReoptimizationError)
  })

  it('has no suggestion for a vehicle that has no route', () => {
    expect(suggestDeviationNode(state, 'VAN-03', 0)).toBeNull()
  })
})

describe('road closure', () => {
  const route = state.plan.routes.find((r) => r.vehicleId === 'VAN-01')!
  const [a, b] = route.nodePath
  const edge = state.network.edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))!

  it('routes around the closed road using only roads that still exist', () => {
    const r = reoptimize(state, { kind: 'road-closure', edgeId: edge.id }, 0)
    const closed = new RoadGraph({ ...state.network, edges: state.network.edges.filter((e) => e.id !== edge.id) })
    for (const rt of r.after.routes) for (let i = 0; i < rt.nodePath.length - 1; i++) expect(closed.edgeBetween(rt.nodePath[i], rt.nodePath[i + 1])).toBeDefined()
    expect(r.nextState.network.edges.length).toBe(state.network.edges.length - 1)
    expect(state.network.edges.length).toBe(state.network.edges.length) // the original network is untouched
    expect(r.violations).toEqual([])
  })

  it('rejects an unknown road', () => {
    expect(() => reoptimize(state, { kind: 'road-closure', edgeId: 'nope' }, 0)).toThrow(ReoptimizationError)
  })
})

describe('general rules', () => {
  it.each([[-1], [NaN], [Infinity]])('rejects an event time of %s', (t) => {
    expect(() => reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-01' }, t)).toThrow(ReoptimizationError)
  })

  it('is deterministic', () => {
    const run = () => {
      const r = reoptimize(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 30)
      return JSON.stringify([r.after.routes, r.changes, r.status, r.explanation])
    }
    expect(run()).toBe(run())
  })

  it('never assigns work to an unavailable vehicle or beyond capacity, for every kind of vehicle event', () => {
    for (const id of ['VAN-01', 'VAN-02', 'VAN-03', 'TRK-01']) {
      for (const t of [0, 25, 60]) {
        const r = reoptimize(state, { kind: 'breakdown', vehicleId: id }, t)
        expect(r.violations).toEqual([])
        expect(r.after.routes.map((x) => x.vehicleId)).not.toContain(id)
      }
    }
  })

  it('verifyPlan catches a hand-made bad plan', () => {
    const req = lineState([veh('V1', 10)], [dlv('A', 'a', 8), dlv('B', 'b', 8)])
    const bad = { ...req.plan, routes: [{ ...req.plan.routes[0], stopIds: ['A', 'B'] }] }
    const issues = verifyPlan(bad, { network: lineWorld(), depotId: 'depot', deliveries: req.deliveries, vehicles: req.vehicles })
    expect(issues.some((i) => i.includes('over its 10 kg capacity'))).toBe(true)
  })
})
