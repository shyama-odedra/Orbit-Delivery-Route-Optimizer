import { describe, expect, it } from 'vitest'
import type { VehiclePositionReport } from '../location/vehicleTelemetry'
import { DEFAULT_DEVIATION, assessDeviation, distanceToPathM, haversineM, type GeoPoint } from './deviation'

const NOW = Date.parse('2026-10-14T08:00:00Z')
// A planned path running due east along the equator for about 1.1 km.
const path: GeoPoint[] = [{ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0.01 }]
const R = (secondsAgo: number, latitude: number, longitude = 0.005, extra: Partial<VehiclePositionReport> = {}): VehiclePositionReport => ({
  vehicleId: 'VAN-01', latitude, longitude, recordedAt: new Date(NOW - secondsAgo * 1000).toISOString(), source: 'mock', ...extra,
})
// 0.002 degrees of latitude is about 222 m north of the path. 0.0005 is about 55 m.
const FAR = 0.002
const NEAR = 0.0005

describe('geographic distances', () => {
  it('haversine matches the known length of a degree (about 111.2 km)', () => {
    expect(haversineM({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 }) / 1000).toBeCloseTo(111.195, 1)
    expect(haversineM({ latitude: 10, longitude: 20 }, { latitude: 10, longitude: 20 })).toBe(0)
  })

  it('measures distance to the nearest point on the path, not to its vertices', () => {
    const d = distanceToPathM({ latitude: FAR, longitude: 0.005 }, path)
    expect(d).toBeGreaterThan(215)
    expect(d).toBeLessThan(230) // straight-line distance to the vertices would be about 560 m
  })

  it('clamps to the end of the path beyond its ends', () => {
    const d = distanceToPathM({ latitude: 0, longitude: 0.011 }, path)
    expect(d).toBeCloseTo(haversineM({ latitude: 0, longitude: 0.01 }, { latitude: 0, longitude: 0.011 }), -1)
  })
})

describe('deviation assessment', () => {
  const assess = (reports: VehiclePositionReport[], p: GeoPoint[] | null = path, config = DEFAULT_DEVIATION) => assessDeviation(reports, p, NOW, 60_000, config)

  it('is unavailable, with a reason, when the route has no geographic coordinates', () => {
    for (const p of [null, [], [{ latitude: 0, longitude: 0 }]]) {
      const a = assess([R(5, 0)], p)
      expect(a.status).toBe('unavailable')
      expect('reason' in a && a.reason).toContain('schematic')
    }
  })

  it('says there is nothing to judge when there are no valid, fresh reports', () => {
    expect(assess([]).status).toBe('no-valid-reports')
    expect(assess([R(120, FAR)]).status).toBe('no-valid-reports') // stale
    expect(assess([R(5, 95)]).status).toBe('no-valid-reports') // invalid coordinates
    expect(assess([R(-30, FAR)]).status).toBe('no-valid-reports') // from the future
  })

  it('is on-route within the threshold', () => {
    const a = assess([R(10, NEAR), R(5, NEAR)])
    expect(a).toMatchObject({ status: 'on-route', consecutiveOffRoute: 0 })
  })

  it('does not call one or two stray reports a deviation', () => {
    expect(assess([R(10, NEAR), R(5, FAR)])).toMatchObject({ status: 'monitoring', consecutiveOffRoute: 1 })
    expect(assess([R(15, NEAR), R(10, FAR), R(5, FAR)])).toMatchObject({ status: 'monitoring', consecutiveOffRoute: 2 })
  })

  it('declares a sustained deviation after the required consecutive reports', () => {
    const a = assess([R(20, NEAR), R(15, FAR), R(10, FAR), R(5, FAR)])
    expect(a).toMatchObject({ status: 'sustained-deviation', consecutiveOffRoute: 3 })
    expect('explanation' in a && a.explanation).toContain('3 consecutive')
  })

  it('resets the count when the vehicle returns to the route', () => {
    expect(assess([R(20, FAR), R(15, FAR), R(10, FAR), R(5, NEAR)])).toMatchObject({ status: 'on-route', consecutiveOffRoute: 0 })
  })

  it('ignores stale and invalid reports when counting', () => {
    const a = assess([R(300, FAR), R(10, FAR), R(8, 95), R(5, FAR)]) // one stale, one invalid, two valid off-route
    expect(a).toMatchObject({ status: 'monitoring', consecutiveOffRoute: 2 })
  })

  it('orders reports by their timestamps, not by the order they were passed in', () => {
    const a = assess([R(5, NEAR), R(20, FAR), R(15, FAR), R(10, FAR)])
    expect(a.status).toBe('on-route') // the newest report is near the path
  })

  it('honours a configured threshold and count', () => {
    expect(assess([R(5, NEAR)], path, { thresholdM: 20, consecutiveReports: 1 }).status).toBe('sustained-deviation')
    expect(assess([R(5, FAR)], path, { thresholdM: 500, consecutiveReports: 1 }).status).toBe('on-route')
  })

  it('refuses invalid settings rather than guessing', () => {
    expect(assess([R(5, FAR)], path, { thresholdM: 0, consecutiveReports: 3 }).status).toBe('unavailable')
    expect(assess([R(5, FAR)], path, { thresholdM: 100, consecutiveReports: 0 }).status).toBe('unavailable')
    expect(assess([R(5, FAR)], path, { thresholdM: 100, consecutiveReports: 1.5 }).status).toBe('unavailable')
  })
})
