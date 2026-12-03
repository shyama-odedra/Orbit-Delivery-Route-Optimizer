import type { Edge, GraphNode, RoadNetwork } from './types'

// ---------------------------------------------------------------------------
// Graph representation: an adjacency list.
//
//   adjacency.get('A') -> [{ to: 'B', edge }, { to: 'C', edge }, ...]
//
// Roads are two-way, so every edge is stored under both of its endpoints.
// Dijkstra only ever asks "who are my neighbours and how far are they?",
// and an adjacency list answers that in O(degree).
// ---------------------------------------------------------------------------

export interface Neighbour {
  to: string
  edge: Edge
}

export class RoadGraph {
  readonly nodes = new Map<string, GraphNode>()
  readonly adjacency = new Map<string, Neighbour[]>()
  private edgeLookup = new Map<string, Edge>()

  constructor(network: RoadNetwork) {
    for (const node of network.nodes) {
      this.nodes.set(node.id, node)
      this.adjacency.set(node.id, [])
    }
    for (const edge of network.edges) {
      this.adjacency.get(edge.from)!.push({ to: edge.to, edge })
      this.adjacency.get(edge.to)!.push({ to: edge.from, edge })
      this.edgeLookup.set(pairKey(edge.from, edge.to), edge)
    }
  }

  neighbours(nodeId: string): Neighbour[] {
    return this.adjacency.get(nodeId) ?? []
  }

  /** The road joining two adjacent nodes (in either direction). */
  edgeBetween(a: string, b: string): Edge | undefined {
    return this.edgeLookup.get(pairKey(a, b))
  }

  node(id: string): GraphNode {
    const n = this.nodes.get(id)
    if (!n) throw new Error(`Unknown node: ${id}`)
    return n
  }
}

function pairKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/** True when every node can be reached from the first one. */
export function isConnected(network: RoadNetwork): boolean {
  if (network.nodes.length === 0) return true
  const g = new RoadGraph(network)
  const seen = new Set<string>([network.nodes[0].id])
  const stack = [network.nodes[0].id]
  while (stack.length) {
    const id = stack.pop()!
    for (const { to } of g.neighbours(id)) {
      if (!seen.has(to)) {
        seen.add(to)
        stack.push(to)
      }
    }
  }
  return seen.size === network.nodes.length
}
