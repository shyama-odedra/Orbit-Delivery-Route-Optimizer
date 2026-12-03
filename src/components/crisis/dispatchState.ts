import { cityNetwork } from '../../data/cityNetwork'
import type { DispatchState } from '../../domain/reoptimize'
import type { PlannerApi } from '../../state/PlannerContext'

/** Snapshot of the planner's current plan, or null when no plan matches the current inputs. */
export function plannerDispatchState(p: Pick<PlannerApi, 'result' | 'vehicles' | 'deliveries' | 'depotId' | 'startMs'>): DispatchState | null {
  if (!p.result) return null
  return { network: cityNetwork, depotId: p.depotId, vehicles: p.vehicles, deliveries: p.deliveries, plan: p.result.optimized, startMs: p.startMs }
}
