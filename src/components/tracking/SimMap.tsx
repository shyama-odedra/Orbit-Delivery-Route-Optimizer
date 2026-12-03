import type { RoadNetwork, RoutePlan } from '../../engine'
import type { SimulatedState } from '../../domain/trackingSim'
import { vehicleColor, vehicleDash } from '../../state/PlannerContext'

const INK = '#29263D'
const ROSE = '#F5B8D2'

/**
 * Schematic plot of the planned routes with SIMULATED vehicle positions. Units are the map's own
 * units. This is not a geographic map and positions here are never GPS.
 */
export function SimMap({ network, routes, states, selectedId }: { network: RoadNetwork; routes: RoutePlan[]; states: SimulatedState[]; selectedId: string | null }) {
  const nodes = new Map(network.nodes.map((n) => [n.id, n]))
  const xs = network.nodes.map((n) => n.x)
  const ys = network.nodes.map((n) => n.y)
  const pad = 30
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad
  const w = Math.max(...xs) - minX + pad, h = Math.max(...ys) - minY + pad
  const pt = (id: string) => nodes.get(id)!
  return (
    <svg viewBox={`${minX} ${minY} ${w} ${h}`} className="h-full max-h-[460px] w-full rounded-md border border-steel-200 bg-white" role="img" aria-label="Schematic map with simulated vehicle positions along planned routes">
      {network.edges.map((e) => (
        <line key={e.id} x1={pt(e.from).x} y1={pt(e.from).y} x2={pt(e.to).x} y2={pt(e.to).y} stroke="#DFD9EB" strokeWidth={e.kind === 'arterial' ? 3 : 1.5} />
      ))}
      {routes.map((r) => {
        const d = r.nodePath.map((id, i) => `${i === 0 ? 'M' : 'L'}${pt(id).x},${pt(id).y}`).join(' ')
        const dash = vehicleDash(r.vehicleId)
        const sel = r.vehicleId === selectedId
        return (
          <g key={r.vehicleId} opacity={selectedId && !sel ? 0.45 : 1}>
            <path d={d} fill="none" stroke={sel ? '#4B3A9E' : INK} strokeWidth={sel ? 7 : 5.5} strokeLinejoin="round" strokeLinecap="round" />
            <path d={d} fill="none" stroke={vehicleColor(r.vehicleId)} strokeWidth={3.2} strokeDasharray={dash || undefined} strokeLinejoin="round" />
          </g>
        )
      })}
      {network.nodes.filter((n) => n.kind === 'depot').map((n) => (
        <g key={n.id}>
          <rect x={n.x - 6} y={n.y - 6} width={12} height={12} fill={INK} />
          <text x={n.x + 9} y={n.y + 4} fontSize={10} fontWeight={700} fill={INK}>{n.name}</text>
        </g>
      ))}
      {states.map((s) => (
        <g key={s.vehicleId} transform={`translate(${s.x} ${s.y})`}>
          {s.vehicleId === selectedId && <circle r={15} fill={ROSE} fillOpacity={0.5} stroke={INK} strokeDasharray="3 2.5" />}
          {s.headingDeg !== null && <polygon points="0,-13 5,-6 -5,-6" fill={INK} transform={`rotate(${s.headingDeg})`} />}
          <circle r={8} fill={ROSE} stroke={INK} strokeWidth={1.8} />
          <text y={3.5} textAnchor="middle" fontSize={8.5} fontWeight={800} fill={INK}>{s.vehicleId.replace(/^[A-Z]+-/, '')}</text>
          <text x={11} y={-9} fontSize={9} fontWeight={700} fill={INK}>{s.vehicleId}</text>
        </g>
      ))}
    </svg>
  )
}
