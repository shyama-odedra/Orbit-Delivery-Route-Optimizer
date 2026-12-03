import type { RoadGraph } from './graph'

// ---------------------------------------------------------------------------
// Dijkstra's shortest-path algorithm.
//
// Idea: keep a "frontier" of nodes we have reached but not finalised.
// Always finalise the frontier node with the smallest known distance next.
// Because edge weights are never negative, that distance can no longer improve.
// Then relax its neighbours: if going through this node is shorter than the
// distance we had for a neighbour, update it and remember where we came from.
//
// A binary min-heap makes "pick the smallest frontier node" O(log n),
// giving O((V + E) log V) overall.
// ---------------------------------------------------------------------------

class MinHeap {
  private items: { id: string; priority: number }[] = []

  get size() {
    return this.items.length
  }

  push(id: string, priority: number) {
    this.items.push({ id, priority })
    this.siftUp(this.items.length - 1)
  }

  pop(): { id: string; priority: number } | undefined {
    const top = this.items[0]
    const last = this.items.pop()
    if (this.items.length > 0 && last) {
      this.items[0] = last
      this.siftDown(0)
    }
    return top
  }

  private siftUp(i: number) {
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.items[parent].priority <= this.items[i].priority) break
      ;[this.items[parent], this.items[i]] = [this.items[i], this.items[parent]]
      i = parent
    }
  }

  private siftDown(i: number) {
    const n = this.items.length
    for (;;) {
      const l = 2 * i + 1
      const r = l + 1
      let smallest = i
      if (l < n && this.items[l].priority < this.items[smallest].priority) smallest = l
      if (r < n && this.items[r].priority < this.items[smallest].priority) smallest = r
      if (smallest === i) break
      ;[this.items[smallest], this.items[i]] = [this.items[i], this.items[smallest]]
      i = smallest
    }
  }
}

export interface ShortestPathTree {
  source: string
  /** Shortest known distance (km) from the source to every reachable node. */
  dist: Map<string, number>
  /** For each node, the node we arrived from on its shortest path. */
  prev: Map<string, string>
}

/** Single-source Dijkstra: shortest distance from `source` to every node. */
export function dijkstraFrom(graph: RoadGraph, source: string): ShortestPathTree {
  const dist = new Map<string, number>()
  const prev = new Map<string, string>()
  const done = new Set<string>()
  const heap = new MinHeap()

  dist.set(source, 0)
  heap.push(source, 0)

  while (heap.size > 0) {
    const { id: current, priority: d } = heap.pop()!
    if (done.has(current)) continue // stale heap entry: a shorter one was already processed
    done.add(current)

    for (const { to, edge } of graph.neighbours(current)) {
      if (done.has(to)) continue
      const candidate = d + edge.distanceKm
      if (candidate < (dist.get(to) ?? Infinity)) {
        dist.set(to, candidate) // relax the edge
        prev.set(to, current)
        heap.push(to, candidate)
      }
    }
  }

  return { source, dist, prev }
}

/** Walk the `prev` pointers backwards to rebuild the node path to `target`. */
export function pathTo(tree: ShortestPathTree, target: string): string[] {
  if (!tree.dist.has(target)) return []
  const path = [target]
  let cursor = target
  while (cursor !== tree.source) {
    cursor = tree.prev.get(cursor)!
    path.push(cursor)
  }
  return path.reverse()
}

export interface ShortestPath {
  path: string[]
  distanceKm: number
}

/** Convenience wrapper: shortest path and distance between two nodes. */
export function shortestPath(graph: RoadGraph, from: string, to: string): ShortestPath {
  const tree = dijkstraFrom(graph, from)
  return { path: pathTo(tree, to), distanceKm: tree.dist.get(to) ?? Infinity }
}
