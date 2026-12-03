import { LOCATE_MESSAGES, errorCodeFromBrowser, type LocateErrorCode } from './geolocation'

// ---------------------------------------------------------------------------
// GPS reporter: watches the browser's position and posts it to the Orbit
// backend (POST /api/vehicles/location) while, and only while, tracking is on.
//
//   navigator.geolocation.watchPosition -> throttle -> fetch -> Express backend
//
// This is the DEVICE side. It does not touch the telemetry store: the tracking
// view reads positions back through BackendTelemetryAdapter, so what is shown
// has been through the backend and the ingestion checks.
// ---------------------------------------------------------------------------

export type ReporterStatus = 'idle' | 'waiting-for-fix' | 'tracking'

export type ReporterIssue =
  | { kind: 'location'; code: LocateErrorCode; message: string }
  | { kind: 'network'; message: string }
  | { kind: 'rejected'; httpStatus: number; message: string }
  | { kind: 'invalid-response'; message: string }

export interface ReporterState {
  status: ReporterStatus
  vehicleId: string | null
  /** The newest position the browser produced (not necessarily sent yet). */
  lastFix: { latitude: number; longitude: number; accuracyM: number | null; atMs: number } | null
  /** Last time the backend accepted a report (local clock). */
  lastSentAtMs: number | null
  sent: number
  failed: number
  issue: ReporterIssue | null
}

/** The parts of a browser position the reporter reads. */
export interface FixPosition {
  coords: { latitude: number; longitude: number; accuracy: number; speed: number | null; heading: number | null }
  timestamp: number
}

export interface WatchEnv {
  geolocation?: {
    watchPosition(
      success: (p: FixPosition) => void,
      error: (e: { code: number }) => void,
      options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number },
    ): number
    clearWatch(id: number): void
  }
  isSecureContext?: boolean
}

export interface ReporterOptions {
  /** Defaults to the browser. Replaced in tests. */
  env?: WatchEnv
  fetchFn?: typeof fetch
  /** Empty string means same origin, which the Vite proxy forwards to the backend. */
  apiBase?: string
  /** At most one request per this many ms. The backend enforces 1 s per vehicle. */
  minIntervalMs?: number
  requestTimeoutMs?: number
  now?: () => number
}

export const REPORT_PATH = '/api/vehicles/location'
// maximumAge 0: always a fresh fix. A cached one after a quick restart would repeat an old timestamp the backend already has.
export const WATCH_OPTIONS = { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 } as const
const MAX_BACKOFF_MS = 30_000

const browserEnv = (): WatchEnv =>
  typeof navigator === 'undefined'
    ? {}
    : { geolocation: navigator.geolocation as WatchEnv['geolocation'], isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : undefined }

const IDLE: ReporterState = { status: 'idle', vehicleId: null, lastFix: null, lastSentAtMs: null, sent: 0, failed: 0, issue: null }

export class GpsReporter {
  private state: ReporterState = IDLE
  private listeners = new Set<() => void>()
  private watchId: number | null = null
  private active = false
  /** Bumped on every start and stop so a late response from an earlier session is ignored. */
  private session = 0
  private inFlight: AbortController | null = null
  private lastAttemptMs: number | null = null
  /** Timestamp of the newest fix already sent, so a cached repeat of it is not posted again. */
  private lastSentFixMs = -Infinity
  private backoffUntilMs = 0
  private consecutiveFailures = 0

  private readonly env: WatchEnv
  private readonly fetchFn: typeof fetch
  private readonly apiBase: string
  private readonly minIntervalMs: number
  private readonly requestTimeoutMs: number
  private readonly now: () => number

  constructor(opts: ReporterOptions = {}) {
    this.env = opts.env ?? browserEnv()
    this.fetchFn = opts.fetchFn ?? ((...a) => fetch(...a))
    this.apiBase = opts.apiBase ?? ''
    this.minIntervalMs = opts.minIntervalMs ?? 3_000
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 8_000
    this.now = opts.now ?? (() => Date.now())
  }

  getState = (): ReporterState => this.state

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }

  private set(patch: Partial<ReporterState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Begin watching the position and reporting it for one vehicle. Call from a click so the browser may ask permission. */
  start(vehicleId: string): void {
    if (this.active) return
    const id = vehicleId.trim()
    if (!id) {
      this.state = { ...IDLE, issue: { kind: 'rejected', httpStatus: 0, message: 'Choose a vehicle before starting.' } }
      this.listeners.forEach((l) => l())
      return
    }
    const fail = (code: LocateErrorCode) => {
      this.state = { ...IDLE, vehicleId: id, issue: { kind: 'location', code, message: LOCATE_MESSAGES[code].detail } }
      this.listeners.forEach((l) => l())
    }
    if (this.env.isSecureContext === false) return fail('insecure-context')
    if (!this.env.geolocation) return fail('unsupported')

    this.session++
    this.active = true
    this.lastAttemptMs = null
    this.lastSentFixMs = -Infinity
    this.backoffUntilMs = 0
    this.consecutiveFailures = 0
    this.state = { ...IDLE, status: 'waiting-for-fix', vehicleId: id }
    this.listeners.forEach((l) => l())
    const session = this.session
    try {
      this.watchId = this.env.geolocation.watchPosition(
        (p) => this.onFix(session, p),
        (e) => this.onLocationError(session, e.code),
        { ...WATCH_OPTIONS },
      )
    } catch {
      this.active = false
      fail('unknown')
    }
  }

  /** Stop watching and abort any request in flight. Nothing is sent after this returns. */
  stop(): void {
    const wasActive = this.active
    this.active = false
    this.session++
    if (this.watchId !== null) this.env.geolocation?.clearWatch(this.watchId)
    this.watchId = null
    this.inFlight?.abort()
    this.inFlight = null
    if (wasActive) this.set({ status: 'idle', issue: null })
  }

  private onLocationError(session: number, browserCode: number) {
    if (!this.active || session !== this.session) return
    const code = errorCodeFromBrowser(browserCode)
    const issue: ReporterIssue = { kind: 'location', code, message: LOCATE_MESSAGES[code].detail }
    if (code === 'permission-denied') {
      // Permission will not come back by itself: stop completely instead of retrying.
      this.stop()
      this.set({ issue })
      return
    }
    // Timeouts and "unavailable" are often temporary (tunnel, indoors). Keep watching and say so.
    this.set({ issue })
  }

  private onFix(session: number, p: FixPosition) {
    if (!this.active || session !== this.session) return
    const { latitude, longitude, accuracy, speed, heading } = p.coords
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      this.set({ issue: { kind: 'location', code: 'unavailable', message: 'The browser returned coordinates that are not valid.' } })
      return
    }
    const now = this.now()
    const accuracyM = Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null
    const keepIssue = this.state.issue && this.state.issue.kind !== 'location' ? this.state.issue : null
    this.set({ status: 'tracking', lastFix: { latitude, longitude, accuracyM, atMs: now }, issue: keepIssue })

    // Throttle: one request at a time, not more often than minIntervalMs, and not during a back-off.
    if (this.inFlight) return
    if (this.lastAttemptMs !== null && now - this.lastAttemptMs < this.minIntervalMs) return
    if (now < this.backoffUntilMs) return
    // The browser may hand back the same cached fix again. The backend would answer 409, so do not send it.
    if (p.timestamp <= this.lastSentFixMs) return
    this.lastSentFixMs = p.timestamp
    void this.send(session, {
      vehicleId: this.state.vehicleId as string,
      latitude,
      longitude,
      recordedAt: new Date(p.timestamp).toISOString(),
      source: 'gps-device',
      ...(accuracyM !== null ? { accuracyM } : {}),
      ...(typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? { speedKph: speed * 3.6 } : {}),
      ...(typeof heading === 'number' && Number.isFinite(heading) && heading >= 0 ? { headingDeg: heading % 360 } : {}),
    })
  }

  private async send(session: number, body: Record<string, unknown>) {
    const controller = new AbortController()
    this.inFlight = controller
    this.lastAttemptMs = this.now()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, this.requestTimeoutMs)
    try {
      const res = await this.fetchFn(this.apiBase + REPORT_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (session !== this.session) return // stopped while waiting: ignore the answer
      await this.handleResponse(res)
    } catch {
      if (session !== this.session) return
      this.failure({ kind: 'network', message: timedOut ? `The backend did not answer within ${Math.round(this.requestTimeoutMs / 1000)} s.` : 'Could not reach the Orbit backend. Is it running?' })
    } finally {
      clearTimeout(timer)
      if (this.inFlight === controller) this.inFlight = null
    }
  }

  private async handleResponse(res: Response) {
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      /* not JSON */
    }
    const message = typeof (json as { message?: unknown } | null)?.message === 'string' ? ((json as { message: string }).message) : ''
    if (res.status === 202) {
      const ok = typeof json === 'object' && json !== null && (json as { status?: unknown }).status === 'accepted' && (json as { vehicleId?: unknown }).vehicleId === this.state.vehicleId
      if (!ok) return this.failure({ kind: 'invalid-response', message: 'The backend answered, but not in the expected format.' })
      this.consecutiveFailures = 0
      this.backoffUntilMs = 0
      this.set({ sent: this.state.sent + 1, lastSentAtMs: this.now(), issue: this.state.issue?.kind === 'location' ? this.state.issue : null })
      return
    }
    if (res.status === 409) return // an older or repeated fix: nothing is wrong
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After'))
      this.backoffUntilMs = this.now() + (Number.isFinite(wait) && wait > 0 ? wait * 1000 : 2_000)
      return
    }
    if (res.status >= 400 && res.status < 500) return this.failure({ kind: 'rejected', httpStatus: res.status, message: message || `The backend rejected the report (${res.status}).` })
    return this.failure({ kind: 'network', message: `The backend had a problem (${res.status}).` })
  }

  private failure(issue: ReporterIssue) {
    this.consecutiveFailures++
    this.backoffUntilMs = this.now() + Math.min(MAX_BACKOFF_MS, this.minIntervalMs * 2 ** Math.min(this.consecutiveFailures, 4))
    this.set({ failed: this.state.failed + 1, issue })
  }
}
