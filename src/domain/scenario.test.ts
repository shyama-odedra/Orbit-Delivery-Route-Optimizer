import { describe, expect, it } from 'vitest'
import { applyEvent, buildUrgentDelivery, createSession, eventKey, resetSession, sessionTotals } from './scenario'
import { lineState, dlv, sampleState, veh } from './fixtures'

const base = sampleState(4)

describe('crisis session', () => {
  it('keeps the base immutable: it cannot even be written to', () => {
    const s = createSession(base)
    expect(() => {
      s.base.vehicles[0].capacityKg = 1
    }).toThrow()
    expect(() => {
      s.base.plan.routes.length = 0
    }).toThrow()
  })

  it('does not alias the caller’s data', () => {
    const s = createSession(base)
    expect(s.base).not.toBe(base)
    expect(JSON.stringify(s.base)).toBe(JSON.stringify(base))
  })

  it('applies an event without touching the original plan', () => {
    const before = JSON.stringify(base)
    const s0 = createSession(base)
    const baseSnapshot = JSON.stringify(s0.base)
    const out = applyEvent(s0, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(JSON.stringify(out.session.base)).toBe(baseSnapshot)
    expect(out.session.base).toBe(s0.base)
    expect(JSON.stringify(base)).toBe(before)
    expect(out.session.steps).toHaveLength(1)
    expect(s0.steps).toHaveLength(0) // the previous session value is unchanged too
    expect(out.session.current).not.toBe(out.session.base)
    expect(out.session.current.vehicles.find((v) => v.id === 'VAN-02')!.available).toBe(false)
    expect(out.session.base.vehicles.find((v) => v.id === 'VAN-02')!.available).toBeUndefined()
  })

  it('recomputes metrics from the real engine for each event', () => {
    const out = applyEvent(createSession(base), { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    if (!out.ok) throw new Error('expected success')
    const r = out.step.result
    expect(r.after.metrics.deliveriesAssigned).toBe(16)
    expect(r.after.metrics.totalDistanceKm).not.toBeCloseTo(r.before.metrics.totalDistanceKm, 3)
    const t = sessionTotals(out.session)
    expect(t).toMatchObject({ stepsApplied: 1, originalServed: 16, currentServed: 16 })
    expect(t.currentKm).toBeCloseTo(r.after.metrics.totalDistanceKm, 9)
    expect(t.originalRemainingKm).toBeCloseTo(base.plan.metrics.totalDistanceKm, 9)
  })

  it('refuses the same event twice, with a clear message, and leaves the session as it was', () => {
    const first = applyEvent(createSession(base), { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    if (!first.ok) throw new Error('expected success')
    const again = applyEvent(first.session, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    expect(again.ok).toBe(false)
    expect(!again.ok && again.error).toContain('already applied')
    // A breakdown and "unavailable" are the same effect on the same vehicle.
    expect(applyEvent(first.session, { kind: 'vehicle-unavailable', vehicleId: 'VAN-02' }, 0).ok).toBe(false)
    expect(first.session.steps).toHaveLength(1)
  })

  it('treats different events as different', () => {
    expect(eventKey({ kind: 'breakdown', vehicleId: 'A' })).not.toBe(eventKey({ kind: 'breakdown', vehicleId: 'B' }))
    expect(eventKey({ kind: 'capacity-reduction', vehicleId: 'A', newCapacityKg: 50 })).not.toBe(eventKey({ kind: 'capacity-reduction', vehicleId: 'A', newCapacityKg: 60 }))
  })

  it('reports an invalid event as a failure and does not change the session', () => {
    const s = createSession(base)
    const out = applyEvent(s, { kind: 'breakdown', vehicleId: 'GHOST' }, 0)
    expect(out.ok).toBe(false)
    expect(!out.ok && out.issues[0]).toContain('GHOST')
  })

  it('composes events: the second builds on the world left by the first', () => {
    const s0 = createSession(base)
    const a = applyEvent(s0, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    if (!a.ok) throw new Error('expected success')
    const urgent = buildUrgentDelivery(a.session.current, { nodeId: base.deliveries[0].nodeId, weightKg: 10 })
    const b = applyEvent(a.session, { kind: 'urgent-delivery', delivery: urgent }, 0)
    if (!b.ok) throw new Error('expected success')
    expect(b.session.steps.map((x) => x.index)).toEqual([1, 2])
    expect(b.step.result.after.routes.map((x) => x.vehicleId)).not.toContain('VAN-02') // VAN-02 stays out
    expect(b.step.result.after.servedIds).toContain(urgent.id)
    expect(b.step.result.before.metrics.totalDistanceKm).toBeCloseTo(a.step.result.after.metrics.totalDistanceKm, 6)
  })

  it('resets to the original plan with no steps, and can start again', () => {
    const a = applyEvent(createSession(base), { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)
    if (!a.ok) throw new Error('expected success')
    const reset = resetSession(a.session)
    expect(reset.steps).toHaveLength(0)
    expect(reset.current).toBe(reset.base)
    expect(JSON.stringify(reset.current)).toBe(JSON.stringify(base))
    expect(applyEvent(reset, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0).ok).toBe(true) // allowed again after reset
  })

  it('is reproducible: the same events always give the same plan', () => {
    const run = () => {
      const a = applyEvent(createSession(base), { kind: 'breakdown', vehicleId: 'VAN-01' }, 30)
      if (!a.ok) throw new Error('expected success')
      return JSON.stringify(a.step.result.after.routes)
    }
    expect(run()).toBe(run())
  })

  it('does not advance the world to a plan that breaks a rule', () => {
    const s = createSession(lineState([veh('ONLY', 100)], [dlv('A', 'a', 5)]))
    const out = applyEvent(s, { kind: 'breakdown', vehicleId: 'ONLY' }, 0)
    expect(out.ok).toBe(true)
    if (out.ok) {
      expect(out.step.result.status).toBe('failed')
      expect(out.step.result.violations).toEqual([]) // it failed for want of a vehicle, not by breaking a rule
    }
  })

  it('numbers urgent deliveries deterministically', () => {
    const urgent = buildUrgentDelivery(base, { nodeId: base.deliveries[0].nodeId, weightKg: 10 })
    expect(urgent.id).toBe('URG-001')
    expect(urgent.priority).toBe('high')
    const next = buildUrgentDelivery({ ...base, deliveries: [...base.deliveries, urgent] }, { nodeId: base.deliveries[0].nodeId, weightKg: 10 })
    expect(next.id).toBe('URG-002')
  })
})

import { describeImpact } from './scenario'

describe('impact preview', () => {
  const state = sampleState(4)
  it('names the broken vehicle’s remaining deliveries and weight, from the plan', () => {
    const route = state.plan.routes.find((r) => r.vehicleId === 'VAN-02')!
    const kg = route.stopIds.reduce((n, id) => n + state.deliveries.find((d) => d.id === id)!.weightKg, 0)
    const text = describeImpact(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0).join(' ')
    expect(text).toContain(`VAN-02 still has ${route.stopIds.length} deliveries (${kg} kg)`)
    for (const id of route.stopIds) expect(text).toContain(id)
  })

  it('counts completed deliveries at the chosen minute', () => {
    const at0 = describeImpact(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 0)[0]
    const at30 = describeImpact(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 30)[0]
    expect(at0).toContain('0 deliveries are already completed')
    expect(at30).not.toContain(' 0 deliveries are already completed')
  })

  it('says when a vehicle has nothing left to do', () => {
    expect(describeImpact(state, { kind: 'breakdown', vehicleId: 'VAN-02' }, 500).join(' ')).toContain('nothing left to deliver')
  })

  it('compares a reduced capacity with the remaining load', () => {
    const text = describeImpact(state, { kind: 'capacity-reduction', vehicleId: 'VAN-01', newCapacityKg: 100 }, 0).join(' ')
    expect(text).toContain('157 kg')
    expect(text).toContain('57 kg over the new limit')
  })

  it('says which routes use a road about to be closed, and when none does', () => {
    const route = state.plan.routes[0]
    const [a, b] = route.nodePath
    const edge = state.network.edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))!
    expect(describeImpact(state, { kind: 'road-closure', edgeId: edge.id }, 0).join(' ')).toContain(route.vehicleId)
    const unused = state.network.edges.find((e) => !state.plan.routes.some((r) => r.nodePath.some((n, i) => i > 0 && ((r.nodePath[i - 1] === e.from && n === e.to) || (r.nodePath[i - 1] === e.to && n === e.from)))))!
    expect(describeImpact(state, { kind: 'road-closure', edgeId: unused.id }, 0).join(' ')).toContain('No current route uses')
  })

  it('does not predict outcomes: it never claims a result', () => {
    for (const line of describeImpact(state, { kind: 'urgent-delivery', delivery: buildUrgentDelivery(state, { nodeId: state.deliveries[0].nodeId, weightKg: 10 }) }, 0)) expect(line).not.toMatch(/will be served|saves|handled/)
  })
})
