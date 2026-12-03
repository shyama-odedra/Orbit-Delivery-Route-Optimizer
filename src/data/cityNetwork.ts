import { isConnected } from '../engine/graph'
import type { Edge, GraphNode, RoadNetwork } from '../engine/types'

// ---------------------------------------------------------------------------
// The demo road network.
//
// A schematic city: a slightly irregular grid of junctions, a river with only
// four bridges, a few diagonal arterials, three depots and 22 delivery
// localities. The river matters: it forces routes to funnel through bridges,
// which is exactly where good sequencing pays off.
//
// The layout is generated from a fixed seed, so it is identical on every run.
// The algorithms never see x/y, only the edges and their distances.
// ---------------------------------------------------------------------------

export const MAP_SIZE = { width: 1000, height: 700 }

/** Real-world kilometres per map unit. */
const KM_PER_UNIT = 0.0125

const COLS = 9
const ROWS = 7
const X0 = 72
const Y0 = 66
const DX = 107
const DY = 93

const id = (c: number, r: number) => `n-${c}-${r}`

/** Named places, keyed by grid position. */
const PLACES: Record<string, { name: string; kind: 'locality' | 'depot' }> = {
  '5,6': { name: 'Makarpura Hub', kind: 'depot' },
  '8,3': { name: 'Waghodia Road Hub', kind: 'depot' },
  '1,0': { name: 'Chhani Hub', kind: 'depot' },
  '3,0': { name: 'Sama', kind: 'locality' },
  '2,1': { name: 'Gorwa', kind: 'locality' },
  '3,1': { name: 'Nizampura', kind: 'locality' },
  '4,1': { name: 'Fatehgunj', kind: 'locality' },
  '6,1': { name: 'Karelibaug', kind: 'locality' },
  '1,2': { name: 'Bhayli', kind: 'locality' },
  '2,2': { name: 'Subhanpura', kind: 'locality' },
  '4,2': { name: 'Sayajigunj', kind: 'locality' },
  '5,2': { name: 'Laxmipura', kind: 'locality' },
  '6,2': { name: 'Harni', kind: 'locality' },
  '1,3': { name: 'Gotri', kind: 'locality' },
  '3,3': { name: 'Alkapuri', kind: 'locality' },
  '5,3': { name: 'Raopura', kind: 'locality' },
  '1,4': { name: 'Atladra', kind: 'locality' },
  '3,4': { name: 'Akota', kind: 'locality' },
  '4,4': { name: 'Race Course', kind: 'locality' },
  '5,4': { name: 'Pratapnagar', kind: 'locality' },
  '6,4': { name: 'Ajwa Road', kind: 'locality' },
  '2,5': { name: 'Vasna', kind: 'locality' },
  '3,5': { name: 'Tandalja', kind: 'locality' },
  '4,5': { name: 'Manjalpur', kind: 'locality' },
  '6,5': { name: 'Tarsali', kind: 'locality' },
}

/** The river centre line. Roads that cross it must use a bridge. */
export const RIVER: { x: number; y: number }[] = [
  { x: -20, y: 392 },
  { x: 130, y: 405 },
  { x: 260, y: 386 },
  { x: 380, y: 402 },
  { x: 500, y: 388 },
  { x: 620, y: 404 },
  { x: 740, y: 390 },
  { x: 860, y: 402 },
  { x: 1020, y: 394 },
]

/** Columns (west to east) where a road is allowed to cross the river. */
const BRIDGE_COLUMNS = new Set([2, 4, 6, 8])

/** Small seeded random generator so the map is the same on every load. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function buildNodes(rand: () => number): GraphNode[] {
  const nodes: GraphNode[] = []
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const place = PLACES[`${c},${r}`]
      nodes.push({
        id: id(c, r),
        name: place?.name ?? `Junction ${c + 1}.${r + 1}`,
        x: Math.round(X0 + c * DX + (rand() - 0.5) * 28),
        y: Math.round(Y0 + r * DY + (rand() - 0.5) * 26),
        kind: place?.kind ?? 'junction',
      })
    }
  }
  return nodes
}

function segmentsCross(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
) {
  const ccw = (p: typeof a, q: typeof a, r: typeof a) => (r.y - p.y) * (q.x - p.x) > (q.y - p.y) * (r.x - p.x)
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d)
}

function crossesRiver(a: GraphNode, b: GraphNode) {
  for (let i = 0; i < RIVER.length - 1; i++) {
    if (segmentsCross(a, b, RIVER[i], RIVER[i + 1])) return true
  }
  return false
}

function buildNetwork(): { network: RoadNetwork; bridgeEdgeIds: string[] } {
  const rand = mulberry32(20261008)
  const nodes = buildNodes(rand)
  const byId = new Map(nodes.map((n) => [n.id, n]))

  interface Candidate {
    a: string
    b: string
    kind: Edge['kind']
    droppable: boolean
    bridgeColumn?: number
  }
  const candidates: Candidate[] = []

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS) {
        const arterial = r === 1 || r === 3 || r === 5
        candidates.push({ a: id(c, r), b: id(c + 1, r), kind: arterial ? 'arterial' : 'street', droppable: !arterial })
      }
      if (r + 1 < ROWS) {
        const arterial = c === 2 || c === 4 || c === 6
        candidates.push({
          a: id(c, r),
          b: id(c, r + 1),
          kind: arterial ? 'arterial' : 'street',
          droppable: !arterial,
          bridgeColumn: c,
        })
      }
    }
  }
  // A few diagonal arterials that cut across the grid.
  for (const [c1, r1, c2, r2] of [
    [3, 1, 4, 2],
    [6, 2, 7, 3],
    [2, 4, 3, 5],
    [5, 4, 6, 5],
  ]) {
    candidates.push({ a: id(c1, r1), b: id(c2, r2), kind: 'arterial', droppable: false })
  }

  const edges: Edge[] = []
  const bridgeEdgeIds: string[] = []
  const dropped: Edge[] = []

  for (const cand of candidates) {
    const a = byId.get(cand.a)!
    const b = byId.get(cand.b)!
    const crosses = crossesRiver(a, b)
    if (crosses && !(cand.bridgeColumn !== undefined && BRIDGE_COLUMNS.has(cand.bridgeColumn))) continue

    const winding = cand.kind === 'arterial' ? 1 + rand() * 0.05 : 1 + rand() * 0.16
    const straight = Math.hypot(a.x - b.x, a.y - b.y) * KM_PER_UNIT
    const edge: Edge = {
      id: `${cand.a}~${cand.b}`,
      from: cand.a,
      to: cand.b,
      distanceKm: Math.round(straight * winding * 10) / 10,
      kind: cand.kind,
    }
    if (crosses) bridgeEdgeIds.push(edge.id)

    // Drop ~12% of ordinary streets so the grid is not perfectly regular.
    if (cand.droppable && !crosses && rand() < 0.12) dropped.push(edge)
    else edges.push(edge)
  }

  // If dropping streets ever split the city, put roads back until it is connected again.
  const network: RoadNetwork = { nodes, edges }
  while (!isConnected(network) && dropped.length) network.edges.push(dropped.pop()!)

  return { network, bridgeEdgeIds }
}

const built = buildNetwork()

export const cityNetwork: RoadNetwork = built.network
export const bridgeEdgeIds: string[] = built.bridgeEdgeIds

/** Candidate depots offered in the planner. */
export const depotNodes = cityNetwork.nodes.filter((n) => n.kind === 'depot')

/** Nodes that can receive a delivery. */
export const localityNodes = cityNetwork.nodes.filter((n) => n.kind === 'locality')

/**
 * City blocks drawn behind the roads. One inset quadrilateral per grid cell;
 * the row of cells that contains the river is left empty.
 */
export const cityBlocks: string[] = (() => {
  const byId = new Map(cityNetwork.nodes.map((n) => [n.id, n]))
  const blocks: string[] = []
  for (let r = 0; r < ROWS - 1; r++) {
    if (r === 3) continue // river corridor
    for (let c = 0; c < COLS - 1; c++) {
      const corners = [id(c, r), id(c + 1, r), id(c + 1, r + 1), id(c, r + 1)].map((k) => byId.get(k)!)
      const cx = corners.reduce((s, p) => s + p.x, 0) / 4
      const cy = corners.reduce((s, p) => s + p.y, 0) / 4
      const inset = 0.16
      blocks.push(
        corners
          .map((p) => `${(p.x + (cx - p.x) * inset).toFixed(1)},${(p.y + (cy - p.y) * inset).toFixed(1)}`)
          .join(' '),
      )
    }
  }
  return blocks
})()
