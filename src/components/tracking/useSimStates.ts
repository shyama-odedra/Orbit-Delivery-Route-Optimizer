import { useMemo } from 'react'
import { cityNetwork } from '../../data/cityNetwork'
import { buildTimeline, simulateAt, type SimTimeline, type SimulatedState } from '../../domain/trackingSim'
import { usePlanner } from '../../state/PlannerContext'
import { useSim } from '../../state/trackingStore'

export interface SimView {
  /** False when there is no plan to simulate. */
  available: boolean
  timelines: Map<string, SimTimeline>
  states: SimulatedState[]
  /** Length of the longest route in simulated minutes. */
  totalMin: number
  elapsedMin: number
}

/** Simulated state of every vehicle on the optimized plan, at the current simulation time. */
export function useSimStates(): SimView {
  const p = usePlanner()
  const { elapsedMin } = useSim()
  const plan = p.result?.optimized ?? null
  const timelines = useMemo(() => {
    const m = new Map<string, SimTimeline>()
    if (plan) for (const r of plan.routes) m.set(r.vehicleId, buildTimeline(r, cityNetwork, p.deliveries))
    return m
  }, [plan, p.deliveries])
  const totalMin = useMemo(() => Math.max(0, ...[...timelines.values()].map((t) => t.totalMin)), [timelines])
  const states = useMemo(() => (plan ? plan.routes.map((r) => simulateAt(timelines.get(r.vehicleId)!, r, cityNetwork, elapsedMin)) : []), [plan, timelines, elapsedMin])
  return { available: plan !== null && plan.routes.length > 0, timelines, states, totalMin, elapsedMin }
}

export const PHASE_LABEL: Record<SimulatedState['phase'], string> = {
  'not-started': 'Not yet departed',
  driving: 'Driving',
  servicing: 'At a stop',
  finished: 'Back at the depot',
}
