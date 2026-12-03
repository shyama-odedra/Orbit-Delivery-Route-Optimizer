import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BackendTelemetryAdapter } from './backendAdapter'
import { TelemetryService, TelemetryStore } from './telemetryIngest'

const NOW = Date.parse('2026-10-31T10:00:00Z')
const pos = (vehicleId: string, ageSec: number, extra: object = {}) => ({
  vehicleId,
  latitude: 22.3,
  longitude: 73.18,
  recordedAt: new Date(NOW - ageSec * 1000).toISOString(),
  receivedAt: new Date(NOW).toISOString(),
  source: 'gps-device',
  ...extra,
})
const list = (...vehicles: object[]) => new Response(JSON.stringify({ count: vehicles.length, vehicles }), { status: 200 })

describe('BackendTelemetryAdapter', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  const make = (f: ReturnType<typeof vi.fn>, opts = {}) => new BackendTelemetryAdapter({ fetchFn: f as unknown as typeof fetch, pollMs: 2000, ...opts })

  it('polls immediately and passes each report on', async () => {
    const f = vi.fn().mockImplementation(async () => list(pos('V1', 1), pos('V2', 2)))
    const onReport = vi.fn()
    make(f).subscribe(onReport, vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    expect(f.mock.calls[0][0]).toBe('/api/vehicles/positions')
    expect(onReport).toHaveBeenCalledTimes(2)
  })

  it('does not hand over an unchanged report again, but does hand over a new one', async () => {
    // Polls 1 and 2 return the same report; poll 3 returns a newer one.
    let polls = 0
    const f = vi.fn().mockImplementation(async () => list(pos('V1', ++polls >= 3 ? 0 : 1)))
    const onReport = vi.fn()
    make(f).subscribe(onReport, vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(2000)
    await vi.advanceTimersByTimeAsync(2000)
    expect(onReport).toHaveBeenCalledTimes(2)
  })

  it('unsubscribe stops polling and aborts a request in flight', async () => {
    let signal: AbortSignal | undefined
    const f = vi.fn().mockImplementation((_u: string, init: RequestInit) => {
      signal = init.signal as AbortSignal
      return new Promise(() => {})
    })
    const unsub = make(f).subscribe(vi.fn(), vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    unsub()
    expect(signal?.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('reports an error after repeated failures, then stops polling', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('fetch failed'))
    const onError = vi.fn()
    make(f, { maxConsecutiveFailures: 3 }).subscribe(vi.fn(), onError)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(4000)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError.mock.calls[0][0].message).toMatch(/unreachable/)
    const calls = f.mock.calls.length
    await vi.advanceTimersByTimeAsync(20_000)
    expect(f.mock.calls.length).toBe(calls)
  })

  it('a good poll resets the failure count', async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error('x')).mockRejectedValueOnce(new Error('x')).mockImplementation(async () => list())
    const onError = vi.fn()
    make(f, { maxConsecutiveFailures: 3 }).subscribe(vi.fn(), onError)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onError).not.toHaveBeenCalled()
  })

  it('treats a non-OK or malformed answer as a failure', async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response('x', { status: 500 })).mockResolvedValueOnce(new Response('{"nope":1}', { status: 200 }))
    const onError = vi.fn()
    make(f, { maxConsecutiveFailures: 2 }).subscribe(vi.fn(), onError)
    await vi.advanceTimersByTimeAsync(2100)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('works end to end with the real store and service: valid reports are stored, bad ones rejected', async () => {
    const store = new TelemetryStore({ knownVehicleIds: () => ['V1', 'V2'], now: () => Date.now(), staleAfterMs: 60_000 })
    const service = new TelemetryService(store, { now: () => Date.now(), setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (h) => clearInterval(h as number) })
    const f = vi.fn().mockImplementation(async () => list(pos('V1', 1, { accuracyM: 9 }), pos('GHOST', 1), pos('V2', 1, { latitude: 200 })))
    service.connect(make(f))
    await vi.advanceTimersByTimeAsync(0)
    const v1 = store.snapshot().find((v) => v.vehicleId === 'V1')
    expect(v1?.freshness).toBe('live')
    expect(v1?.report?.source).toBe('gps-device')
    expect(store.snapshot().find((v) => v.vehicleId === 'V2')?.freshness).toBe('no-data')
    expect(store.rejections['unknown-vehicle']).toBe(1)
    expect(store.rejections['invalid-coordinates']).toBe(1)
    expect(service.getState()).toMatchObject({ status: 'connected', realSource: true })
    // The vehicle stops reporting: it becomes stale by its own timestamp.
    await vi.advanceTimersByTimeAsync(70_000)
    expect(store.snapshot().find((v) => v.vehicleId === 'V1')?.freshness).toBe('stale')
    service.disconnect()
  })
})
