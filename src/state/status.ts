import type { Delivery } from '../engine'
import type { ReplayState } from './replayStore'

export type DeliveryStatus = 'pending' | 'assigned' | 'completed' | 'delayed'

export interface StopInfo {
  vehicleId: string
  /** 1-based position in the route. */
  stopNumber: number
}

export const STATUS_LABEL: Record<DeliveryStatus, string> = {
  pending: 'Pending',
  assigned: 'Assigned',
  completed: 'Completed',
  delayed: 'Delayed',
}

/**
 * pending   - not on any route (plan not run, or no vehicle had room)
 * assigned  - on a route in the plan being shown
 * completed - delivered earlier today, or reached during the current replay
 * delayed   - rescheduled from an earlier attempt (it is still planned)
 */
export function getDeliveryStatus(
  delivery: Delivery,
  stopInfo: Map<string, StopInfo>,
  reachedIds: string[],
): DeliveryStatus {
  if (delivery.completed || reachedIds.includes(delivery.id)) return 'completed'
  if (delivery.delayed) return 'delayed'
  return stopInfo.has(delivery.id) ? 'assigned' : 'pending'
}

export type VehicleStatusTone = 'neutral' | 'active' | 'ready' | 'warn'

export function getVehicleStatus(
  vehicleId: string,
  hasPlan: boolean,
  hasRoute: boolean,
  replay: ReplayState,
): { label: string; tone: VehicleStatusTone } {
  if (replay.vehicleId === vehicleId) {
    switch (replay.phase) {
      case 'driving':
        return { label: 'Replay: driving', tone: 'active' }
      case 'unloading':
        return { label: 'Replay: unloading', tone: 'active' }
      case 'returning':
        return { label: 'Replay: returning', tone: 'active' }
      case 'done':
        return { label: 'Replay: finished', tone: 'ready' }
    }
  }
  if (!hasPlan) return { label: 'Idle', tone: 'neutral' }
  return hasRoute ? { label: 'Optimized', tone: 'ready' } : { label: 'Standby', tone: 'neutral' }
}
