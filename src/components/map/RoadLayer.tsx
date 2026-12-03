import { memo } from 'react'
import { MAP_SIZE, RIVER, bridgeEdgeIds, cityBlocks, cityNetwork } from '../../data/cityNetwork'

// The static base map: city blocks, river, roads. Drawn once and never
// re-rendered. Roads are batched into a few big paths (casing under fill) so
// the SVG stays light even with the whole network on screen.

const nodes = new Map(cityNetwork.nodes.map((n) => [n.id, n]))

function segments(filter: (id: string, kind: string) => boolean) {
  return cityNetwork.edges
    .filter((e) => filter(e.id, e.kind))
    .map((e) => {
      const a = nodes.get(e.from)!
      const b = nodes.get(e.to)!
      return `M${a.x} ${a.y}L${b.x} ${b.y}`
    })
    .join('')
}

const bridges = new Set(bridgeEdgeIds)
const STREETS = segments((_, k) => k === 'street')
const ARTERIALS = segments((_, k) => k === 'arterial')
const BRIDGES = segments((id) => bridges.has(id))

/** Smooth curve through the river points (Catmull-Rom converted to cubic Beziers). */
function smoothPath(points: { x: number; y: number }[]) {
  let d = `M${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 }
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 }
    d += `C${c1.x.toFixed(1)} ${c1.y.toFixed(1)} ${c2.x.toFixed(1)} ${c2.y.toFixed(1)} ${p2.x} ${p2.y}`
  }
  return d
}
const RIVER_D = smoothPath(RIVER)

export const MAP_BG = '#F1EEFB'

export const RoadLayer = memo(function RoadLayer() {
  return (
    <g>
      <rect x={-400} y={-400} width={MAP_SIZE.width + 800} height={MAP_SIZE.height + 800} fill={MAP_BG} />

      {cityBlocks.map((points, i) => (
        <polygon key={i} points={points} fill={i % 3 === 0 ? '#ECE8F8' : '#E6E1F5'} />
      ))}

      {/* River */}
      <path d={RIVER_D} fill="none" stroke="#DDF0FA" strokeWidth={34} strokeLinecap="round" />
      <path d={RIVER_D} fill="none" stroke="#BFE3F5" strokeWidth={22} strokeLinecap="round" />

      {/* Local streets */}
      <path d={STREETS} fill="none" stroke="#DFD9EB" strokeWidth={6.6} strokeLinecap="round" />
      <path d={STREETS} fill="none" stroke="#FFFFFF" strokeWidth={4.4} strokeLinecap="round" />

      {/* Arterials */}
      <path d={ARTERIALS} fill="none" stroke="#CFC4EA" strokeWidth={10} strokeLinecap="round" />
      <path d={ARTERIALS} fill="none" stroke="#F6F2FF" strokeWidth={7.4} strokeLinecap="round" />

      {/* Bridges get a darker edge so the river crossings read clearly */}
      <path d={BRIDGES} fill="none" stroke="#9B8FBF" strokeWidth={12.5} strokeLinecap="butt" />
      <path d={BRIDGES} fill="none" stroke="#FFFFFF" strokeWidth={8.6} strokeLinecap="butt" />
    </g>
  )
})
