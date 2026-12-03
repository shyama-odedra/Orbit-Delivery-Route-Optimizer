// ---------------------------------------------------------------------------
// Core domain types. Everything in /engine depends only on this file.
// ---------------------------------------------------------------------------

/** A location on the road network: a junction, a delivery locality, or a depot. */
export interface GraphNode {
  id: string
  name: string
  /** Position in map units (used by the SVG map only, never by the algorithms). */
  x: number
  y: number
  kind: 'junction' | 'locality' | 'depot'
}

/** A two-way road between two nodes. `distanceKm` is the edge weight. */
export interface Edge {
  id: string
  from: string
  to: string
  distanceKm: number
  /** Arterial roads are faster than local streets (used for travel time only). */
  kind: 'arterial' | 'street'
}

export interface RoadNetwork {
  nodes: GraphNode[]
  edges: Edge[]
}

export type Priority = 'high' | 'medium' | 'low'

export interface Delivery {
  id: string
  /** Node id of the destination locality. */
  nodeId: string
  recipient: string
  weightKg: number
  priority: Priority
  /** Rescheduled from an earlier attempt. Still planned, flagged for dispatch. */
  delayed?: boolean
  /** Already delivered earlier today. Never re-planned. */
  completed?: boolean
  /**
   * Latest acceptable arrival, ISO 8601 WITH a UTC offset (for example 2026-10-14T10:30:00+05:30
   * or ...Z). Optional. Validated by the ETA module, never guessed.
   */
  deadline?: string
  /** Minutes spent at this stop. Overrides the engine default when set. */
  serviceMinutes?: number
  /** When a completed delivery was actually completed (ISO 8601 with offset). Optional. */
  completedAt?: string
}

export type VehicleType = 'Van' | 'Truck'

export interface Vehicle {
  id: string
  type: VehicleType
  capacityKg: number
  /**
   * Node the vehicle starts from. Defaults to the depot. Set it to plan from a vehicle's
   * current position (a graph node), for example when re-planning a route already under way.
   */
  startNodeId?: string
  /** False when the vehicle cannot take work (breakdown, out of service). Defaults to true. */
  available?: boolean
  /** Why the vehicle is unavailable, shown in explanations. */
  unavailableReason?: string
}

/** One road segment between two consecutive stops, expanded into graph nodes. */
export interface Leg {
  fromNodeId: string
  toNodeId: string
  /** Every node visited on the shortest path, endpoints included. */
  nodePath: string[]
  distanceKm: number
  durationMin: number
}

export interface RoutePlan {
  vehicleId: string
  /** Node the route starts from (the depot unless the vehicle was planned from another position). */
  startNodeId: string
  /** Delivery ids in visiting order. */
  stopIds: string[]
  legs: Leg[]
  /** Full depot -> stops -> depot node path, with legs stitched together. */
  nodePath: string[]
  distanceKm: number
  /** Driving time plus a fixed service time per stop. */
  durationMin: number
  loadKg: number
  capacityKg: number
  /** loadKg / capacityKg, 0..1 */
  utilization: number
}

export interface PlanMetrics {
  totalDistanceKm: number
  totalDurationMin: number
  vehiclesUsed: number
  deliveriesAssigned: number
  deliveriesUnassigned: number
  avgStopsPerVehicle: number
  /** Total load carried / total capacity of the vehicles that were used. */
  capacityUtilization: number
  /** Total distance divided by deliveries assigned. Lower is better. */
  kmPerDelivery: number
}

export interface Plan {
  /**
   * baseline  - first-come, first-served dispatch
   * initial   - cheapest-insertion routes BEFORE 2-opt (an intermediate plan, never dispatched)
   * optimized - cheapest-insertion routes after 2-opt
   */
  strategy: 'baseline' | 'initial' | 'optimized' | 'previous'
  routes: RoutePlan[]
  /** Deliveries that were not served by any vehicle in this plan. */
  unassignedIds: string[]
  /** Why each delivery above was not served. Same order as `unassignedIds`. */
  unassigned: UnassignedInfo[]
  /** Delivery ids that are on a route in this plan. */
  servedIds: string[]
  /** True when no route carries more than its vehicle's capacity. */
  capacityFeasible: boolean
  metrics: PlanMetrics
}

export type UnassignedCode =
  | 'exceeds-all-capacities'
  | 'insufficient-remaining-capacity'
  | 'baseline-forward-only'
  | 'unreachable'
  | 'no-vehicles'
  | 'vehicle-unavailable'
  | 'not-in-plan'

/** One vehicle's capacity state at the moment a delivery was considered. */
export interface VehicleCheck {
  vehicleId: string
  capacityKg: number
  loadKg: number
  remainingKg: number
  fits: boolean
  /** True when the vehicle is out of service and was not considered for work. */
  unavailable?: boolean
}

export interface UnassignedInfo {
  deliveryId: string
  weightKg: number
  code: UnassignedCode
  /** Plain-language reason built from the actual numbers that were checked. */
  message: string
  /** Capacity checks performed (empty for unreachable stops, which never reach capacity checks). */
  checks: VehicleCheck[]
}

/** What the assignment step considered for one vehicle. */
export interface CandidateCheck extends VehicleCheck {
  /** Position in the vehicle's route where the delivery would be inserted (0 = first stop). */
  insertionIndex: number | null
  /** Extra kilometres that insertion would add. Null when the delivery does not fit. */
  extraKm: number | null
  /** Capacity left on the vehicle if this delivery were added. Null when it does not fit. */
  remainingAfterKg: number | null
  /** What happened to this candidate, as decided by the engine. */
  outcome: 'chosen' | 'rejected-unavailable' | 'rejected-capacity' | 'rejected-unreachable' | 'rejected-costlier'
}

export interface AssignmentTrace {
  /** 1-based position in the assignment order (priority, then weight). */
  order: number
  deliveryId: string
  weightKg: number
  priority: Priority
  candidates: CandidateCheck[]
  chosenVehicleId: string | null
  chosenIndex: number | null
  extraKm: number | null
  /** True when two or more vehicles tied on added distance and the more-room tie-break decided. */
  tieBreakerApplied: boolean
  reason: string
}

/** One accepted 2-opt move (a segment of the route was reversed because it made the route shorter). */
export interface TwoOptMove {
  vehicleId: string
  /** 1-based count of accepted moves for this vehicle. */
  moveNumber: number
  /** 1-based pass over the route in which the move was found. */
  pass: number
  /** 1-based stop positions of the reversed segment, inclusive. */
  fromPosition: number
  toPosition: number
  /** Delivery ids in the segment, in the order they were visited BEFORE the reversal. */
  reversedStopIds: string[]
  /** Change in route distance (always negative). */
  deltaKm: number
  routeKmAfter: number
}

export interface TwoOptRouteSummary {
  vehicleId: string
  distanceBeforeKm: number
  distanceAfterKm: number
  moves: number
  passes: number
}

export type OptimizationStage = 'analyze' | 'paths' | 'assign' | 'sequence' | 'ready'

export type EngineEventKind =
  | 'stage-start'
  | 'stage-end'
  | 'summary'
  | 'warning'
  | 'assign'
  | 'unassigned'
  | 'two-opt-move'
  | 'two-opt-route'
  | 'done'

/**
 * Something the engine really did, in order. `atMs` is measured with the
 * browser clock while the engine runs; it is never estimated.
 */
export interface EngineEvent {
  seq: number
  atMs: number
  kind: EngineEventKind
  stage?: OptimizationStage
  message: string
  vehicleId?: string
  deliveryId?: string
  data?: Record<string, number | string | boolean | null>
}

export interface PlanRequest {
  network: RoadNetwork
  depotId: string
  deliveries: Delivery[]
  vehicles: Vehicle[]
}

export interface Comparison {
  /** Baseline distance minus optimized distance. Negative when the optimized plan is longer. */
  savedKm: number
  /**
   * Percentage of baseline distance saved. Null when it must not be quoted:
   * the plans serve different deliveries, or the baseline distance is zero.
   */
  reductionPct: number | null
  vehiclesSaved: number
  /**
   * True only when both plans serve exactly the same deliveries and both respect
   * capacity. Distance savings are only a like-for-like claim when this is true.
   */
  valid: boolean
  direction: 'shorter' | 'longer' | 'equal'
  baselineServed: number
  optimizedServed: number
  baselineUnassigned: number
  optimizedUnassigned: number
  /** Served by the baseline but not by the optimized plan. */
  onlyBaselineServed: string[]
  /** Served by the optimized plan but not by the baseline. */
  onlyOptimizedServed: string[]
  baselineFeasible: boolean
  optimizedFeasible: boolean
  /** Distance per served delivery. Null when nothing was served. A rough normalizer, not a like-for-like comparison. */
  baselineKmPerDelivery: number | null
  optimizedKmPerDelivery: number | null
  /** Distance of the cheapest-insertion routes before 2-opt. */
  initialKm: number
  /** Distance removed by 2-opt (initial minus optimized). Same deliveries, so always like-for-like. */
  twoOptSavedKm: number
  /** Plain-language caveats, built from the actual numbers. */
  notes: string[]
}

export interface OptimizationResult {
  request: PlanRequest
  baseline: Plan
  /** Cheapest-insertion routes before 2-opt. */
  initial: Plan
  optimized: Plan
  comparison: Comparison
  /** Every decision made while building the optimized plan. */
  assignmentTrace: AssignmentTrace[]
  twoOptMoves: TwoOptMove[]
  twoOptRoutes: TwoOptRouteSummary[]
  /** What the engine did, in order, with measured timings. */
  events: EngineEvent[]
  /** Non-fatal observations, for example "no open deliveries". */
  warnings: string[]
  /** Deliveries that were planned (not already completed). */
  openDeliveryCount: number
  completedDeliveryCount: number
  totalEngineMs: number
}
