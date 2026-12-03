import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GpsReporter, REPORT_PATH, type FixPosition, type WatchEnv } from './gpsReporter'

// A fake browser: tests push fixes and errors by hand and can see whether the watch is still active.
function fakeGeo() {
  // Every fix gets its own, later timestamp unless a test gives one, like a real device.
  let ts = Date.now()
  let success: ((p: FixPosition) => void) | null = null
  let error: ((e: { code: number }) => void) | null = null
  const geo = {
    watchCalls: 0,
    clearCalls: 0,
    watchPosition(s: (p: FixPosition) => void, e: (x: { code: number }) => void) {
      geo.watchCalls++
      success = s
      error = e
      return 7
    },
    clearWatch() {
      geo.clearCalls++
      success = null
      error = null
    },
  }
  return {
    env: { geolocation: geo, isSecureContext: true } as WatchEnv,
    geo,
    fix: (over: Partial<FixPosition['coords']> = {}, timestamp = ++ts) =>
      success?.({ coords: { latitude: 22.3, longitude: 73.18, accuracy: 10, speed: null, heading: null, ...over }, timestamp }),
    fail: (code: number) => error?.({ code }),
    isWatching: () => success !== null,
  }
}

const accepted = (vehicleId = 'V1') => new Response(JSON.stringify({ status: 'accepted', vehicleId }), { status: 202 })
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers })

describe('GpsReporter', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-31T10:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  const make = (fetchFn: ReturnType<typeof vi.fn>, g = fakeGeo(), minIntervalMs = 3000) => ({
    g,
    r: new GpsReporter({ env: g.env, fetchFn: fetchFn as unknown as typeof fetch, minIntervalMs }),
  })

  it('does nothing until start, and start begins one watch', () => {
    const f = vi.fn()
    const { g, r } = make(f)
    expect(g.geo.watchCalls).toBe(0)
    r.start('V1')
    expect(g.geo.watchCalls).toBe(1)
    expect(r.getState().status).toBe('waiting-for-fix')
    expect(f).not.toHaveBeenCalled()
  })

  it('posts a valid report to the backend endpoint', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fix({ accuracy: 12 })
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(1)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe(REPORT_PATH)
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ vehicleId: 'V1', latitude: 22.3, longitude: 73.18, source: 'gps-device', accuracyM: 12 })
    expect(new Date(body.recordedAt).toISOString()).toBe(body.recordedAt)
    expect(r.getState()).toMatchObject({ status: 'tracking', sent: 1, failed: 0, issue: null })
    expect(r.getState().lastSentAtMs).not.toBeNull()
  })

  it('converts speed from m/s to km/h and omits unknown fields', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fix({ speed: 10, heading: 450 })
    await vi.advanceTimersByTimeAsync(0)
    const body = JSON.parse(f.mock.calls[0][1].body)
    expect(body.speedKph).toBeCloseTo(36)
    expect(body.headingDeg).toBe(90)
  })

  it('throttles: fixes inside the interval are not sent', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(500)
      g.fix()
    }
    expect(f).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('does not post the same cached fix twice', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f, fakeGeo(), 0)
    const same = Date.now()
    r.start('V1')
    g.fix({}, same)
    await vi.advanceTimersByTimeAsync(0)
    g.fix({}, same)
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(1)
    g.fix({}, same + 1000)
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('never has two requests in flight', async () => {
    let release: (r: Response) => void = () => {}
    const f = vi.fn().mockImplementation(() => new Promise<Response>((res) => (release = res)))
    const { g, r } = make(f, fakeGeo(), 0)
    r.start('V1')
    g.fix()
    g.fix()
    g.fix()
    expect(f).toHaveBeenCalledTimes(1)
    release(accepted())
    await vi.advanceTimersByTimeAsync(0)
    g.fix()
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('stop clears the watch, aborts the request and sends nothing afterwards', async () => {
    let signal: AbortSignal | undefined
    const f = vi.fn().mockImplementation((_u: string, init: RequestInit) => {
      signal = init.signal as AbortSignal
      return new Promise<Response>((_res, rej) => signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))))
    })
    const { g, r } = make(f, fakeGeo(), 0)
    r.start('V1')
    g.fix()
    expect(f).toHaveBeenCalledTimes(1)
    r.stop()
    await vi.advanceTimersByTimeAsync(0)
    expect(signal?.aborted).toBe(true)
    expect(g.geo.clearCalls).toBe(1)
    expect(g.isWatching()).toBe(false)
    g.fix() // a late fix from the browser must be ignored
    await vi.advanceTimersByTimeAsync(10_000)
    expect(f).toHaveBeenCalledTimes(1)
    expect(r.getState()).toMatchObject({ status: 'idle', issue: null, failed: 0 })
  })

  it('ignores the answer of a request that finished after stop', async () => {
    let release: (r: Response) => void = () => {}
    const f = vi.fn().mockImplementation(() => new Promise<Response>((res) => (release = res)))
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    r.stop()
    release(accepted())
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().sent).toBe(0)
  })

  it('permission denied stops tracking and explains why', () => {
    const { g, r } = make(vi.fn())
    r.start('V1')
    g.fail(1)
    expect(g.isWatching()).toBe(false)
    expect(r.getState().status).toBe('idle')
    expect(r.getState().issue).toMatchObject({ kind: 'location', code: 'permission-denied' })
  })

  it('timeout and unavailable keep watching and clear when a fix arrives', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fail(3)
    expect(g.isWatching()).toBe(true)
    expect(r.getState().issue).toMatchObject({ code: 'timeout' })
    g.fail(2)
    expect(r.getState().issue).toMatchObject({ code: 'unavailable' })
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().issue).toBeNull()
  })

  it('reports an insecure page and a browser without geolocation', () => {
    const insecure = new GpsReporter({ env: { geolocation: fakeGeo().geo, isSecureContext: false }, fetchFn: vi.fn() as unknown as typeof fetch })
    insecure.start('V1')
    expect(insecure.getState().issue).toMatchObject({ code: 'insecure-context' })
    const none = new GpsReporter({ env: { isSecureContext: true }, fetchFn: vi.fn() as unknown as typeof fetch })
    none.start('V1')
    expect(none.getState().issue).toMatchObject({ code: 'unsupported' })
  })

  it('refuses to start without a vehicle', () => {
    const { g, r } = make(vi.fn())
    r.start('   ')
    expect(g.geo.watchCalls).toBe(0)
    expect(r.getState().status).toBe('idle')
    expect(r.getState().issue).not.toBeNull()
  })

  it('ignores invalid browser coordinates', async () => {
    const f = vi.fn().mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fix({ latitude: 120 })
    await vi.advanceTimersByTimeAsync(0)
    expect(f).not.toHaveBeenCalled()
    expect(r.getState().issue).not.toBeNull()
  })

  it('network failure is shown, counted, and retried with back-off', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValue(accepted())
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().issue).toMatchObject({ kind: 'network' })
    expect(r.getState().failed).toBe(1)
    await vi.advanceTimersByTimeAsync(3000)
    g.fix() // still inside the back-off (2 x interval)
    expect(f).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4000)
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(f).toHaveBeenCalledTimes(2)
    expect(r.getState()).toMatchObject({ sent: 1, issue: null })
  })

  it('times out a request that never answers', async () => {
    const f = vi.fn().mockImplementation((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => (init.signal as AbortSignal).addEventListener('abort', () => rej(new DOMException('x', 'AbortError')))))
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(8_001)
    expect(r.getState().issue).toMatchObject({ kind: 'network' })
    expect((r.getState().issue as { message: string }).message).toMatch(/did not answer/)
  })

  it('shows the backend message when a report is rejected (400)', async () => {
    const f = vi.fn().mockResolvedValue(json(400, { status: 'error', message: 'recordedAt is in the future. Check the device clock.' }))
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().issue).toMatchObject({ kind: 'rejected', httpStatus: 400, message: 'recordedAt is in the future. Check the device clock.' })
  })

  it('treats 409 as harmless and 429 as a pause', async () => {
    const f = vi.fn().mockResolvedValueOnce(json(409, { status: 'error', message: 'old' })).mockResolvedValueOnce(json(429, { status: 'error' }, { 'Retry-After': '5' }))
    const { g, r } = make(f, fakeGeo(), 0)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState()).toMatchObject({ failed: 0, issue: null })
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().failed).toBe(0)
    g.fix() // inside the 5 s Retry-After pause
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('flags a 202 with an unexpected body as an invalid response', async () => {
    const f = vi.fn().mockResolvedValue(new Response('<html>oops</html>', { status: 202 }))
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().issue).toMatchObject({ kind: 'invalid-response' })
    expect(r.getState().sent).toBe(0)
  })

  it('treats a server error (500) as a backend problem', async () => {
    const f = vi.fn().mockResolvedValue(json(500, { status: 'error' }))
    const { g, r } = make(f)
    r.start('V1')
    g.fix()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.getState().issue).toMatchObject({ kind: 'network' })
  })

  it('start twice does not create a second watch', () => {
    const { g, r } = make(vi.fn())
    r.start('V1')
    r.start('V1')
    expect(g.geo.watchCalls).toBe(1)
  })
})
