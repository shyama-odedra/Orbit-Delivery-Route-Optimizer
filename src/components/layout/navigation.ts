import type { IconName } from '../ui/Icon'
import type { PageId } from '../../state/PlannerContext'

export interface NavItem {
  id: PageId
  label: string
  icon: IconName
  /** One line shown under the title in the top bar. */
  blurb: string
  /** Does the centre of this view show the route map? */
  hasMap: boolean
}

// Every entry here is a working view. Nothing is listed as a placeholder.
export const NAV: NavItem[] = [
  { id: 'map', label: 'Map', icon: 'map', blurb: 'Plan and review routes on the sample road network', hasMap: true },
  { id: 'dispatch', label: 'Dispatch', icon: 'dispatch', blurb: 'Which vehicle serves each delivery, and why', hasMap: true },
  { id: 'routes', label: 'Routes', icon: 'routes', blurb: 'Stop order, distance and replay for each route', hasMap: true },
  { id: 'tracking', label: 'Vehicle Tracking', icon: 'tracking', blurb: 'Simulated positions along planned routes, and a real-telemetry pipeline', hasMap: false },
  { id: 'crisis', label: 'Crisis Simulator', icon: 'crisis', blurb: 'Simulate a disruption and re-plan with the real engine', hasMap: false },
  { id: 'whatif', label: 'What-If Lab', icon: 'whatif', blurb: 'Compare fleets, demand and cost assumptions side by side', hasMap: false },
  { id: 'lab', label: 'Optimization Lab', icon: 'lab', blurb: 'Baseline, construction and 2-opt, compared step by step', hasMap: false },
  { id: 'fleet', label: 'Fleet', icon: 'truck', blurb: 'Vehicles, capacity and load for the current plan', hasMap: false },
  { id: 'deliveries', label: 'Deliveries', icon: 'package', blurb: 'Every delivery and where the plan puts it', hasMap: false },
  { id: 'analytics', label: 'Analytics', icon: 'chart', blurb: 'Plan metrics computed from the current run', hasMap: false },
  { id: 'settings', label: 'Settings', icon: 'settings', blurb: 'Motion, intro and layout preferences', hasMap: false },
]

export const navItem = (id: PageId): NavItem => NAV.find((n) => n.id === id) ?? NAV[0]
