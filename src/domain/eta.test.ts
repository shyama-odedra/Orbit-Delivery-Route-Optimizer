import { describe, expect, it } from 'vitest'
import { evaluateAssignments, type Delivery } from '../engine'
import { DEFAULT_THRESHOLDS, assessCompleted, classifyRisk, compareEtas, computeRouteEta, summarizeRisk, validateThresholds } from './eta'
import { dlv, lineWorld, T0, veh } from './fixtures'
import { fromLocalInputValue, parseInstant, toIso } from './time'

// Line world: depot --13 km-- a --6.5 km-- b. Streets 26 km/h, default service 6 min.
//   depot -> a   30 min     a -> b   15 min     b -> depot   45 min (via a)
// Departure 08:00Z. Hand-computed:
//   A arrives 08:30, leaves 08:36.   B arrives 08:51, leaves 08:57.   Back at depot 09:42.
const iso = (min: number) => toIso(T0 + min * 60_000)
/** A route that visits the deliveries in exactly the order given. */
const route = (deliveries: Delivery[], order: string[] = deliveries.map((d) => d.id)) =>
  evaluateAssignments({ network: lineWorld(), depotId: 'depot', deliveries, vehicles: [veh('V1', 500)] }, [{ vehicleId: 'V1', stopIds: order }]).routes[0]

describe('ETA arithmetic with known durations', () => {
  const ds = [dlv('A', 'a', 1), dlv('B', 'b', 1)]
  const r = route(ds)
  const eta = computeRouteEta(r, ds, { startMs: T0 })

  it('uses the order it was given', () => {
    expect(r.stopIds).toEqual(['A', 'B'])
    expect(r.legs.map((l) => l.distanceKm)).toEqual([13, 6.5, 19.5])
  })

  it('accumulates travel and service time stop by stop', () => {
    const [a, b] = eta.stops
    expect(a.arrivalMs).toBe(T0 + 30 * 60_000)
    expect(a.departureMs).toBe(T0 + 36 * 60_000)
    expect(b.arrivalMs).toBe(T0 + 51 * 60_000) // 36 + 15, service time of A is included
    expect(b.departureMs).toBe(T0 + 57 * 60_000)
    expect([a.travelMin, a.serviceMin, b.travelMin]).toEqual([30, 6, 15])
  })

  it('returns to the depot and totals match the engine route', () => {
    expect(eta.returnMs).toBe(T0 + 102 * 60_000)
    expect(eta.totalMin).toBeCloseTo(102, 9)
    expect(eta.totalMin).toBeCloseTo(r.durationMin, 9)
    expect(eta.totalKm).toBeCloseTo(r.distanceKm, 9)
  })

  it('reports remaining distance and time after each stop', () => {
    expect(eta.stops[0].remainingKmAfter).toBeCloseTo(6.5 + 19.5, 9)
    expect(eta.stops[0].remainingMinAfter).toBeCloseTo(15 + 6 + 45, 9)
    expect(eta.stops[1].remainingKmAfter).toBeCloseTo(19.5, 9)
    expect(eta.stops[1].remainingMinAfter).toBeCloseTo(45, 9)
  })

  it('adds a configured per-stop buffer to every arrival', () => {
    const buffered = computeRouteEta(r, ds, { startMs: T0, bufferMinutesPerStop: 5 })
    expect(buffered.stops[0].arrivalMs - eta.stops[0].arrivalMs).toBe(5 * 60_000)
    expect(buffered.stops[1].arrivalMs - eta.stops[1].arrivalMs).toBe(10 * 60_000) // the buffer accumulates
  })

  it('uses a delivery-specific service time, which pushes every later arrival', () => {
    const slow = [dlv('A', 'a', 1, { serviceMinutes: 26 }), dlv('B', 'b', 1)]
    const e = computeRouteEta(route(slow), slow, { startMs: T0 })
    expect(e.stops[1].arrivalMs).toBe(T0 + (30 + 26 + 15) * 60_000)
  })

  it('shifts every time when the departure time changes', () => {
    const later = computeRouteEta(r, ds, { startMs: T0 + 3_600_000 })
    expect(later.stops[1].arrivalMs - eta.stops[1].arrivalMs).toBe(3_600_000)
  })

  it('rejects an invalid start time or buffer', () => {
    expect(() => computeRouteEta(r, ds, { startMs: NaN })).toThrow()
    expect(() => computeRouteEta(r, ds, { startMs: T0, bufferMinutesPerStop: -1 })).toThrow()
  })

  it('handles a route with no stops', () => {
    const empty = computeRouteEta({ ...r, stopIds: [], legs: [r.legs[0]] }, ds, { startMs: T0 })
    expect(empty.stops).toEqual([])
    expect(empty.returnMs).toBe(T0 + 30 * 60_000)
  })
})

describe('deadline slack, lateness and risk categories', () => {
  it('computes slack and lateness from known arrivals', () => {
    // A arrives 08:30, B arrives 08:51
    const ds = [dlv('A', 'a', 1, { deadline: iso(45) }), dlv('B', 'b', 1, { deadline: iso(50) })]
    const e = computeRouteEta(route(ds), ds, { startMs: T0 })
    const [a, b] = e.stops
    expect(a.slackMin).toBeCloseTo(15, 9) // 08:45 - 08:30
    expect(a.lateMin).toBe(0)
    expect(a.risk).toBe('watch') // 15 is not below the 15 min at-risk threshold, but is below 30
    expect(b.slackMin).toBeCloseTo(-1, 9) // 08:50 - 08:51
    expect(b.lateMin).toBeCloseTo(1, 9)
    expect(b.risk).toBe('late')
  })

  it('classifies at the documented thresholds', () => {
    expect(classifyRisk(-0.01)).toBe('late')
    expect(classifyRisk(0)).toBe('at-risk')
    expect(classifyRisk(14.99)).toBe('at-risk')
    expect(classifyRisk(15)).toBe('watch')
    expect(classifyRisk(29.99)).toBe('watch')
    expect(classifyRisk(30)).toBe('on-time')
  })

  it('respects configured thresholds', () => {
    expect(classifyRisk(40, { atRiskMinutes: 30, watchMinutes: 60 })).toBe('watch')
    expect(validateThresholds({ atRiskMinutes: 30, watchMinutes: 10 })).toHaveLength(1)
    expect(validateThresholds({ atRiskMinutes: -1, watchMinutes: NaN }).length).toBeGreaterThanOrEqual(2)
    expect(validateThresholds(DEFAULT_THRESHOLDS)).toEqual([])
  })

  it('does not rate a delivery that has no deadline', () => {
    const ds = [dlv('A', 'a', 1)]
    const s = computeRouteEta(route(ds), ds, { startMs: T0 }).stops[0]
    expect(s.risk).toBe('no-deadline')
    expect(s.slackMin).toBeNull()
    expect(s.lateMin).toBeNull()
  })

  it('flags an invalid deadline instead of guessing or crashing', () => {
    for (const bad of ['tomorrow', '2026-10-14T10:00:00', '2026-02-31T10:00:00Z', '']) {
      const ds = [dlv('A', 'a', 1, { deadline: bad })]
      const s = computeRouteEta(route(ds), ds, { startMs: T0 }).stops[0]
      expect(s.risk).toBe('invalid-deadline')
      expect(s.deadlineError).toBeTruthy()
      expect(s.slackMin).toBeNull()
    }
  })

  it('summarizes risk counts, total lateness and the worst slack', () => {
    const ds = [dlv('A', 'a', 1, { deadline: iso(45) }), dlv('B', 'b', 1, { deadline: iso(50) })]
    const s = summarizeRisk([computeRouteEta(route(ds), ds, { startMs: T0 })])
    expect(s).toMatchObject({ withDeadline: 2, late: 1, watch: 1, atRisk: 0, onTime: 0, invalid: 0 })
    expect(s.totalLateMin).toBeCloseTo(1, 9)
    expect(s.worstSlackMin).toBeCloseTo(-1, 9)
  })
})

describe('time parsing and time zones', () => {
  it('accepts Z and explicit offsets and treats them as the same instant', () => {
    const z = parseInstant('2026-10-14T05:00:00Z')
    const ist = parseInstant('2026-10-14T10:30:00+05:30')
    expect(z.ok && ist.ok && z.ms === ist.ms).toBe(true)
  })

  it('rejects a time without an offset, because it would silently mean local time', () => {
    const r = parseInstant('2026-10-14T10:30:00')
    expect(r.ok).toBe(false)
  })

  it('rejects impossible dates and out-of-range values', () => {
    for (const bad of ['2026-02-30T10:00:00Z', '2026-13-01T10:00:00Z', '2026-10-14T24:00:00Z', '2026-10-14T10:60:00Z', '2026-10-14T10:00:00+25:00', 'soon', '', null, 42]) {
      expect(parseInstant(bad).ok).toBe(false)
    }
  })

  it('accepts a leap day only in a leap year', () => {
    expect(parseInstant('2028-02-29T00:00:00Z').ok).toBe(true)
    expect(parseInstant('2027-02-29T00:00:00Z').ok).toBe(false)
  })

  it('converts a datetime-local value to an unambiguous UTC instant', () => {
    const r = fromLocalInputValue('2026-10-14T10:30')
    expect(r.ok).toBe(true)
    expect(parseInstant(r.ok ? r.iso : '').ok).toBe(true)
    expect(fromLocalInputValue('2026-10-14').ok).toBe(false)
  })
})

describe('completed deliveries', () => {
  it('are not judged late just because their deadline has passed', () => {
    const a = assessCompleted(dlv('A', 'a', 1, { completed: true, deadline: iso(-60) }))
    expect(a.risk).toBe('completed')
    expect(a.lateMin).toBeNull()
  })

  it('are late only when a real completion time proves it', () => {
    expect(assessCompleted(dlv('A', 'a', 1, { completed: true, deadline: iso(10), completedAt: iso(25) }))).toMatchObject({ risk: 'late', lateMin: 15 })
    expect(assessCompleted(dlv('A', 'a', 1, { completed: true, deadline: iso(10), completedAt: iso(5) })).risk).toBe('completed')
  })

  it('do not guess when the completion time is invalid', () => {
    const a = assessCompleted(dlv('A', 'a', 1, { completed: true, deadline: iso(10), completedAt: 'yesterday' }))
    expect(a.risk).toBe('completed')
    expect(a.note).toContain('not judged')
  })
})

describe('ETA after a route change', () => {
  const ds = [dlv('A', 'a', 1, { deadline: iso(45) }), dlv('B', 'b', 1, { deadline: iso(80) })]
  // Before: depot, A, B, depot.   After: depot, B, A, depot.
  const before = [computeRouteEta(route(ds, ['A', 'B']), ds, { startMs: T0 })]
  const after = [computeRouteEta(route(ds, ['B', 'A']), ds, { startMs: T0 })]

  it('recomputes downstream arrivals from the new order', () => {
    // B first: depot -> b = 45 min, serve 6, b -> a = 15, so A arrives at 66.
    expect(after[0].stops[0].arrivalMs).toBe(T0 + 45 * 60_000)
    expect(after[0].stops[1].arrivalMs).toBe(T0 + 66 * 60_000)
  })

  it('reports which deliveries became riskier or safer, with the arrival shift', () => {
    const changes = compareEtas(before, after)
    const a = changes.find((c) => c.deliveryId === 'A')!
    const b = changes.find((c) => c.deliveryId === 'B')!
    expect(a.arrivalShiftMin).toBeCloseTo(36, 9) // 30 -> 66
    expect(a.riskBefore).toBe('watch') // slack 15
    expect(a.riskAfter).toBe('late') // slack -21
    expect(a.direction).toBe('riskier')
    expect(b.arrivalShiftMin).toBeCloseTo(-6, 9) // 51 -> 45
    expect(b.riskBefore).toBe('watch') // slack 29
    expect(b.riskAfter).toBe('on-time') // slack 35
    expect(b.direction).toBe('safer')
  })

  it('never changes a deadline', () => {
    expect(after[0].stops.map((s) => s.deadlineMs)).toEqual([T0 + 80 * 60_000, T0 + 45 * 60_000])
  })

  it('marks deliveries that appear or disappear', () => {
    const only = [computeRouteEta(route(ds, ['A']), ds, { startMs: T0 })]
    expect(compareEtas(before, only).find((x) => x.deliveryId === 'B')!.direction).toBe('dropped')
    expect(compareEtas(only, before).find((x) => x.deliveryId === 'B')!.direction).toBe('new')
  })
})
