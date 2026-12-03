import { describe, expect, it } from 'vitest'
import { evaluateAssignments } from '../engine'
import { dlv, lineWorld, veh } from './fixtures'
import { buildTimeline, simulateRoute } from './trackingSim'

// depot(x=0) --13 km, 30 min-- a(x=100) --6.5 km, 15 min-- b(x=200). Service 6 min.
// Timeline: drive 0-30, serve A 30-36, drive 36-51, serve B 51-57, drive back 57-102.
const net = lineWorld()
const ds = [dlv('A', 'a', 1), dlv('B', 'b', 1)]
const route = evaluateAssignments({ network: net, depotId: 'depot', deliveries: ds, vehicles: [veh('V1', 100)] }, [{ vehicleId: 'V1', stopIds: ['A', 'B'] }]).routes[0]
const at = (min: number) => simulateRoute(route, net, ds, min)

describe('simulated timeline', () => {
  it('agrees with the engine about total distance and duration', () => {
    const t = buildTimeline(route, net, ds)
    expect(t.totalKm).toBeCloseTo(route.distanceKm, 9)
    expect(t.totalMin).toBeCloseTo(route.durationMin, 9)
    expect(t.totalMin).toBeCloseTo(102, 9)
  })

  it('refuses a route that uses a road which does not exist', () => {
    const broken = { ...route, legs: [{ ...route.legs[0], nodePath: ['depot', 'b'] }, ...route.legs.slice(1)] }
    expect(() => buildTimeline(broken, net, ds)).toThrow()
  })
})

describe('simulated position, heading and progress', () => {
  it('is labelled simulated at every moment', () => {
    for (const m of [0, 15, 30, 40, 200]) expect(at(m).source).toBe('simulated')
  })

  it('starts at the depot, not yet moving', () => {
    const s = at(0)
    expect(s.phase).toBe('not-started')
    expect([s.x, s.y]).toEqual([0, 0])
    expect(s.progress).toBe(0)
    expect(s.kmDriven).toBe(0)
    expect(s.nextStopId).toBe('A')
  })

  it('interpolates along the road: halfway to A at 15 minutes', () => {
    const s = at(15)
    expect(s.phase).toBe('driving')
    expect(s.x).toBeCloseTo(50, 9)
    expect(s.kmDriven).toBeCloseTo(6.5, 9)
    expect(s.remainingKm).toBeCloseTo(39 - 6.5, 9)
    expect(s.headingDeg).toBeCloseTo(90, 9) // east on the schematic map
    expect(s.lastNodeId).toBe('depot')
    expect(s.progress).toBeCloseTo(15 / 102, 9)
  })

  it('serves a stop on arrival: A is current during 30-36, then complete', () => {
    const during = at(33)
    expect(during).toMatchObject({ phase: 'servicing', currentStopId: 'A', nextStopId: 'B', lastNodeId: 'a' })
    expect(during.completedStopIds).toEqual([])
    const after = at(36)
    expect(after.completedStopIds).toEqual(['A'])
    expect(after.completedAtMin.A).toBeCloseTo(36, 9)
    expect(after.nextStopId).toBe('B')
  })

  it('reports the last node reached while between stops', () => {
    expect(at(45).lastNodeId).toBe('a')
    expect(at(45).x).toBeGreaterThan(100)
    expect(at(45).x).toBeLessThan(200)
  })

  it('heads back west after the last delivery', () => {
    const s = at(80)
    expect(s.phase).toBe('driving')
    expect(s.completedStopIds).toEqual(['A', 'B'])
    expect(s.nextStopId).toBeNull()
    expect(s.headingDeg).toBeCloseTo(270, 9)
  })

  it('finishes at the depot and clamps time outside the route', () => {
    const end = at(5000)
    expect(end.phase).toBe('finished')
    expect([end.x, end.y]).toEqual([0, 0])
    expect(end.progress).toBe(1)
    expect(end.remainingKm).toBeCloseTo(0, 9)
    expect(at(-10).elapsedMin).toBe(0)
  })

  it('never reports negative or NaN values anywhere along the route', () => {
    for (let m = 0; m <= 110; m += 0.5) {
      const s = at(m)
      for (const v of [s.x, s.y, s.kmDriven, s.remainingKm, s.progress]) expect(Number.isFinite(v)).toBe(true)
      expect(s.remainingKm).toBeGreaterThanOrEqual(0)
    }
  })

  it('is deterministic', () => {
    expect(JSON.stringify(at(42))).toBe(JSON.stringify(at(42)))
  })
})
