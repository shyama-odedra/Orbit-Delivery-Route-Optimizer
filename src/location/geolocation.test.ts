import { describe, expect, it } from 'vitest'
import {
  LOCATE_OPTIONS,
  LocateError,
  errorCodeFromBrowser,
  formatCoordinates,
  locateOnce,
  type LocateEnv,
} from './geolocation'
import { NO_TELEMETRY_STATUS, telemetryStatus, type TelemetryAdapter } from './vehicleTelemetry'

type Success = Parameters<NonNullable<LocateEnv['geolocation']>['getCurrentPosition']>[0]
type Failure = Parameters<NonNullable<LocateEnv['geolocation']>['getCurrentPosition']>[1]

const envWith = (run: (ok: Success, fail: Failure) => void, secure: boolean | undefined = true): LocateEnv => ({
  isSecureContext: secure,
  geolocation: { getCurrentPosition: (ok, fail) => run(ok, fail) },
})

const failure = async (env: LocateEnv): Promise<LocateError> => {
  try {
    await locateOnce(env)
  } catch (e) {
    return e as LocateError
  }
  throw new Error('expected locateOnce to reject')
}

describe('locateOnce', () => {
  it('resolves with the coordinates, accuracy and timestamp the browser gave', async () => {
    const env = envWith((ok) => ok({ coords: { latitude: 22.3, longitude: 73.2, accuracy: 18 }, timestamp: 1234 }))
    expect(await locateOnce(env)).toEqual({ latitude: 22.3, longitude: 73.2, accuracyM: 18, timestamp: 1234 })
  })

  it('asks for a single fix with a finite timeout', () => {
    let seen: unknown
    const env: LocateEnv = { isSecureContext: true, geolocation: { getCurrentPosition: (_ok, _fail, options) => (seen = options) } }
    void locateOnce(env)
    expect(seen).toEqual(LOCATE_OPTIONS)
    expect(LOCATE_OPTIONS.timeout).toBeGreaterThan(0)
  })

  it('maps permission denial', async () => {
    const e = await failure(envWith((_ok, fail) => fail({ code: 1 })))
    expect(e).toBeInstanceOf(LocateError)
    expect(e.code).toBe('permission-denied')
    expect(e.message).toContain('Allow location')
  })

  it('maps an unavailable position', async () => {
    expect((await failure(envWith((_ok, fail) => fail({ code: 2 })))).code).toBe('unavailable')
  })

  it('maps a timeout', async () => {
    expect((await failure(envWith((_ok, fail) => fail({ code: 3 })))).code).toBe('timeout')
  })

  it('maps unknown browser error codes', async () => {
    expect((await failure(envWith((_ok, fail) => fail({ code: 99 })))).code).toBe('unknown')
  })

  it('rejects when the Geolocation API is missing', async () => {
    expect((await failure({ isSecureContext: true })).code).toBe('unsupported')
  })

  it('rejects on an insecure page without calling the browser at all', async () => {
    let called = false
    const env = envWith(() => (called = true), false)
    expect((await failure(env)).code).toBe('insecure-context')
    expect(called).toBe(false)
  })

  it('rejects coordinates that are not real', async () => {
    const e = await failure(envWith((ok) => ok({ coords: { latitude: 120, longitude: 0, accuracy: 5 }, timestamp: 1 })))
    expect(e.code).toBe('unavailable')
    const nan = await failure(envWith((ok) => ok({ coords: { latitude: NaN, longitude: 0, accuracy: 5 }, timestamp: 1 })))
    expect(nan.code).toBe('unavailable')
  })

  it('reports a thrown browser error as unknown instead of crashing', async () => {
    const env: LocateEnv = {
      isSecureContext: true,
      geolocation: {
        getCurrentPosition: () => {
          throw new Error('boom')
        },
      },
    }
    expect((await failure(env)).code).toBe('unknown')
  })

  it('does not call the browser until it is invoked', () => {
    let calls = 0
    const env = envWith(() => calls++)
    expect(calls).toBe(0)
    void locateOnce(env)
    expect(calls).toBe(1)
  })
})

describe('location helpers', () => {
  it('maps browser error codes', () => {
    expect([1, 2, 3, 0].map(errorCodeFromBrowser)).toEqual(['permission-denied', 'unavailable', 'timeout', 'unknown'])
  })

  it('formats hemispheres', () => {
    expect(formatCoordinates(22.30716, 73.18122)).toBe('22.307160\u00B0 N, 73.181220\u00B0 E')
    expect(formatCoordinates(-33.5, -70.25, 2)).toBe('33.50\u00B0 S, 70.25\u00B0 W')
  })
})

describe('vehicle telemetry status', () => {
  it('says plainly that no vehicle GPS is connected by default', () => {
    expect(telemetryStatus()).toEqual(NO_TELEMETRY_STATUS)
    expect(NO_TELEMETRY_STATUS.connected).toBe(false)
  })

  it('reports an adapter once one is supplied', () => {
    const adapter: TelemetryAdapter = { id: 'x', label: 'Test feed', subscribe: () => () => undefined }
    expect(telemetryStatus(adapter)).toEqual({ connected: true, adapterId: 'x', label: 'Test feed' })
  })
})
