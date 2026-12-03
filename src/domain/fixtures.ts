import { cityNetwork } from '../data/cityNetwork'
import { DEFAULT_DEPOT_ID, FLEET_TEMPLATES, SAMPLE_DELIVERIES } from '../data/sampleData'
import { optimize, type Delivery, type RoadNetwork, type Vehicle } from '../engine'
import type { DispatchState } from './reoptimize'
import type { WhatIfBase } from './whatif'

/** Fixed demo clock for tests. Never read from the wall clock. */
export const T0 = Date.parse('2026-10-14T08:00:00Z')

/**
 * A straight road with real schematic coordinates (100 map units apart):
 *   depot --13km-- a --6.5km-- b --6.5km-- c
 * Streets run at 26 km/h, so 13 km = 30 min and 6.5 km = 15 min.
 */
export function lineWorld(): RoadNetwork {
  const nodes = [
    { id: 'depot', name: 'Depot', x: 0, y: 0, kind: 'depot' as const },
    { id: 'a', name: 'A', x: 100, y: 0, kind: 'locality' as const },
    { id: 'b', name: 'B', x: 200, y: 0, kind: 'locality' as const },
    { id: 'c', name: 'C', x: 300, y: 0, kind: 'locality' as const },
  ]
  const e = (from: string, to: string, distanceKm: number) => ({ id: `${from}~${to}`, from, to, distanceKm, kind: 'street' as const })
  return { nodes, edges: [e('depot', 'a', 13), e('a', 'b', 6.5), e('b', 'c', 6.5)] }
}

export const dlv = (id: string, nodeId: string, weightKg: number, extra: Partial<Delivery> = {}): Delivery => ({ id, nodeId, recipient: `R ${id}`, weightKg, priority: 'medium', ...extra })
export const veh = (id: string, capacityKg: number, type: Vehicle['type'] = 'Van'): Vehicle => ({ id, type, capacityKg })

/** The shipped sample data, planned with the first four vehicles. */
export function sampleState(vehicleCount = 4): DispatchState {
  const vehicles = FLEET_TEMPLATES.slice(0, vehicleCount).map((v) => ({ ...v }))
  const deliveries = structuredClone(SAMPLE_DELIVERIES)
  const r = optimize({ network: cityNetwork, depotId: DEFAULT_DEPOT_ID, deliveries, vehicles })
  return { network: cityNetwork, depotId: DEFAULT_DEPOT_ID, vehicles, deliveries, plan: r.optimized, startMs: T0 }
}

export function sampleBase(vehicleCount = 4): WhatIfBase {
  const s = sampleState(vehicleCount)
  return { network: s.network, depotId: s.depotId, deliveries: s.deliveries, vehicles: s.vehicles, startMs: T0 }
}

/** State on the tiny line network with the given vehicles and deliveries. */
export function lineState(vehicles: Vehicle[], deliveries: Delivery[]): DispatchState {
  const network = lineWorld()
  const r = optimize({ network, depotId: 'depot', deliveries, vehicles })
  return { network, depotId: 'depot', vehicles, deliveries, plan: r.optimized, startMs: T0 }
}
