import type { TelemetryAdapter, VehiclePositionReport } from './vehicleTelemetry'

/**
 * A test double for the telemetry pipeline. It produces NOTHING on its own: a test (or the
 * demo feed in the Tracking view) calls push(). Reports it carries should use source "mock".
 */
export class MockTelemetryAdapter implements TelemetryAdapter {
  readonly id = 'mock'
  readonly label = 'Mock telemetry (test double, not real vehicles)'
  private handlers: { onReport: (r: VehiclePositionReport) => void; onError: (e: Error) => void }[] = []
  subscribeCalls = 0
  unsubscribeCalls = 0

  get activeSubscriptions(): number {
    return this.handlers.length
  }

  subscribe(onReport: (r: VehiclePositionReport) => void, onError: (e: Error) => void): () => void {
    this.subscribeCalls++
    const h = { onReport, onError }
    this.handlers.push(h)
    return () => {
      this.unsubscribeCalls++
      this.handlers = this.handlers.filter((x) => x !== h)
    }
  }

  /** Deliver a report to every active subscriber. Accepts anything so tests can send bad data. */
  push(report: unknown): void {
    for (const h of [...this.handlers]) h.onReport(report as VehiclePositionReport)
  }

  fail(error: Error): void {
    for (const h of [...this.handlers]) h.onError(error)
  }
}
