import { useEffect, useState, useSyncExternalStore } from 'react'
import { BackendTelemetryAdapter } from '../location/backendAdapter'
import { GpsReporter, type ReporterState } from '../location/gpsReporter'
import { MockTelemetryAdapter } from '../location/mockTelemetryAdapter'
import { TelemetryService, TelemetryStore, type IngestRejection, type ServiceState, type TrackedVehicle } from '../location/telemetryIngest'

// ---------------------------------------------------------------------------
// Simulation clock for the Tracking view. Drives SIMULATED vehicle positions
// along planned routes. One real second is one simulated minute at 1x.
// ---------------------------------------------------------------------------

export const SIM_SPEEDS = [1, 2, 4, 8] as const
export type SimSpeed = (typeof SIM_SPEEDS)[number]

export interface SimState {
  elapsedMin: number
  playing: boolean
  speed: SimSpeed
}

let sim: SimState = { elapsedMin: 0, playing: false, speed: 1 }
const simListeners = new Set<() => void>()
const setSim = (patch: Partial<SimState>) => {
  sim = { ...sim, ...patch }
  simListeners.forEach((l) => l())
}

export const simStore = {
  subscribe(l: () => void) {
    simListeners.add(l)
    return () => simListeners.delete(l)
  },
  get: () => sim,
  /** Play, resume, or start over if the route had finished. */
  play(totalMin: number) {
    setSim({ playing: true, elapsedMin: sim.elapsedMin >= totalMin ? 0 : sim.elapsedMin })
  },
  pause: () => setSim({ playing: false }),
  restart: () => setSim({ elapsedMin: 0, playing: false }),
  seek: (min: number) => setSim({ elapsedMin: Math.max(0, Number.isFinite(min) ? min : 0) }),
  setSpeed: (speed: SimSpeed) => setSim({ speed }),
}

export const useSim = (): SimState => useSyncExternalStore(simStore.subscribe, simStore.get)

/**
 * Advances the simulation clock while playing. With motion allowed it uses animation frames (smooth);
 * with reduced motion it steps once per second instead. Every timer and frame is cancelled on cleanup.
 */
export function useSimDriver(totalMin: number, motionOn: boolean): void {
  const { playing, speed } = useSim()
  useEffect(() => {
    if (!playing) return
    const advance = (deltaMin: number) => {
      const next = sim.elapsedMin + deltaMin
      if (next >= totalMin) setSim({ elapsedMin: totalMin, playing: false })
      else setSim({ elapsedMin: next })
    }
    if (motionOn) {
      let frame = 0
      let last = performance.now()
      const tick = (now: number) => {
        advance(((now - last) / 1000) * speed)
        last = now
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(frame)
    }
    const id = window.setInterval(() => advance(speed), 1000)
    return () => window.clearInterval(id)
  }, [playing, speed, totalMin, motionOn])
  // Leaving the view stops the clock, so nothing keeps running in the background.
  useEffect(() => () => simStore.pause(), [])
}

// ---------------------------------------------------------------------------
// Real telemetry pipeline (adapter -> validation -> store). Not connected to
// anything by default. The demo mock feed below is a test double.
// ---------------------------------------------------------------------------

let fleetIds: string[] = []
export const setTelemetryFleet = (ids: string[]) => {
  fleetIds = ids
}

export const telemetryStore = new TelemetryStore({ knownVehicleIds: () => fleetIds, now: () => Date.now(), staleAfterMs: 60_000 })
export const telemetryService = new TelemetryService(telemetryStore, {
  now: () => Date.now(),
  setInterval: (fn, ms) => window.setInterval(fn, ms),
  clearInterval: (h) => window.clearInterval(h as number),
})

let version = 0
telemetryService.subscribe(() => {
  version++
})

export interface TelemetryView {
  service: ServiceState
  vehicles: TrackedVehicle[]
  accepted: number
  rejections: Record<IngestRejection, number>
  totalRejected: number
}

export function useTelemetry(): TelemetryView {
  useSyncExternalStore(telemetryService.subscribe.bind(telemetryService), () => version)
  // Freshness changes with time even when nothing arrives, so re-read once a second while mounted.
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [])
  return {
    service: telemetryService.getState(),
    vehicles: telemetryStore.snapshot(),
    accepted: telemetryStore.accepted,
    rejections: { ...telemetryStore.rejections },
    totalRejected: telemetryStore.totalRejected(),
  }
}

const subscribeTelemetryService = (onChange: () => void) => telemetryService.subscribe(onChange)
const getTelemetryServiceState = () => telemetryService.getState()

/**
 * Connection state only (not connected, mock feed, real source, silent, error). Unlike useTelemetry it keeps no
 * once-a-second timer: the service hands out the same state object until the status really changes, so a
 * component that only shows the status, such as the footer, does not re-render on every report.
 */
export const useTelemetryService = (): ServiceState => useSyncExternalStore(subscribeTelemetryService, getTelemetryServiceState)

/** Synthetic coordinates near 0 N, 0 E: deliberately nowhere real, so no one mistakes them for vehicles. */
const MOCK_ORIGIN = { latitude: 0, longitude: 0 }
let mockAdapter: MockTelemetryAdapter | null = null
let mockTimer: number | null = null

export function mockFeedRunning(): boolean {
  return mockAdapter !== null
}

export function startMockFeed(vehicleIds: string[]): void {
  stopMockFeed()
  telemetryStore.clear()
  setTelemetryFleet(vehicleIds)
  const adapter = new MockTelemetryAdapter()
  mockAdapter = adapter
  telemetryService.connect(adapter)
  let step = 0
  const emit = () => {
    step++
    vehicleIds.forEach((id, i) => {
      adapter.push({
        vehicleId: id,
        latitude: MOCK_ORIGIN.latitude + 0.0008 * (i + 1) + 0.00004 * Math.sin(step / 3 + i),
        longitude: MOCK_ORIGIN.longitude + 0.0002 * step + 0.0003 * i,
        recordedAt: new Date().toISOString(),
        source: 'mock',
        speedKph: 28 + (i % 3) * 4,
        headingDeg: 90,
        accuracyM: 6 + i,
      })
    })
  }
  emit()
  mockTimer = window.setInterval(emit, 1000)
}

/** Stops the demo feed, its timer, and the adapter subscription. */
export function stopMockFeed(): void {
  if (mockTimer !== null) window.clearInterval(mockTimer)
  mockTimer = null
  telemetryService.disconnect()
  mockAdapter = null
}

/** Send deliberately bad reports through the real ingestion path to show how they are rejected. */
export function injectBadReport(kind: 'invalid-coordinates' | 'stale' | 'unknown-vehicle', vehicleId: string): void {
  if (!mockAdapter) return
  const base = { vehicleId, latitude: 0.001, longitude: 0.001, recordedAt: new Date().toISOString(), source: 'mock' as const }
  if (kind === 'invalid-coordinates') mockAdapter.push({ ...base, latitude: 123.4 })
  else if (kind === 'stale') mockAdapter.push({ ...base, recordedAt: new Date(Date.now() - 10 * 60_000).toISOString() })
  else mockAdapter.push({ ...base, vehicleId: 'UNKNOWN-VEHICLE' })
}

// ---------------------------------------------------------------------------
// Browser GPS (this device -> backend) and the backend feed (backend -> store).
// They are separate on purpose: the reporter SENDS this device's position; the
// feed READS positions back, so everything shown has passed the backend and
// TelemetryStore.ingest. Either can run without the other.
// ---------------------------------------------------------------------------

/** The one reporter for this browser tab. Sends only between start() and stop(). */
export const gpsReporter = new GpsReporter()

export const useGpsReporter = (): ReporterState => useSyncExternalStore(gpsReporter.subscribe, gpsReporter.getState)

const BACKEND_ADAPTER_ID = 'orbit-backend'

/** True while the backend feed is the connected (or silent) source. */
export function backendFeedRunning(service: ServiceState): boolean {
  return service.adapterId === BACKEND_ADAPTER_ID && (service.status === 'connected' || service.status === 'silent')
}

/**
 * Read positions from the backend through the existing service and store. Replaces the mock feed
 * if it is running, and drops any mock reports so they cannot appear beside real ones.
 */
export function connectBackendFeed(vehicleIds: string[]): void {
  stopMockFeed()
  if (telemetryStore.snapshot().some((v) => v.report?.source === 'mock')) telemetryStore.clear()
  setTelemetryFleet(vehicleIds)
  telemetryService.connect(new BackendTelemetryAdapter())
}

/** Stop reading from the backend. Does nothing if another source is connected. */
export function disconnectBackendFeed(): void {
  if (telemetryService.getState().adapterId === BACKEND_ADAPTER_ID) telemetryService.disconnect()
}
