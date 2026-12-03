import { describe, expect, it } from 'vitest'
import { cityNetwork } from '../data/cityNetwork'
import { DEFAULT_DEPOT_ID, FLEET_TEMPLATES, SAMPLE_DELIVERIES } from '../data/sampleData'
import { optimize, type OptimizationResult } from '../engine'
import { describeVsBaseline, engineStatus, summarizeOps, telemetryStatusLine } from './opsSummary'

const run = (vehicleCount: number): OptimizationResult =>
  optimize({ network: cityNetwork, depotId: DEFAULT_DEPOT_ID, deliveries: structuredClone(SAMPLE_DELIVERIES), vehicles: FLEET_TEMPLATES.slice(0, vehicleCount).map((v) => ({ ...v })) })

describe('summarizeOps', () => {
  it('reads every figure straight from the engine result', () => {
    const result = run(4)
    const s = summarizeOps({ deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 4), result })
    expect(s.plan).not.toBeNull()
    expect(s.plan!.distanceKm).toBe(result.optimized.metrics.totalDistanceKm)
    expect(s.plan!.vehiclesUsed).toBe(result.optimized.metrics.vehiclesUsed)
    expect(s.plan!.deliveriesServed).toBe(result.optimized.metrics.deliveriesAssigned)
    expect(s.plan!.deliveriesUnassigned).toBe(result.optimized.metrics.deliveriesUnassigned)
    expect(s.plan!.engineMs).toBe(result.totalEngineMs)
    expect(s.openDeliveries).toBe(result.openDeliveryCount)
    expect(s.vehiclesAvailable).toBe(4)
  })

  it('has no plan figures at all when there is no plan for the current inputs', () => {
    const s = summarizeOps({ deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 4), result: null })
    expect(s.plan).toBeNull()
    // Inputs are still known, so these remain.
    expect(s.openDeliveries).toBe(SAMPLE_DELIVERIES.filter((d) => !d.completed).length)
    expect(s.vehiclesAvailable).toBe(4)
  })

  it('does not count completed deliveries as open, or unavailable vehicles as available', () => {
    const s = summarizeOps({
      deliveries: [{ completed: true }, { completed: false }, {}],
      vehicles: [{ available: false }, { available: true }, {}],
      result: null,
    })
    expect(s.openDeliveries).toBe(2)
    expect(s.vehiclesAvailable).toBe(2)
  })

  it('reports a distance comparison only when the engine says the plans are like-for-like', () => {
    const result = run(4)
    const s = summarizeOps({ deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 4), result })
    expect(result.comparison.valid).toBe(true)
    expect(s.plan!.vsBaseline.kind).toBe('like-for-like')
    const text = describeVsBaseline(s.plan!.vsBaseline)
    expect(text.value).toContain('km')
    expect(text.value).toContain('shorter')
  })

  it('withholds the distance claim and the percentage when the plans serve different deliveries', () => {
    const real = run(4)
    const forced: OptimizationResult = { ...real, comparison: { ...real.comparison, valid: false, reductionPct: null, baselineServed: 12, optimizedServed: 16 } }
    const s = summarizeOps({ deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 4), result: forced })
    expect(s.plan!.vsBaseline).toEqual({ kind: 'not-comparable', baselineServed: 12, optimizedServed: 16 })
    const text = describeVsBaseline(s.plan!.vsBaseline)
    expect(text.value).toBe('Not comparable')
    expect(`${text.value} ${text.note}`).not.toMatch(/%|shorter|longer|saved/)
    expect(text.note).toContain('12')
    expect(text.note).toContain('16')
  })

  it('never turns a missing percentage into a number', () => {
    const text = describeVsBaseline({ kind: 'like-for-like', savedKm: 4.2, reductionPct: null, direction: 'shorter', served: 5 })
    expect(text.value).toBe('4.2 km shorter')
    expect(text.value).not.toMatch(/NaN|Infinity|%/)
  })

  it('says "longer" when the optimized plan is longer, and "same" when equal', () => {
    expect(describeVsBaseline({ kind: 'like-for-like', savedKm: -3, reductionPct: -5, direction: 'longer', served: 8 }).value).toBe('3.0 km longer (5.0%)')
    expect(describeVsBaseline({ kind: 'like-for-like', savedKm: 0, reductionPct: 0, direction: 'equal', served: 8 }).value).toBe('Same distance')
  })

  it('stays consistent with the engine for a fleet too small to serve everything', () => {
    const result = run(1)
    const s = summarizeOps({ deliveries: SAMPLE_DELIVERIES, vehicles: FLEET_TEMPLATES.slice(0, 1), result })
    expect(s.plan!.vsBaseline.kind).toBe(result.comparison.valid ? 'like-for-like' : 'not-comparable')
    expect(s.plan!.deliveriesUnassigned).toBe(result.optimized.metrics.deliveriesUnassigned)
  })
})

describe('engineStatus', () => {
  it('reports a rejected run, a missing plan and a current plan distinctly', () => {
    const result = run(4)
    expect(engineStatus(null, 'The input cannot be planned.')).toMatchObject({ value: 'Last run rejected', tone: 'attention' })
    expect(engineStatus(null, null)).toMatchObject({ value: 'No plan for current inputs', tone: 'attention' })
    const ok = engineStatus(result, null)
    expect(ok).toMatchObject({ value: 'Plan matches inputs', tone: 'ok' })
    expect(ok.detail).toContain(`${result.totalEngineMs.toFixed(1)} ms`)
    expect(ok.detail).toContain('this browser')
  })
})

describe('telemetryStatusLine', () => {
  const line = (status: Parameters<typeof telemetryStatusLine>[0]['status'], realSource = false, adapterLabel: string | null = null) => telemetryStatusLine({ status, realSource, adapterLabel })

  it('calls the default state "Not connected" and says positions are simulated', () => {
    const l = line('not-configured')
    expect(l.value).toBe('Not connected')
    expect(l.detail).toMatch(/simulated/i)
    expect(l.tone).toBe('none')
  })

  it('says "Real telemetry connected" only for a real, non-mock source', () => {
    expect(line('connected', true, 'Acme telematics').value).toBe('Real telemetry connected')
    expect(line('connected', true, 'Acme telematics').detail).toBe('Acme telematics')
    const mock = line('connected', false, 'Mock feed')
    expect(mock.value).toBe('Mock feed running')
    expect(mock.value).not.toMatch(/real/i)
    expect(mock.detail).toMatch(/not GPS/i)
  })

  it('never shows a healthy tone for a silent, failed or disconnected source', () => {
    expect(line('silent', true, 'x').tone).toBe('attention')
    expect(line('error').tone).toBe('attention')
    expect(line('disconnected').tone).toBe('none')
  })
})
