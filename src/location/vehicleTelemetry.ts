// ---------------------------------------------------------------------------
// Vehicle GPS integration point. NOTHING in Orbit is connected to real vehicle
// hardware today. This file only defines the shape a real integration must
// provide, so it can be added later without touching the optimizer or the UI
// components. See "Connecting real vehicle GPS" in the README.
//
// Keep these four things separate, they are not interchangeable:
//   - a browser location        (location/geolocation.ts, one fix, the user's device)
//   - a vehicle GPS report      (this file, from a device or telematics API)
//   - a simulated vehicle       (the route replay, always labelled as simulation)
//   - a delivery stop / road node (stored data in the planner)
// ---------------------------------------------------------------------------

/** 'mock' is a test double. It is never real vehicle data and the UI always labels it as such. */
export type PositionSource = 'gps-device' | 'telematics-api' | 'mock'

export interface VehiclePositionReport {
  vehicleId: string
  /** WGS84 degrees. */
  latitude: number
  longitude: number
  /** When the device recorded the fix (ISO 8601). Not when it arrived. */
  recordedAt: string
  source: PositionSource
  speedKph?: number
  headingDeg?: number
  accuracyM?: number
}

export interface TelemetryAdapter {
  /** Short stable id, for example "samsara" or "custom-websocket". */
  readonly id: string
  /** Human label shown in the UI. */
  readonly label: string
  /** Start receiving reports. Returns a function that stops everything and releases connections. */
  subscribe(onReport: (report: VehiclePositionReport) => void, onError: (error: Error) => void): () => void
}

export type TelemetryStatus = { connected: false; reason: string } | { connected: true; adapterId: string; label: string }

/** The adapter in use today: none. */
export const NO_TELEMETRY_STATUS: TelemetryStatus = {
  connected: false,
  reason: 'No vehicle GPS source is configured. Vehicle movement shown in Orbit is a replay simulation of the planned route.',
}

export function telemetryStatus(adapter?: TelemetryAdapter): TelemetryStatus {
  return adapter ? { connected: true, adapterId: adapter.id, label: adapter.label } : NO_TELEMETRY_STATUS
}
