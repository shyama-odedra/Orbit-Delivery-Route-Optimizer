import type { GraphNode, RoutePlan } from '../../engine'

// ---------------------------------------------------------------------------
// Turns a route (a list of road-network node ids) into drawable geometry:
//  - the polyline in map coordinates, nudged sideways so routes that share a
//    road are drawn side by side instead of on top of each other
//  - cumulative lengths, so we can find "the point 240 units along the route"
//    (this is what moves the vehicle during replay)
//  - the distance at which each stop is reached
// ---------------------------------------------------------------------------

export interface Pt {
  x: number
  y: number
}

export interface RouteGeometry {
  vehicleId: string
  points: Pt[]
  /** SVG path data for the whole route. */
  d: string
  /** Cumulative drawn length (map units) at each point. */
  cumPx: number[]
  /** Cumulative road distance (km) at each point. */
  cumKm: number[]
  lengthPx: number
  /** Distance along the line at which each stop is reached; the last entry is the depot return. */
  stopPx: number[]
  chevrons: { x: number; y: number; angle: number }[]
}

/** Shift a polyline sideways by `offset` map units (keeps joins tidy). */
export function offsetPolyline(points: Pt[], offset: number): Pt[] {
  if (points.length < 2 || offset === 0) return points
  const normals: Pt[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x
    const dy = points[i + 1].y - points[i].y
    const len = Math.hypot(dx, dy) || 1
    normals.push({ x: -dy / len, y: dx / len })
  }
  return points.map((p, i) => {
    const prev = normals[Math.max(0, i - 1)]
    const next = normals[Math.min(normals.length - 1, i)]
    let nx = prev.x + next.x
    let ny = prev.y + next.y
    const len = Math.hypot(nx, ny)
    if (len < 0.2) {
      nx = prev.x
      ny = prev.y // road doubles back on itself
    } else {
      nx /= len
      ny /= len
    }
    const cos = Math.max(0.6, nx * prev.x + ny * prev.y)
    return { x: p.x + (nx * offset) / cos, y: p.y + (ny * offset) / cos }
  })
}

export function buildRouteGeometry(
  route: RoutePlan,
  nodes: Map<string, GraphNode>,
  edgeKm: (a: string, b: string) => number,
  laneIndex: number,
): RouteGeometry {
  const raw = route.nodePath.map((id) => {
    const n = nodes.get(id)!
    return { x: n.x, y: n.y }
  })
  const points = offsetPolyline(raw, 2.4 + laneIndex * 3.2)

  const cumPx: number[] = [0]
  const cumKm: number[] = [0]
  for (let i = 1; i < points.length; i++) {
    cumPx.push(cumPx[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
    cumKm.push(cumKm[i - 1] + edgeKm(route.nodePath[i - 1], route.nodePath[i]))
  }
  const lengthPx = cumPx[cumPx.length - 1]

  // Each leg ends at a stop; find the node index where it ends.
  const stopPx: number[] = []
  let nodeIndex = 0
  for (const leg of route.legs) {
    nodeIndex += leg.nodePath.length - 1
    stopPx.push(cumPx[nodeIndex])
  }

  const geometry: RouteGeometry = {
    vehicleId: route.vehicleId,
    points,
    d: points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' '),
    cumPx,
    cumKm,
    lengthPx,
    stopPx,
    chevrons: [],
  }

  for (let s = 34; s < lengthPx - 14; s += 56) {
    const { x, y, angle } = pointAt(geometry, s)
    geometry.chevrons.push({ x, y, angle })
  }
  return geometry
}

function segmentIndexAt(g: RouteGeometry, distPx: number): number {
  let lo = 0
  let hi = g.cumPx.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (g.cumPx[mid] <= distPx) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Position and heading (degrees) after travelling `distPx` along the route. */
export function pointAt(g: RouteGeometry, distPx: number): { x: number; y: number; angle: number } {
  const d = Math.max(0, Math.min(g.lengthPx, distPx))
  const i = segmentIndexAt(g, d)
  const a = g.points[i]
  const b = g.points[Math.min(i + 1, g.points.length - 1)]
  const segLen = g.cumPx[i + 1] - g.cumPx[i] || 1
  const t = (d - g.cumPx[i]) / segLen
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  }
}

/** Road kilometres covered after travelling `distPx` along the drawn route. */
export function kmAt(g: RouteGeometry, distPx: number): number {
  const d = Math.max(0, Math.min(g.lengthPx, distPx))
  const i = segmentIndexAt(g, d)
  const segLen = g.cumPx[i + 1] - g.cumPx[i] || 1
  const t = (d - g.cumPx[i]) / segLen
  return g.cumKm[i] + (g.cumKm[i + 1] - g.cumKm[i]) * t
}

export function boundsOf(points: Pt[]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY }
}
