import { parseInstant } from '../domain/time'
import type { PositionSource, TelemetryAdapter, VehiclePositionReport } from './vehicleTelemetry'

// ---------------------------------------------------------------------------
// Telemetry ingestion. Every report from an adapter passes through
// TelemetryStore.ingest(), which either accepts it or rejects it with a
// reason. Rejected reports never change any state. The store is separate from
// the planner: a bad report cannot corrupt a plan.
// ---------------------------------------------------------------------------

export type IngestRejection =
  | 'malformed'
  | 'invalid-vehicle-id'
  | 'unknown-vehicle'
  | 'invalid-coordinates'
  | 'invalid-timestamp'
  | 'future-timestamp'
  | 'stale'
  | 'duplicate'
  | 'out-of-order'
  | 'invalid-source'
  | 'invalid-field'

export type IngestResult = { accepted: true } | { accepted: false; reason: IngestRejection; detail: string }

export type Freshness = 'no-data' | 'live' | 'stale'

export interface TrackedVehicle {
  vehicleId: string
  report: VehiclePositionReport | null
  recordedAtMs: number | null
  /** Milliseconds between the report's own timestamp and now. */
  ageMs: number | null
  freshness: Freshness
}

export interface StoreOptions {
  /** Ids of the vehicles in the current fleet. Reports for any other id are rejected. */
  knownVehicleIds: () => Iterable<string>
  /** A report older than this (by its own timestamp) is stale. Default 60 s. */
  staleAfterMs?: number
  /** Tolerated clock skew for timestamps slightly in the future. Default 5 s. */
  futureToleranceMs?: number
  now: () => number
}

const SOURCES: PositionSource[] = ['gps-device', 'telematics-api', 'mock']
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export class TelemetryStore {
  private latest = new Map<string, { report: VehiclePositionReport; ms: number }>()
  readonly rejections: Record<IngestRejection, number> = {
    malformed: 0, 'invalid-vehicle-id': 0, 'unknown-vehicle': 0, 'invalid-coordinates': 0, 'invalid-timestamp': 0, 'future-timestamp': 0,
    stale: 0, duplicate: 0, 'out-of-order': 0, 'invalid-source': 0, 'invalid-field': 0,
  }
  accepted = 0
  /** Last time a report was accepted (local clock), or null. */
  lastAcceptedAtMs: number | null = null
  readonly staleAfterMs: number
  private readonly futureToleranceMs: number

  constructor(private readonly opts: StoreOptions) {
    this.staleAfterMs = opts.staleAfterMs ?? 60_000
    this.futureToleranceMs = opts.futureToleranceMs ?? 5_000
  }

  private reject(reason: IngestRejection, detail: string): IngestResult {
    this.rejections[reason]++
    return { accepted: false, reason, detail }
  }

  ingest(raw: unknown): IngestResult {
    if (typeof raw !== 'object' || raw === null) return this.reject('malformed', 'A report must be an object.')
    const r = raw as Record<string, unknown>
    if (typeof r.vehicleId !== 'string' || r.vehicleId.trim() === '') return this.reject('invalid-vehicle-id', 'vehicleId must be a non-empty string.')
    if (!new Set(this.opts.knownVehicleIds()).has(r.vehicleId)) return this.reject('unknown-vehicle', `${r.vehicleId} is not in the current fleet.`)
    if (!isNum(r.latitude) || !isNum(r.longitude) || Math.abs(r.latitude) > 90 || Math.abs(r.longitude) > 180) {
      return this.reject('invalid-coordinates', 'Latitude must be within +/-90 and longitude within +/-180 degrees.')
    }
    if (typeof r.source !== 'string' || !SOURCES.includes(r.source as PositionSource)) return this.reject('invalid-source', 'source must be gps-device, telematics-api or mock.')
    const when = parseInstant(r.recordedAt)
    if (!when.ok) return this.reject('invalid-timestamp', `recordedAt: ${when.reason}`)
    if (r.speedKph !== undefined && (!isNum(r.speedKph) || r.speedKph < 0)) return this.reject('invalid-field', 'speedKph must be zero or more.')
    if (r.headingDeg !== undefined && (!isNum(r.headingDeg) || r.headingDeg < 0 || r.headingDeg >= 360)) return this.reject('invalid-field', 'headingDeg must be at least 0 and below 360.')
    if (r.accuracyM !== undefined && (!isNum(r.accuracyM) || r.accuracyM < 0)) return this.reject('invalid-field', 'accuracyM must be zero or more.')

    const now = this.opts.now()
    if (when.ms > now + this.futureToleranceMs) return this.reject('future-timestamp', 'recordedAt is in the future.')
    if (now - when.ms > this.staleAfterMs) return this.reject('stale', `Report is ${Math.round((now - when.ms) / 1000)} s old (limit ${Math.round(this.staleAfterMs / 1000)} s).`)
    const prev = this.latest.get(r.vehicleId)
    if (prev && when.ms === prev.ms) return this.reject('duplicate', 'A report with this timestamp was already accepted.')
    if (prev && when.ms < prev.ms) return this.reject('out-of-order', 'A newer report was already accepted for this vehicle.')

    const report: VehiclePositionReport = {
      vehicleId: r.vehicleId,
      latitude: r.latitude,
      longitude: r.longitude,
      recordedAt: r.recordedAt as string,
      source: r.source as PositionSource,
      ...(r.speedKph !== undefined ? { speedKph: r.speedKph as number } : {}),
      ...(r.headingDeg !== undefined ? { headingDeg: r.headingDeg as number } : {}),
      ...(r.accuracyM !== undefined ? { accuracyM: r.accuracyM as number } : {}),
    }
    this.latest.set(r.vehicleId, { report, ms: when.ms })
    this.accepted++
    this.lastAcceptedAtMs = now
    return { accepted: true }
  }

  /** The latest accepted report per fleet vehicle, with freshness computed at call time. */
  snapshot(): TrackedVehicle[] {
    const now = this.opts.now()
    return [...new Set(this.opts.knownVehicleIds())].map((vehicleId) => {
      const e = this.latest.get(vehicleId)
      if (!e) return { vehicleId, report: null, recordedAtMs: null, ageMs: null, freshness: 'no-data' as const }
      const ageMs = now - e.ms
      return { vehicleId, report: e.report, recordedAtMs: e.ms, ageMs, freshness: ageMs > this.staleAfterMs ? ('stale' as const) : ('live' as const) }
    })
  }

  totalRejected(): number {
    return Object.values(this.rejections).reduce((a, b) => a + b, 0)
  }

  clear(): void {
    this.latest.clear()
    this.accepted = 0
    this.lastAcceptedAtMs = null
    for (const k of Object.keys(this.rejections) as IngestRejection[]) this.rejections[k] = 0
  }
}

// ---------------------------------------------------------------------------
// Connection lifecycle
// ---------------------------------------------------------------------------

export type ConnectionStatus = 'not-configured' | 'connected' | 'silent' | 'error' | 'disconnected'

export interface ServiceState {
  status: ConnectionStatus
  adapterId: string | null
  adapterLabel: string | null
  /** True only for an adapter whose reports come from real hardware or a real provider. */
  realSource: boolean
  lastError: string | null
}

export interface ServiceDeps {
  now: () => number
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  /** With no accepted report for this long, a connected source is reported as silent. Default 2 x stale. */
  silenceAfterMs?: number
  watchdogMs?: number
}

export class TelemetryService {
  private state: ServiceState = { status: 'not-configured', adapterId: null, adapterLabel: null, realSource: false, lastError: null }
  private unsubscribe: (() => void) | null = null
  private watchdog: unknown = null
  private active = false
  private connectedAtMs = 0
  private listeners = new Set<() => void>()

  constructor(
    readonly store: TelemetryStore,
    private readonly deps: ServiceDeps,
  ) {}

  getState(): ServiceState {
    return this.state
  }

  subscribe(l: () => void): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private set(patch: Partial<ServiceState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }

  /** Subscribe to an adapter. Any previous adapter is fully released first. */
  connect(adapter: TelemetryAdapter): void {
    this.disconnect()
    this.active = true
    this.connectedAtMs = this.deps.now()
    this.set({ status: 'connected', adapterId: adapter.id, adapterLabel: adapter.label, realSource: adapter.id !== 'mock', lastError: null })
    try {
      this.unsubscribe = adapter.subscribe(
        (report) => {
          if (!this.active) return // a late report after disconnect is ignored
          this.store.ingest(report)
          if (this.state.status === 'silent') this.set({ status: 'connected' })
          else this.listeners.forEach((l) => l())
        },
        (error) => {
          if (!this.active) return
          this.release()
          this.set({ status: 'error', lastError: error.message })
        },
      )
    } catch (e) {
      this.release()
      this.set({ status: 'error', lastError: e instanceof Error ? e.message : String(e) })
      return
    }
    const silence = this.deps.silenceAfterMs ?? this.store.staleAfterMs * 2
    this.watchdog = this.deps.setInterval(() => {
      if (!this.active) return
      const last = this.store.lastAcceptedAtMs ?? this.connectedAtMs
      const silent = this.deps.now() - last > silence
      if (silent && this.state.status === 'connected') this.set({ status: 'silent' })
    }, this.deps.watchdogMs ?? 5_000)
  }

  private release() {
    this.active = false
    if (this.watchdog !== null) this.deps.clearInterval(this.watchdog)
    this.watchdog = null
    const u = this.unsubscribe
    this.unsubscribe = null
    u?.()
  }

  /** Stop listening, stop the watchdog timer, release the adapter. Safe to call repeatedly. */
  disconnect(): void {
    const wasActive = this.active || this.unsubscribe !== null
    this.release()
    if (wasActive || this.state.status === 'error') this.set({ status: this.state.adapterId ? 'disconnected' : 'not-configured' })
  }
}
