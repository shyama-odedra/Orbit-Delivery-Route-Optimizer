// ---------------------------------------------------------------------------
// "Locate me": ONE browser-reported position, requested only when the person
// presses the button. This is the user's device location. It is not a vehicle's
// GPS, not a delivery stop and not a road-network node, and it is never sent
// anywhere by Orbit.
// ---------------------------------------------------------------------------

export type LocateErrorCode = 'unsupported' | 'insecure-context' | 'permission-denied' | 'unavailable' | 'timeout' | 'unknown'

export interface LocatedPosition {
  /** WGS84 degrees. */
  latitude: number
  longitude: number
  /** Radius of 68% confidence, in metres, as reported by the browser. */
  accuracyM: number
  /** Time the browser says the fix was taken (ms since epoch). */
  timestamp: number
}

export class LocateError extends Error {
  constructor(
    readonly code: LocateErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'LocateError'
  }
}

/** The parts of the browser we depend on, so they can be replaced in tests. */
export interface LocateEnv {
  geolocation?: {
    getCurrentPosition(
      success: (p: { coords: { latitude: number; longitude: number; accuracy: number }; timestamp: number }) => void,
      error: (e: { code: number; message?: string }) => void,
      options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
    ): void
  }
  isSecureContext?: boolean
}

export const LOCATE_OPTIONS = {
  // One-off fix: ask for the best the device can give, but accept a recent cached one.
  enableHighAccuracy: true,
  timeout: 12_000,
  maximumAge: 30_000,
} as const

export const LOCATE_MESSAGES: Record<LocateErrorCode, { title: string; detail: string }> = {
  unsupported: {
    title: 'Location is not supported',
    detail: 'This browser does not provide the Geolocation API.',
  },
  'insecure-context': {
    title: 'Location needs a secure connection',
    detail: 'Browsers only share location on HTTPS pages or on localhost. Open Orbit over HTTPS or from http://localhost.',
  },
  'permission-denied': {
    title: 'Location permission was denied',
    detail: 'Allow location for this site in your browser settings, then try again. Orbit asked only because you pressed Locate me.',
  },
  unavailable: {
    title: 'Your position is unavailable',
    detail: 'The device could not determine a location. Check that location services are on and that you have a signal, then try again.',
  },
  timeout: {
    title: 'Locating took too long',
    detail: 'No position arrived within 12 seconds. Try again, ideally with a clearer view of the sky or Wi-Fi switched on.',
  },
  unknown: {
    title: 'Location failed',
    detail: 'The browser reported an unexpected error.',
  },
}

/** Map a GeolocationPositionError code (1, 2, 3) to ours. */
export function errorCodeFromBrowser(code: number): LocateErrorCode {
  if (code === 1) return 'permission-denied'
  if (code === 2) return 'unavailable'
  if (code === 3) return 'timeout'
  return 'unknown'
}

export function browserEnv(): LocateEnv {
  if (typeof navigator === 'undefined') return {}
  return {
    geolocation: navigator.geolocation as LocateEnv['geolocation'],
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : undefined,
  }
}

/**
 * Request a single position. Resolves with the coordinates or rejects with a
 * LocateError. Never called automatically; the caller must be reacting to a click.
 */
export function locateOnce(env: LocateEnv = browserEnv()): Promise<LocatedPosition> {
  return new Promise((resolve, reject) => {
    if (env.isSecureContext === false) {
      reject(new LocateError('insecure-context', LOCATE_MESSAGES['insecure-context'].detail))
      return
    }
    if (!env.geolocation) {
      reject(new LocateError('unsupported', LOCATE_MESSAGES.unsupported.detail))
      return
    }
    try {
      env.geolocation.getCurrentPosition(
        (p) => {
          const { latitude, longitude, accuracy } = p.coords
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
            reject(new LocateError('unavailable', 'The browser returned coordinates that are not valid.'))
            return
          }
          resolve({ latitude, longitude, accuracyM: Number.isFinite(accuracy) ? accuracy : NaN, timestamp: p.timestamp })
        },
        (e) => {
          const code = errorCodeFromBrowser(e.code)
          reject(new LocateError(code, LOCATE_MESSAGES[code].detail))
        },
        { ...LOCATE_OPTIONS },
      )
    } catch {
      reject(new LocateError('unknown', LOCATE_MESSAGES.unknown.detail))
    }
  })
}

/** "22.307160° N, 73.181220° E" */
export function formatCoordinates(latitude: number, longitude: number, digits = 6): string {
  const lat = `${Math.abs(latitude).toFixed(digits)}\u00B0 ${latitude >= 0 ? 'N' : 'S'}`
  const lon = `${Math.abs(longitude).toFixed(digits)}\u00B0 ${longitude >= 0 ? 'E' : 'W'}`
  return `${lat}, ${lon}`
}
