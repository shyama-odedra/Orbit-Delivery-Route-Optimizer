import type { TelemetryAdapter, VehiclePositionReport } from './vehicleTelemetry'

// ---------------------------------------------------------------------------
// Reads the latest position of every vehicle from the Orbit backend
// (GET /api/vehicles/positions) and hands each NEW one to the telemetry
// pipeline. TelemetryStore.ingest still decides whether a report is accepted,
// so nothing here bypasses validation.
// ---------------------------------------------------------------------------

export interface BackendAdapterOptions {
  /** Empty string means same origin, which the Vite proxy forwards to the backend. */
  apiBase?: string
  pollMs?: number
  requestTimeoutMs?: number
  /** After this many failed polls in a row the adapter reports an error and stops. */
  maxConsecutiveFailures?: number
  fetchFn?: typeof fetch
}

export const POSITIONS_PATH = '/api/vehicles/positions'

export class BackendTelemetryAdapter implements TelemetryAdapter {
  // Not "mock": the service treats any other id as a real source, and the reports
  // really are browser GPS fixes that went through the backend.
  readonly id = 'orbit-backend'
  readonly label = 'Orbit backend (browser GPS reports)'
  private readonly apiBase: string
  private readonly pollMs: number
  private readonly requestTimeoutMs: number
  private readonly maxFailures: number
  private readonly fetchFn: typeof fetch

  constructor(opts: BackendAdapterOptions = {}) {
    this.apiBase = opts.apiBase ?? ''
    this.pollMs = opts.pollMs ?? 2_000
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 5_000
    this.maxFailures = opts.maxConsecutiveFailures ?? 5
    this.fetchFn = opts.fetchFn ?? ((...a) => fetch(...a))
  }

  subscribe(onReport: (report: VehiclePositionReport) => void, onError: (error: Error) => void): () => void {
    let stopped = false
    let inFlight: AbortController | null = null
    let failures = 0
    // Remember the last timestamp handed over per vehicle, so an unchanged position is not re-sent
    // on every poll (the store would count each repeat as a rejected duplicate).
    const lastSeen = new Map<string, string>()

    const poll = async () => {
      if (stopped || inFlight) return
      const controller = new AbortController()
      inFlight = controller
      const timer = setTimeout(() => controller.abort(), this.requestTimeoutMs)
      try {
        const res = await this.fetchFn(this.apiBase + POSITIONS_PATH, { signal: controller.signal, headers: { Accept: 'application/json' } })
        if (!res.ok) throw new Error(`The backend answered ${res.status}.`)
        const body: unknown = await res.json()
        const list = (body as { vehicles?: unknown } | null)?.vehicles
        if (!Array.isArray(list)) throw new Error('The backend returned an unexpected response.')
        if (stopped) return
        failures = 0
        for (const item of list) {
          if (typeof item !== 'object' || item === null) continue
          const r = item as Record<string, unknown>
          if (typeof r.vehicleId !== 'string' || typeof r.recordedAt !== 'string') continue
          if (lastSeen.get(r.vehicleId) === r.recordedAt) continue
          lastSeen.set(r.vehicleId, r.recordedAt)
          onReport(r as unknown as VehiclePositionReport)
        }
      } catch (e) {
        if (stopped) return
        failures++
        if (failures >= this.maxFailures) {
          stopped = true
          clearInterval(handle)
          const why = e instanceof Error && e.name !== 'AbortError' ? e.message : 'The request failed or timed out.'
          onError(new Error(`Orbit backend unreachable after ${failures} attempts. ${why}`))
        }
      } finally {
        clearTimeout(timer)
        if (inFlight === controller) inFlight = null
      }
    }

    const handle = setInterval(() => void poll(), this.pollMs)
    void poll()
    return () => {
      stopped = true
      clearInterval(handle)
      inFlight?.abort()
    }
  }
}
