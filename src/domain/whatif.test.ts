import { describe, expect, it } from 'vitest'
import { optimize, type Vehicle } from '../engine'
import { addVehicle, duplicateVehicle, fleetWarnings, nextVehicleId, removeVehicle, updateVehicle, validateFleet } from './fleet'
import { buildInsights, compareToReference, computeCost, runWhatIf, scenarioFromBase, validateScenario, type WhatIfOutcome, type WhatIfScenario } from './whatif'
import { dlv, sampleBase, T0, veh } from './fixtures'
import { toIso } from './time'

const base = sampleBase(4) // VAN-01, VAN-02, VAN-03 (160 kg each) + TRK-01 (320 kg); open load 609 kg
const mk = (id: string, name: string, vehicles: Vehicle[], patch: Partial<WhatIfScenario> = {}): WhatIfScenario => ({ ...scenarioFromBase(base, id, name), vehicles, ...patch })
const ok = (o: WhatIfOutcome) => {
  if (!o.ok) throw new Error('expected a valid scenario: ' + o.issues.join(' '))
  return o
}
const vans = (n: number): Vehicle[] => Array.from({ length: n }, (_, i) => veh(`VAN-0${i + 1}`, 160))

describe('running a scenario', () => {
  it('reproduces the planner result for an unchanged scenario, using the real engine', () => {
    const o = ok(runWhatIf(base, scenarioFromBase(base, 's0', 'Current')))
    const direct = optimize({ network: base.network, depotId: base.depotId, deliveries: base.deliveries, vehicles: base.vehicles })
    expect(o.metrics.distanceKm).toBeCloseTo(direct.optimized.metrics.totalDistanceKm, 9)
    expect(o.metrics.served).toBe(16)
    expect(o.metrics.unassigned).toBe(0)
    expect(o.metrics.vehiclesUsed).toBe(3)
    expect(o.metrics.vehiclesConfigured).toBe(4)
    expect(o.metrics.fleetCapacityKg).toBe(800)
    expect(o.metrics.totalWeightKg).toBe(609)
    expect(o.metrics.capacityFeasible).toBe(true)
    expect(o.metrics.durationMin).toBeCloseTo(o.metrics.drivingMin + o.metrics.serviceMin, 9)
    expect(o.metrics.serviceMin).toBeCloseTo(16 * 6, 9)
    expect(o.changes).toEqual([])
  })

  it('runs the engine again when the fleet changes, and the metrics change with it', () => {
    const a = ok(runWhatIf(base, mk('a', '3 vans', vans(3))))
    const b = ok(runWhatIf(base, mk('b', '2 vans + truck', [veh('VAN-01', 160), veh('VAN-02', 160), veh('TRK-01', 320, 'Truck')])))
    expect(a.metrics.fleetCapacityKg).toBe(480)
    expect(b.metrics.fleetCapacityKg).toBe(640)
    expect(a.metrics.unassigned).toBeGreaterThan(0) // 609 kg cannot fit in 480 kg
    expect(b.metrics.unassigned).toBe(0)
    expect(a.metrics.served).toBeLessThan(b.metrics.served)
    expect(b.metrics.usedByType).toMatchObject({ Truck: 1 })
    expect(a.metrics.distanceKm).not.toBeCloseTo(b.metrics.distanceKm, 3)
    expect(a.changes[0].what).toContain('Fleet')
  })

  it('changes demand and re-plans: lower demand needs fewer vehicles, higher demand leaves deliveries unserved', () => {
    const low = ok(runWhatIf(base, mk('low', 'Low demand', base.vehicles, { demandFactor: 0.5 })))
    const high = ok(runWhatIf(base, mk('high', 'High demand', base.vehicles, { demandFactor: 1.6 })))
    expect(low.metrics.totalWeightKg).toBeCloseTo(609 * 0.5, -1)
    expect(low.metrics.unassigned).toBe(0)
    expect(low.metrics.vehiclesUsed).toBeLessThanOrEqual(3)
    expect(high.metrics.totalWeightKg).toBeGreaterThan(900)
    expect(high.metrics.unassigned).toBeGreaterThan(0)
    expect(high.metrics.unassignedReasons.every((r) => r.message.length > 0)).toBe(true)
  })

  it('applies per-delivery edits: weight, priority, removal, deadline', () => {
    const id = base.deliveries.find((d) => !d.completed)!.id
    const other = base.deliveries.filter((d) => !d.completed)[1].id
    const o = ok(runWhatIf(base, mk('e', 'Edited', base.vehicles, { deliveryEdits: { [id]: { weightKg: 5, priority: 'low' }, [other]: { removed: true } } })))
    expect(o.metrics.openDeliveries).toBe(15)
    const planned = o.result.request.deliveries.find((d) => d.id === id)!
    expect(planned).toMatchObject({ weightKg: 5, priority: 'low' })
    expect(o.result.request.deliveries.some((d) => d.id === other)).toBe(false)
    expect(o.changes.map((c) => c.what).join(' ')).toContain(`Removed deliveries: ${other}`)
  })

  it('supports a different depot', () => {
    const other = base.network.nodes.find((n) => n.kind === 'depot' && n.id !== base.depotId)!
    const o = ok(runWhatIf(base, mk('d', 'Other depot', base.vehicles, { depotId: other.id })))
    expect(o.result.request.depotId).toBe(other.id)
    expect(o.changes.map((c) => c.what).join(' ')).toContain('Depot changed')
  })

  it('reports deadline risk when deadlines are set, from the actual ETAs', () => {
    const ids = base.deliveries.filter((d) => !d.completed).slice(0, 3).map((d) => d.id)
    const tight = Object.fromEntries(ids.map((id) => [id, { deadline: toIso(T0 + 10 * 60_000) }]))
    const o = ok(runWhatIf(base, mk('t', 'Tight', base.vehicles, { deliveryEdits: tight })))
    expect(o.metrics.risk.withDeadline).toBe(3)
    expect(o.metrics.risk.late).toBe(3) // no stop can be reached in 10 minutes
    const loose = Object.fromEntries(ids.map((id) => [id, { deadline: toIso(T0 + 24 * 3600_000) }]))
    expect(ok(runWhatIf(base, mk('l', 'Loose', base.vehicles, { deliveryEdits: loose }))).metrics.risk.late).toBe(0)
  })

  it('applies the departure time to ETAs', () => {
    const ids = base.deliveries.filter((d) => !d.completed).slice(0, 1).map((d) => d.id)
    const edits = { [ids[0]]: { deadline: toIso(T0 + 3 * 3600_000) } }
    const early = ok(runWhatIf(base, mk('x', 'Early', base.vehicles, { deliveryEdits: edits })))
    const late = ok(runWhatIf(base, mk('y', 'Late start', base.vehicles, { deliveryEdits: edits, startMs: T0 + 4 * 3600_000 })))
    expect(early.metrics.risk.late).toBe(0)
    expect(late.metrics.risk.late).toBe(1)
  })
})

describe('isolation between scenarios', () => {
  it('does not change the planner inputs or the scenario it was given', () => {
    const baseSnap = JSON.stringify(base)
    const s = mk('s', 'Changed', vans(2), { demandFactor: 2, deliveryEdits: { [base.deliveries[0].id]: { removed: true } } })
    const sSnap = JSON.stringify(s)
    runWhatIf(base, s)
    expect(JSON.stringify(base)).toBe(baseSnap)
    expect(JSON.stringify(s)).toBe(sSnap)
  })

  it('does not leak data between three scenarios: each result is independent of the others', () => {
    const s1 = mk('s1', 'Full fleet', base.vehicles)
    const s2 = mk('s2', 'One removed', removeVehicle(base.vehicles, 'VAN-03'))
    const s3 = mk('s3', 'Double demand', base.vehicles, { demandFactor: 2 })
    const solo1 = JSON.stringify(ok(runWhatIf(base, s1)).metrics)
    const all = [s1, s2, s3].map((s) => runWhatIf(base, s))
    expect(JSON.stringify(ok(all[0]).metrics)).toBe(solo1) // running 2 and 3 did not affect 1
    expect(ok(all[1]).metrics.vehiclesConfigured).toBe(3)
    expect(ok(all[2]).metrics.totalWeightKg).toBeGreaterThan(1200)
    expect(ok(all[0]).result.request.vehicles).toHaveLength(4)
    expect(new Set(all.map((o) => ok(o).metrics.distanceKm.toFixed(3))).size).toBeGreaterThan(1)
    expect(base.vehicles).toHaveLength(4)
  })

  it('results hold their own copies, so editing a result cannot reach the base', () => {
    const o = ok(runWhatIf(base, scenarioFromBase(base, 's0', 'Current')))
    o.result.request.vehicles[0].capacityKg = 1
    expect(base.vehicles[0].capacityKg).toBe(160)
  })
})

describe('invalid scenarios', () => {
  const issuesOf = (s: WhatIfScenario) => {
    const o = runWhatIf(base, s)
    return o.ok ? [] : o.issues
  }

  it('rejects an empty fleet', () => {
    expect(issuesOf(mk('s', 'x', []))).toContain('Add at least one vehicle.')
  })

  it('rejects duplicate vehicle ids', () => {
    expect(issuesOf(mk('s', 'x', [veh('A', 100), veh('A', 100)])).some((i) => i.includes('used more than once'))).toBe(true)
  })

  it.each([[0], [-5], [NaN], [Infinity]])('rejects a vehicle capacity of %s', (cap) => {
    expect(issuesOf(mk('s', 'x', [veh('A', cap)])).some((i) => i.includes('capacity must be a finite number greater than zero'))).toBe(true)
  })

  it('rejects a bad demand factor, depot, delivery edit, and start time', () => {
    expect(issuesOf(mk('s', 'x', base.vehicles, { demandFactor: 0 })).some((i) => i.includes('Demand factor'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { demandFactor: NaN })).some((i) => i.includes('Demand factor'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { depotId: 'nowhere' })).some((i) => i.includes('depot'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { deliveryEdits: { GHOST: { weightKg: 5 } } })).some((i) => i.includes('unknown delivery'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { deliveryEdits: { [base.deliveries[0].id]: { weightKg: -1 } } })).some((i) => i.includes('weight'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { deliveryEdits: { [base.deliveries[0].id]: { deadline: 'tomorrow' } } })).some((i) => i.includes('deadline'))).toBe(true)
    expect(issuesOf(mk('s', 'x', base.vehicles, { startMs: NaN })).some((i) => i.includes('Start time'))).toBe(true)
  })

  it('returns issues instead of throwing, and runs nothing', () => {
    const o = runWhatIf(base, mk('s', 'x', []))
    expect(o.ok).toBe(false)
    expect(validateScenario(base, mk('s', 'x', base.vehicles))).toEqual([])
  })
})

describe('operating cost from user assumptions', () => {
  const s = mk('c', 'Costed', base.vehicles, {
    costs: { perKmByType: { Van: 2, Truck: 3 }, fixedPerVehicle: 10, hourly: 12, perLateDelivery: 50 },
  })
  const o = ok(runWhatIf(base, s))

  it('is calculated exactly by the documented formula', () => {
    const routes = o.result.optimized.routes
    const types = new Map(base.vehicles.map((v) => [v.id, v.type]))
    const expectedFixed = routes.length * 10
    const expectedKm = routes.reduce((n, r) => n + (types.get(r.vehicleId) === 'Truck' ? 3 : 2) * r.distanceKm, 0)
    const expectedTime = routes.reduce((n, r) => n + 12 * (r.durationMin / 60), 0)
    const expectedLate = o.metrics.risk.late * 50
    expect(o.metrics.cost.available).toBe(true)
    if (!o.metrics.cost.available) return
    expect(o.metrics.cost.cost.fixed).toBeCloseTo(expectedFixed, 9)
    expect(o.metrics.cost.cost.distance).toBeCloseTo(expectedKm, 9)
    expect(o.metrics.cost.cost.time).toBeCloseTo(expectedTime, 9)
    expect(o.metrics.cost.cost.late).toBe(expectedLate)
    expect(o.metrics.cost.cost.total).toBeCloseTo(expectedFixed + expectedKm + expectedTime + expectedLate, 9)
  })

  it('is unavailable, not made up, when no assumptions are configured', () => {
    const none = ok(runWhatIf(base, scenarioFromBase(base, 'n', 'No costs')))
    expect(none.metrics.cost.available).toBe(false)
    expect(!none.metrics.cost.available && none.metrics.cost.reason).toContain('No cost assumptions')
  })

  it('uses only the components that were configured', () => {
    const onlyFixed = ok(runWhatIf(base, mk('f', 'Fixed only', base.vehicles, { costs: { fixedPerVehicle: 25 } })))
    expect(onlyFixed.metrics.cost.available && onlyFixed.metrics.cost.cost.total).toBe(onlyFixed.metrics.vehiclesUsed * 25)
    if (onlyFixed.metrics.cost.available) expect(onlyFixed.metrics.cost.cost.componentsUsed).toEqual(['fixed cost per dispatched vehicle'])
  })

  it('treats a configured zero as a real assumption', () => {
    const zero = ok(runWhatIf(base, mk('z', 'Zero', base.vehicles, { costs: { hourly: 0 } })))
    expect(zero.metrics.cost.available && zero.metrics.cost.cost.total).toBe(0)
  })

  it('says which vehicle type has no per-km cost when the plan uses it', () => {
    const partial = ok(runWhatIf(base, mk('p', 'Partial', base.vehicles, { costs: { perKmByType: { Van: 2 } } })))
    expect(partial.metrics.cost.available).toBe(false)
    expect(!partial.metrics.cost.available && partial.metrics.cost.reason).toContain('Truck')
  })

  it('rejects negative or non-finite assumptions', () => {
    for (const bad of [-1, NaN, Infinity]) {
      const out = runWhatIf(base, mk('b', 'Bad', base.vehicles, { costs: { hourly: bad } }))
      expect(out.ok).toBe(false)
    }
  })

  it('computeCost counts late deliveries it is given', () => {
    const r = optimize({ network: base.network, depotId: base.depotId, deliveries: base.deliveries, vehicles: base.vehicles })
    const c = computeCost({ perLateDelivery: 7 }, r, 3)
    expect(c.available && c.cost.total).toBe(21)
  })
})

describe('comparison against a reference', () => {
  const s1 = mk('s1', 'Full fleet', base.vehicles)
  const s2 = mk('s2', 'Three vans', vans(3))
  const s3 = mk('s3', 'Full fleet, one more van', [...base.vehicles, veh('VAN-04', 160)])
  const outs = [s1, s2, s3].map((s) => runWhatIf(base, s))

  it('gives deltas against the reference for every other scenario', () => {
    const d = compareToReference(outs, 's1')
    expect(d.map((x) => x.scenarioId)).toEqual(['s2', 's3'])
    const two = d[0]
    expect(two.served).toBe(ok(outs[1]).metrics.served - ok(outs[0]).metrics.served)
    expect(two.distanceKm).toBeCloseTo(ok(outs[1]).metrics.distanceKm - ok(outs[0]).metrics.distanceKm, 9)
  })

  it('withholds the percentage when the scenarios serve different deliveries', () => {
    const two = compareToReference(outs, 's1')[0]
    expect(two.likeForLike).toBe(false)
    expect(two.distancePct).toBeNull()
    expect(two.note).toContain('not a like-for-like')
  })

  it('gives a percentage when both serve the same deliveries', () => {
    const three = compareToReference(outs, 's1')[1]
    expect(three.likeForLike).toBe(true)
    expect(three.distancePct).toBeCloseTo((three.distanceKm / ok(outs[0]).metrics.distanceKm) * 100, 9)
  })

  it('skips scenarios that were invalid and has no deltas for an unknown reference', () => {
    const withBad = [...outs, runWhatIf(base, mk('bad', 'Bad', []))]
    expect(compareToReference(withBad, 's1')).toHaveLength(2)
    expect(compareToReference(outs, 'nope')).toEqual([])
  })
})

describe('decision insights', () => {
  const costs = { perKmByType: { Van: 2, Truck: 3 }, fixedPerVehicle: 40 }
  const full = ok(runWhatIf(base, mk('full', 'Full fleet', base.vehicles, { costs })))
  const small = ok(runWhatIf(base, mk('small', 'Three vans', vans(3), { costs })))
  const bigger = ok(runWhatIf(base, mk('bigger', 'Five vehicles', [...base.vehicles, veh('VAN-04', 160)], { costs })))
  const insights = buildInsights([full, small, bigger])
  const text = insights.map((i) => i.text).join('\n')

  it('every insight cites the computed values it is based on', () => {
    expect(insights.length).toBeGreaterThan(2)
    for (const i of insights) expect(i.evidence.length).toBeGreaterThan(0)
  })

  it('says which scenario served more deliveries, with the real numbers', () => {
    expect(text).toContain('served the most deliveries (16 of 16)')
    expect(text).toContain(`Three vans served ${small.metrics.served}`)
  })

  it('explains an insufficient fleet from load against capacity', () => {
    expect(text).toContain('Total load 609 kg is above fleet capacity 480 kg: the fleet is too small')
  })

  it('does not rank a scenario that leaves deliveries unserved, and says so', () => {
    expect(text).toContain('only compared across scenarios that serve every delivery')
    expect(text).toContain('Three vans')
    const costLine = insights.find((i) => i.text.startsWith('Lowest estimated cost'))!
    expect(costLine.text).not.toContain('Three vans')
  })

  it('flags a cost saving that comes from serving fewer deliveries', () => {
    const cheap = ok(runWhatIf(base, mk('cheap', 'Three vans', vans(3), { costs: { fixedPerVehicle: 1000 } })))
    const dear = ok(runWhatIf(base, mk('dear', 'Full fleet', base.vehicles, { costs: { fixedPerVehicle: 1000 } })))
    const t = buildInsights([cheap, dear]).map((i) => i.text).join('\n')
    expect(cheap.metrics.served).toBeLessThan(dear.metrics.served)
    const total = (o: typeof cheap) => (o.metrics.cost.available ? o.metrics.cost.cost.total : Infinity)
    if (total(cheap) < total(dear)) expect(t).toContain('at the expense of coverage')
  })

  it('reports whether extra vehicles reduced distance or only lowered utilization', () => {
    const line = insights.find((i) => i.text.includes('has more vehicles than'))!
    expect(line).toBeDefined()
    expect(line.text).toMatch(/utilization/)
  })

  it('does not recommend anything when no scenario serves every delivery', () => {
    const a = ok(runWhatIf(base, mk('a', 'A', vans(2))))
    const b = ok(runWhatIf(base, mk('b', 'B', vans(3))))
    const t = buildInsights([a, b]).map((i) => i.text).join('\n')
    expect(t).toContain('No scenario serves every delivery, so none is recommended')
    expect(t).not.toContain('Lowest estimated cost')
  })

  it('says cost is not compared when assumptions are missing', () => {
    const a = ok(runWhatIf(base, mk('a', 'A', base.vehicles)))
    const b = ok(runWhatIf(base, mk('b', 'B', base.vehicles.slice(0, 3))))
    expect(buildInsights([a, b]).map((i) => i.text).join(' ')).toContain('Cost is not compared')
  })

  it('needs at least two valid scenarios', () => {
    expect(buildInsights([full])).toEqual([])
    expect(buildInsights([full, runWhatIf(base, mk('bad', 'Bad', []))])).toEqual([])
  })

  it('never uses the word "best"', () => {
    expect(text.toLowerCase()).not.toContain('best')
  })
})

describe('fleet editing', () => {
  const fleet = [veh('VAN-01', 160), veh('TRK-01', 320, 'Truck')]

  it('validates ids, types and capacities', () => {
    expect(validateFleet(fleet)).toEqual([])
    expect(validateFleet([veh('A', 1), veh('A', 2)])).toHaveLength(1)
    expect(validateFleet([veh('', 5)]).length).toBeGreaterThan(0)
    expect(validateFleet([{ id: 'A', type: 'Boat' as never, capacityKg: 5 }])[0].message).toContain('Van or Truck')
    for (const cap of [0, -1, NaN, Infinity]) expect(validateFleet([veh('A', cap)])[0].message).toContain('greater than zero')
  })

  it('adds a vehicle with the next free id and a chosen capacity', () => {
    const next = addVehicle(fleet, 'Van', 90)
    expect(next[2]).toEqual({ id: 'VAN-02', type: 'Van', capacityKg: 90 })
    expect(addVehicle(next, 'Truck')[3].id).toBe('TRK-02')
    expect(fleet).toHaveLength(2) // not mutated
  })

  it('fills gaps in the numbering', () => {
    expect(nextVehicleId('Van', [veh('VAN-02', 1)])).toBe('VAN-01')
  })

  it('duplicates a vehicle next to the original with a unique id', () => {
    const next = duplicateVehicle(fleet, 'TRK-01')
    expect(next.map((v) => v.id)).toEqual(['VAN-01', 'TRK-01', 'TRK-02'])
    expect(next[2].capacityKg).toBe(320)
    expect(duplicateVehicle(fleet, 'NOPE')).toBe(fleet)
  })

  it('removes and edits explicitly, without touching other vehicles', () => {
    expect(removeVehicle(fleet, 'VAN-01').map((v) => v.id)).toEqual(['TRK-01'])
    const edited = updateVehicle(fleet, 'VAN-01', { capacityKg: 200, type: 'Truck' })
    expect(edited[0]).toEqual({ id: 'VAN-01', type: 'Truck', capacityKg: 200 })
    expect(edited[1]).toBe(fleet[1])
    expect(fleet[0].capacityKg).toBe(160)
  })

  it('warns when a change makes deliveries infeasible, and does not block planning', () => {
    const ds = base.deliveries
    expect(fleetWarnings(base.vehicles, ds)).toEqual([])
    expect(fleetWarnings([veh('A', 10)], ds).join(' ')).toContain('weigh')
    expect(fleetWarnings(vans(3), ds).join(' ')).toContain('exceeds fleet capacity')
    expect(fleetWarnings([{ ...veh('A', 500), available: false }], ds)).toEqual(['No available vehicle: every delivery will be unassigned.'])
    expect(fleetWarnings([], [dlv('X', 'a', 1, { completed: true })])).toEqual([])
  })
})
