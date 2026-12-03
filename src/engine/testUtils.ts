import type { Delivery, Edge, GraphNode, PlanRequest, RoadNetwork, Vehicle } from './types'

/** Tiny hand-made networks for tests. Positions are irrelevant to the algorithms. */
export function makeNetwork(nodeIds: string[], edges: [string, string, number][]): RoadNetwork {
  const nodes: GraphNode[] = nodeIds.map((id) => ({ id, name: id.toUpperCase(), x: 0, y: 0, kind: id === 'depot' ? 'depot' : 'locality' }))
  const es: Edge[] = edges.map(([from, to, distanceKm]) => ({ id: `${from}~${to}`, from, to, distanceKm, kind: 'street' }))
  return { nodes, edges: es }
}

export const delivery = (id: string, nodeId: string, weightKg: number, extra: Partial<Delivery> = {}): Delivery => ({
  id,
  nodeId,
  recipient: `Recipient ${id}`,
  weightKg,
  priority: 'medium',
  ...extra,
})

export const vehicle = (id: string, capacityKg: number): Vehicle => ({ id, type: 'Van', capacityKg })

export function request(network: RoadNetwork, deliveries: Delivery[], vehicles: Vehicle[], depotId = 'depot'): PlanRequest {
  return { network, depotId, deliveries, vehicles }
}

/**
 * A straight road:  depot - a - b - c - d  (1 km each).
 * Stops are on one line, so the best route is out and back in order.
 */
export const lineNetwork = () =>
  makeNetwork(['depot', 'a', 'b', 'c', 'd'], [
    ['depot', 'a', 1],
    ['a', 'b', 1],
    ['b', 'c', 1],
    ['c', 'd', 1],
  ])

/**
 * A small network found by search where cheapest insertion builds a route that
 * 2-opt can still improve (29.7 km -> 27.4 km with one accepted move).
 * Priorities force the insertion order that produces the weaker route.
 */
export const twoOptFixture = () => ({
  network: makeNetwork(['depot', 'a', 'b', 'c', 'd', 'e'], [
    ['depot', 'a', 6.6],
    ['depot', 'c', 6.5],
    ['depot', 'e', 6.3],
    ['a', 'b', 3.8],
    ['a', 'c', 7.4],
    ['a', 'd', 2.4],
    ['b', 'c', 4.4],
    ['b', 'e', 2.6],
    ['c', 'd', 9.3],
    ['c', 'e', 5.4],
    ['d', 'e', 4.9],
  ]),
  deliveries: [
    delivery('DA', 'a', 1, { priority: 'high' }),
    delivery('DB', 'b', 1, { priority: 'high' }),
    delivery('DC', 'c', 1, { priority: 'low' }),
    delivery('DD', 'd', 1, { priority: 'low' }),
    delivery('DE', 'e', 1, { priority: 'high' }),
  ],
})
