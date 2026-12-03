import { RoadGraph, SPEED_KPH, serviceMinutesFor, type Delivery, type RoadNetwork, type RoutePlan } from '../engine'

// ---------------------------------------------------------------------------
// SIMULATED vehicle position. Computed from the planned route's geometry and
// a simulated clock. These are positions on the schematic map, measured in
// map units. They are not geographic coordinates and not GPS.
//
// Time model (matches the engine and the ETA module):
//   driving along an edge takes distance / road-class speed
//   each stop then takes the delivery's service minutes
// ---------------------------------------------------------------------------

export interface SimSegment {
  kind: 'drive' | 'service'
  startMin: number
  endMin: number
  fromNodeId: string
  toNodeId: string
  km: number
  /** For service segments: the delivery being served. */
  deliveryId?: string
}

export interface SimTimeline {
  vehicleId: string
  segments: SimSegment[]
  totalMin: number
  totalKm: number
}

export function buildTimeline(route: RoutePlan, network: RoadNetwork, deliveries: Delivery[]): SimTimeline {
  const graph = new RoadGraph(network)
  const byId = new Map(deliveries.map((d) => [d.id, d]))
  const segments: SimSegment[] = []
  let t = 0
  let totalKm = 0
  route.legs.forEach((leg, i) => {
    for (let k = 0; k < leg.nodePath.length - 1; k++) {
      const a = leg.nodePath[k]
      const b = leg.nodePath[k + 1]
      const edge = graph.edgeBetween(a, b)
      if (!edge) throw new Error(`Route uses a road that does not exist: ${a} to ${b}.`)
      const minutes = (edge.distanceKm / SPEED_KPH[edge.kind]) * 60
      segments.push({ kind: 'drive', startMin: t, endMin: t + minutes, fromNodeId: a, toNodeId: b, km: edge.distanceKm })
      t += minutes
      totalKm += edge.distanceKm
    }
    if (i < route.stopIds.length) {
      const d = byId.get(route.stopIds[i])
      const service = d ? serviceMinutesFor(d) : 0
      segments.push({ kind: 'service', startMin: t, endMin: t + service, fromNodeId: leg.toNodeId, toNodeId: leg.toNodeId, km: 0, deliveryId: route.stopIds[i] })
      t += service
    }
  })
  return { vehicleId: route.vehicleId, segments, totalMin: t, totalKm }
}

export interface SimulatedState {
  vehicleId: string
  /** Always "simulated". Rendered next to every simulated value. */
  source: 'simulated'
  elapsedMin: number
  phase: 'not-started' | 'driving' | 'servicing' | 'finished'
  /** Schematic map units. NOT latitude/longitude. */
  x: number
  y: number
  /** Compass-style bearing on the schematic map: 0 = up, 90 = right. Null while stationary at the start. */
  headingDeg: number | null
  /** The last graph node the vehicle has reached. */
  lastNodeId: string
  kmDriven: number
  remainingKm: number
  totalKm: number
  /** Fraction of the route's TIME that has elapsed, 0 to 1. */
  progress: number
  currentStopId: string | null
  nextStopId: string | null
  completedStopIds: string[]
  /** Minute at which each completed stop finished service. */
  completedAtMin: Record<string, number>
}

export function simulateAt(timeline: TimelineLike, route: RoutePlan, network: RoadNetwork, elapsedMin: number): SimulatedState {
  const nodes = new Map(network.nodes.map((n) => [n.id, n]))
  const t = Math.max(0, Math.min(elapsedMin, timeline.totalMin))
  const pos = (id: string) => nodes.get(id) ?? { x: 0, y: 0 }
  const completedAtMin: Record<string, number> = {}
  let kmDriven = 0
  let current: SimSegment | undefined
  for (const s of timeline.segments) {
    if (s.kind === 'service' && s.deliveryId && s.endMin <= t) completedAtMin[s.deliveryId] = s.endMin
    if (s.endMin <= t) {
      if (s.kind === 'drive') kmDriven += s.km
      continue
    }
    if (s.startMin <= t) current = s
    break
  }
  const completedStopIds = route.stopIds.filter((id) => id in completedAtMin)

  let phase: SimulatedState['phase']
  let x: number, y: number, headingDeg: number | null = null, lastNodeId: string, currentStopId: string | null = null
  if (!current) {
    phase = t <= 0 && timeline.totalMin > 0 ? 'not-started' : 'finished'
    const nodeId = phase === 'finished' || timeline.segments.length === 0 ? route.legs[route.legs.length - 1]?.toNodeId ?? route.startNodeId : route.startNodeId
    ;({ x, y } = pos(nodeId))
    lastNodeId = nodeId
  } else if (current.kind === 'drive') {
    phase = 'driving'
    const f = current.endMin === current.startMin ? 1 : (t - current.startMin) / (current.endMin - current.startMin)
    const a = pos(current.fromNodeId)
    const b = pos(current.toNodeId)
    x = a.x + (b.x - a.x) * f
    y = a.y + (b.y - a.y) * f
    headingDeg = (((Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI) + 360) % 360
    kmDriven += current.km * f
    lastNodeId = f >= 1 ? current.toNodeId : current.fromNodeId
  } else {
    phase = 'servicing'
    ;({ x, y } = pos(current.fromNodeId))
    lastNodeId = current.fromNodeId
    currentStopId = current.deliveryId ?? null
  }
  // At or before the departure time the vehicle has not left yet, so it has no heading.
  if (elapsedMin <= 0 && timeline.totalMin > 0) {
    phase = 'not-started'
    headingDeg = null
  }
  const nextStopId = route.stopIds.find((id) => !(id in completedAtMin) && id !== currentStopId) ?? null
  return {
    vehicleId: route.vehicleId,
    source: 'simulated',
    elapsedMin: t,
    phase,
    x,
    y,
    headingDeg,
    lastNodeId,
    kmDriven,
    remainingKm: Math.max(0, timeline.totalKm - kmDriven),
    totalKm: timeline.totalKm,
    progress: timeline.totalMin > 0 ? t / timeline.totalMin : 1,
    currentStopId,
    nextStopId,
    completedStopIds,
    completedAtMin,
  }
}

type TimelineLike = SimTimeline

export function simulateRoute(route: RoutePlan, network: RoadNetwork, deliveries: Delivery[], elapsedMin: number): SimulatedState {
  return simulateAt(buildTimeline(route, network, deliveries), route, network, elapsedMin)
}
