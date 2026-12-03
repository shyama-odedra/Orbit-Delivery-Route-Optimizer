import { describe, expect, it } from 'vitest'
import { OFFLINE_AFTER_MS, ageText, gpsStatus } from './vehicleStatus'

describe('gpsStatus', () => {
  it('no report is no-data', () => {
    expect(gpsStatus({ freshness: 'no-data', ageMs: null })).toBe('no-data')
  })
  it('a recent report is live', () => {
    expect(gpsStatus({ freshness: 'live', ageMs: 4_000 })).toBe('live')
  })
  it('a report past the stale limit is stale, and offline after five minutes', () => {
    expect(gpsStatus({ freshness: 'stale', ageMs: 90_000 })).toBe('stale')
    expect(gpsStatus({ freshness: 'stale', ageMs: OFFLINE_AFTER_MS })).toBe('stale')
    expect(gpsStatus({ freshness: 'stale', ageMs: OFFLINE_AFTER_MS + 1 })).toBe('offline')
  })
})

describe('ageText', () => {
  it('formats seconds, minutes, hours and never', () => {
    expect(ageText(null)).toBe('never')
    expect(ageText(-500)).toBe('0 s ago')
    expect(ageText(12_000)).toBe('12 s ago')
    expect(ageText(180_000)).toBe('3 min ago')
    expect(ageText(3 * 3600_000)).toBe('3 h ago')
  })
})
