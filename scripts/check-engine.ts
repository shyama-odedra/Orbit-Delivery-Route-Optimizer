// Run with: npm run check:engine
// Verifies the engine on the sample data, independently of the UI.
import { cityNetwork } from '../src/data/cityNetwork'
import { DEFAULT_DEPOT_ID, DEFAULT_VEHICLE_COUNT, FLEET_TEMPLATES, SAMPLE_DELIVERIES } from '../src/data/sampleData'
import { RoadGraph, dijkstraFrom, isConnected, optimize } from '../src/engine'

let failures = 0
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`)
  if (!ok) failures++
}

check('road network is connected', isConnected(cityNetwork))

// Dijkstra vs Bellman-Ford on every node pair from the depot.
const graph = new RoadGraph(cityNetwork)
const tree = dijkstraFrom(graph, DEFAULT_DEPOT_ID)
const bf = new Map(cityNetwork.nodes.map((n) => [n.id, Infinity]))
bf.set(DEFAULT_DEPOT_ID, 0)
for (let i = 0; i < cityNetwork.nodes.length; i++) {
  for (const e of cityNetwork.edges) {
    const a = bf.get(e.from)!
    const b = bf.get(e.to)!
    if (a + e.distanceKm < b) bf.set(e.to, a + e.distanceKm)
    if (b + e.distanceKm < a) bf.set(e.from, b + e.distanceKm)
  }
}
let maxDiff = 0
for (const [node, d] of bf) maxDiff = Math.max(maxDiff, Math.abs(d - (tree.dist.get(node) ?? Infinity)))
check('Dijkstra matches Bellman-Ford from the depot', maxDiff < 1e-9, `(max diff ${maxDiff})`)

const request = {
  network: cityNetwork,
  depotId: DEFAULT_DEPOT_ID,
  deliveries: SAMPLE_DELIVERIES,
  vehicles: FLEET_TEMPLATES.slice(0, DEFAULT_VEHICLE_COUNT),
}
const result = optimize(request)
const { baseline, optimized, comparison } = result

const fmt = (n: number) => n.toFixed(1)
console.log('\nBaseline  ', fmt(baseline.metrics.totalDistanceKm), 'km,', baseline.metrics.vehiclesUsed, 'vehicles,', Math.round(baseline.metrics.capacityUtilization * 100) + '% utilised')
console.log('Optimized ', fmt(optimized.metrics.totalDistanceKm), 'km,', optimized.metrics.vehiclesUsed, 'vehicles,', Math.round(optimized.metrics.capacityUtilization * 100) + '% utilised')
console.log(
  'Saved     ',
  fmt(comparison.savedKm),
  'km',
  comparison.reductionPct === null ? '(percentage withheld: plans are not like-for-like)' : '(' + fmt(comparison.reductionPct) + '%)',
  '| same workload:',
  comparison.valid,
  '| 2-opt moves:',
  result.twoOptMoves.length,
  '\n',
)
for (const r of optimized.routes) {
  console.log(' ', r.vehicleId, r.stopIds.join(' > '), '|', fmt(r.distanceKm), 'km,', r.loadKg + '/' + r.capacityKg, 'kg,', Math.round(r.durationMin), 'min')
}

check('plans serve the same deliveries, so the saving is like-for-like', comparison.valid)
check('optimized is shorter than baseline', comparison.savedKm > 0)
check('no vehicle is over capacity', optimized.routes.every((r) => r.loadKg <= r.capacityKg) && baseline.routes.every((r) => r.loadKg <= r.capacityKg))
const open = SAMPLE_DELIVERIES.filter((d) => !d.completed)
const assigned = optimized.routes.flatMap((r) => r.stopIds)
check('every open delivery is assigned exactly once', assigned.length === open.length && new Set(assigned).size === open.length)
check('completed deliveries are not planned', !assigned.some((id) => SAMPLE_DELIVERIES.find((d) => d.id === id)?.completed))
check('routes start and end at the depot', optimized.routes.every((r) => r.nodePath[0] === DEFAULT_DEPOT_ID && r.nodePath[r.nodePath.length - 1] === DEFAULT_DEPOT_ID))

// Distance reported for each route equals the sum of its road edges.
const edgeSum = (path: string[]) => path.slice(1).reduce((s, n, i) => s + graph.edgeBetween(path[i], n)!.distanceKm, 0)
check('route distance equals sum of road edges', optimized.routes.every((r) => Math.abs(edgeSum(r.nodePath) - r.distanceKm) < 1e-6))

// Capacity too small: the extra deliveries should stay unassigned, not overload a vehicle.
const tight = optimize({ ...request, vehicles: FLEET_TEMPLATES.slice(0, 2) })
check('over-capacity deliveries are left unassigned', tight.optimized.metrics.deliveriesUnassigned > 0 && tight.optimized.routes.every((r) => r.loadKg <= r.capacityKg), `(${tight.optimized.metrics.deliveriesUnassigned} unassigned with 2 vehicles)`)

process.exit(failures ? 1 : 0)
