import { describe, expect, it } from 'vitest'
import { MockTelemetryAdapter } from './mockTelemetryAdapter'
import { TelemetryService, TelemetryStore, type ServiceDeps } from './telemetryIngest'
import type { VehiclePositionReport } from './vehicleTelemetry'

const NOW = Date.parse('2026-10-14T08:00:00Z')
const at = (secondsFromNow: number) => new Date(NOW + secondsFromNow * 1000).toISOString()

/** A clock and timers that only move when the test says so. */
function fakeTime() {
  let now = NOW
  const timers = new Map<number, { fn: () => void; every: number; next: number }>()
  let nextId = 1
  return {
    now: () => now,
    advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = [...timers.values()].filter((t) => t.next <= end).sort((a, b) => a.next - b.next)[0]
        if (!due) break
        now = due.next
        due.next += due.every
        due.fn()
      }
      now = end
    },
    deps: (): ServiceDeps & { activeTimers: () => number } => ({
      now: () => now,
      setInterval: (fn, every) => {
        const id = nextId++
        timers.set(id, { fn, every, next: now + every })
        return id
      },
      clearInterval: (h) => void timers.delete(h as number),
      activeTimers: () => timers.size,
    }),
  }
}

const report = (over: Partial<VehiclePositionReport> = {}): VehiclePositionReport => ({
  vehicleId: 'VAN-01',
  latitude: 1.5,
  longitude: 2.5,
  recordedAt: at(0),
  source: 'mock',
  ...over,
})

function setup(staleAfterMs = 60_000) {
  const t = fakeTime()
  const store = new TelemetryStore({ knownVehicleIds: () => ['VAN-01', 'VAN-02'], now: t.now, staleAfterMs })
  return { t, store }
}

describe('report validation', () => {
  it('accepts a valid report and exposes it as live', () => {
    const { store } = setup()
    expect(store.ingest(report({ speedKph: 30, headingDeg: 90, accuracyM: 8 }))).toEqual({ accepted: true })
    const v = store.snapshot().find((x) => x.vehicleId === 'VAN-01')!
    expect(v.freshness).toBe('live')
    expect(v.report).toMatchObject({ latitude: 1.5, longitude: 2.5, speedKph: 30, headingDeg: 90, accuracyM: 8 })
    expect(v.ageMs).toBe(0)
  })

  const invalidCoordinateCases: [string, Partial<VehiclePositionReport>][] = [
    ['latitude above 90', { latitude: 90.5 }],
    ['latitude below -90', { latitude: -91 }],
    ['longitude above 180', { longitude: 181 }],
    ['NaN latitude', { latitude: NaN }],
    ['infinite longitude', { longitude: Infinity }],
    ['string coordinates', { latitude: '1.5' as unknown as number }],
  ]
  it.each(invalidCoordinateCases)('rejects %s as invalid coordinates', (_n, over) => {
    const { store } = setup()
    const r = store.ingest(report(over))
    expect(r).toMatchObject({ accepted: false, reason: 'invalid-coordinates' })
    expect(store.snapshot()[0].report).toBeNull()
  })

  it('rejects reports for vehicles that are not in the fleet', () => {
    const { store } = setup()
    expect(store.ingest(report({ vehicleId: 'GHOST' }))).toMatchObject({ accepted: false, reason: 'unknown-vehicle' })
    expect(store.snapshot().map((v) => v.vehicleId)).toEqual(['VAN-01', 'VAN-02']) // the ghost did not appear
  })

  it('rejects malformed input of every shape', () => {
    const { store } = setup()
    for (const bad of [null, undefined, 42, 'text', []]) expect(store.ingest(bad).accepted).toBe(false)
    expect(store.ingest(report({ vehicleId: '' }))).toMatchObject({ reason: 'invalid-vehicle-id' })
    expect(store.ingest(report({ source: 'carrier-pigeon' as never }))).toMatchObject({ reason: 'invalid-source' })
    expect(store.accepted).toBe(0)
  })

  it('rejects timestamps without an offset, impossible dates, and missing timestamps', () => {
    const { store } = setup()
    for (const recordedAt of ['2026-10-14T08:00:00', '2026-02-30T08:00:00Z', 'now', '', undefined as unknown as string]) {
      expect(store.ingest(report({ recordedAt }))).toMatchObject({ accepted: false, reason: 'invalid-timestamp' })
    }
  })

  it('rejects out-of-range optional fields', () => {
    const { store } = setup()
    expect(store.ingest(report({ speedKph: -5 }))).toMatchObject({ reason: 'invalid-field' })
    expect(store.ingest(report({ headingDeg: 360 }))).toMatchObject({ reason: 'invalid-field' })
    expect(store.ingest(report({ accuracyM: -1 }))).toMatchObject({ reason: 'invalid-field' })
  })
})

describe('time rules', () => {
  it('rejects a report that is already stale when it arrives', () => {
    const { store } = setup()
    expect(store.ingest(report({ recordedAt: at(-61) }))).toMatchObject({ accepted: false, reason: 'stale' })
    expect(store.ingest(report({ recordedAt: at(-60) })).accepted).toBe(true) // exactly at the limit is still fresh
  })

  it('rejects a report timestamped in the future beyond the skew tolerance', () => {
    const { store } = setup()
    expect(store.ingest(report({ recordedAt: at(30) }))).toMatchObject({ reason: 'future-timestamp' })
    expect(store.ingest(report({ recordedAt: at(3) })).accepted).toBe(true) // within 5 s of skew
  })

  it('rejects duplicates and out-of-order reports, and keeps the newest', () => {
    const { store } = setup()
    expect(store.ingest(report({ recordedAt: at(-10), latitude: 1 })).accepted).toBe(true)
    expect(store.ingest(report({ recordedAt: at(-5), latitude: 2 })).accepted).toBe(true)
    expect(store.ingest(report({ recordedAt: at(-5), latitude: 3 }))).toMatchObject({ reason: 'duplicate' })
    expect(store.ingest(report({ recordedAt: at(-8), latitude: 4 }))).toMatchObject({ reason: 'out-of-order' })
    expect(store.snapshot()[0].report!.latitude).toBe(2)
    expect(store.accepted).toBe(2)
  })

  it('keeps independent timelines per vehicle', () => {
    const { store } = setup()
    store.ingest(report({ vehicleId: 'VAN-01', recordedAt: at(-1) }))
    expect(store.ingest(report({ vehicleId: 'VAN-02', recordedAt: at(-30) })).accepted).toBe(true)
  })

  it('turns a stored report stale as time passes, and reports no-data for silent vehicles', () => {
    const { store, t } = setup()
    store.ingest(report())
    expect(store.snapshot()[0].freshness).toBe('live')
    t.advance(61_000)
    const [v1, v2] = store.snapshot()
    expect(v1.freshness).toBe('stale')
    expect(v1.ageMs).toBe(61_000)
    expect(v2.freshness).toBe('no-data')
  })
})

describe('bad reports do not corrupt state', () => {
  it('leaves the snapshot and counters of accepted data untouched', () => {
    const { store } = setup()
    store.ingest(report({ latitude: 7 }))
    const before = JSON.stringify(store.snapshot())
    const acceptedBefore = store.accepted
    for (const bad of [report({ latitude: 999 }), report({ vehicleId: 'GHOST' }), report({ recordedAt: at(-500) }), report({ recordedAt: at(-30), latitude: 1 }), null])
      store.ingest(bad)
    expect(JSON.stringify(store.snapshot())).toBe(before)
    expect(store.accepted).toBe(acceptedBefore)
    expect(store.totalRejected()).toBe(5)
    expect(store.rejections['invalid-coordinates']).toBe(1)
    expect(store.rejections['unknown-vehicle']).toBe(1)
  })

  it('does not change the vehicle list it was given', () => {
    const fleet = ['VAN-01']
    const store = new TelemetryStore({ knownVehicleIds: () => fleet, now: () => NOW })
    store.ingest(report({ vehicleId: 'NEW-99' }))
    expect(fleet).toEqual(['VAN-01'])
  })
})

describe('connection lifecycle', () => {
  const connected = () => {
    const { t, store } = setup()
    const deps = t.deps()
    const service = new TelemetryService(store, deps)
    const adapter = new MockTelemetryAdapter()
    return { t, store, service, adapter, deps }
  }

  it('starts as not configured: no vehicle is marked connected to anything', () => {
    const { service, store } = connected()
    expect(service.getState()).toMatchObject({ status: 'not-configured', adapterId: null, realSource: false })
    expect(store.snapshot().every((v) => v.report === null)).toBe(true)
  })

  it('subscribes, ingests pushed reports, and labels the mock as not a real source', () => {
    const { service, adapter, store } = connected()
    service.connect(adapter)
    expect(service.getState()).toMatchObject({ status: 'connected', adapterId: 'mock', realSource: false })
    adapter.push(report({ latitude: 3 }))
    expect(store.snapshot()[0].report!.latitude).toBe(3)
  })

  it('marks an adapter other than the mock as a real source', () => {
    const { service, deps } = connected()
    void deps
    const real = { id: 'acme-telematics', label: 'Acme', subscribe: () => () => undefined }
    service.connect(real)
    expect(service.getState().realSource).toBe(true)
  })

  it('unsubscribes, stops its timer, and ignores late reports after disconnect', () => {
    const { service, adapter, store, deps } = connected()
    service.connect(adapter)
    expect(adapter.activeSubscriptions).toBe(1)
    expect(deps.activeTimers()).toBe(1)
    service.disconnect()
    expect(adapter.activeSubscriptions).toBe(0)
    expect(adapter.unsubscribeCalls).toBe(1)
    expect(deps.activeTimers()).toBe(0)
    expect(service.getState().status).toBe('disconnected')
    adapter.push(report())
    expect(store.accepted).toBe(0)
  })

  it('disconnect is safe to repeat and releases only once', () => {
    const { service, adapter } = connected()
    service.connect(adapter)
    service.disconnect()
    service.disconnect()
    expect(adapter.unsubscribeCalls).toBe(1)
  })

  it('releases the previous adapter when a new one connects', () => {
    const { service, adapter, deps } = connected()
    const second = new MockTelemetryAdapter()
    service.connect(adapter)
    service.connect(second)
    expect(adapter.activeSubscriptions).toBe(0)
    expect(second.activeSubscriptions).toBe(1)
    expect(deps.activeTimers()).toBe(1) // not two timers
  })

  it('handles a source error: reports it, releases everything, does not keep listening', () => {
    const { service, adapter, deps, store } = connected()
    service.connect(adapter)
    adapter.fail(new Error('socket closed'))
    expect(service.getState()).toMatchObject({ status: 'error', lastError: 'socket closed' })
    expect(adapter.activeSubscriptions).toBe(0)
    expect(deps.activeTimers()).toBe(0)
    adapter.push(report())
    expect(store.accepted).toBe(0)
  })

  it('reports an error if the adapter cannot subscribe at all', () => {
    const { service } = connected()
    service.connect({
      id: 'broken',
      label: 'Broken',
      subscribe: () => {
        throw new Error('no credentials')
      },
    })
    expect(service.getState()).toMatchObject({ status: 'error', lastError: 'no credentials' })
  })

  it('goes silent when nothing arrives, and recovers on the next valid report', () => {
    const { service, adapter, t } = connected()
    service.connect(adapter)
    t.advance(150_000) // silence limit is 2 x 60 s
    expect(service.getState().status).toBe('silent')
    adapter.push(report({ recordedAt: new Date(t.now()).toISOString() }))
    expect(service.getState().status).toBe('connected')
  })

  it('does not go silent while valid reports keep arriving', () => {
    const { service, adapter, t } = connected()
    service.connect(adapter)
    for (let i = 0; i < 6; i++) {
      t.advance(30_000)
      adapter.push(report({ recordedAt: new Date(t.now()).toISOString() }))
    }
    expect(service.getState().status).toBe('connected')
  })

  it('notifies subscribers and stops notifying after they unsubscribe', () => {
    const { service, adapter } = connected()
    let n = 0
    const off = service.subscribe(() => n++)
    service.connect(adapter)
    const afterConnect = n
    expect(afterConnect).toBeGreaterThan(0)
    off()
    adapter.push(report())
    expect(n).toBe(afterConnect)
  })
})
