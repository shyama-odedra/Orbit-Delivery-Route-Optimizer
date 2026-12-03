import { useMemo } from 'react'
import { MAP_SIZE } from '../../data/cityNetwork'
import type { Delivery, Plan, Vehicle } from '../../engine'
import { geometriesFor, nodeById, vehicleColor } from '../../state/PlannerContext'
import { RoadLayer } from '../map/RoadLayer'

interface Props {
  plan: Plan
  vehicles: Vehicle[]
  deliveries: Delivery[]
  depotId: string
  dashed?: boolean
}

/** A small, non-interactive picture of a plan, used to compare baseline and optimized side by side. */
export function RouteThumbnail({ plan, vehicles, deliveries, depotId, dashed = false }: Props) {
  const geometries = useMemo(() => geometriesFor(plan, vehicles), [plan, vehicles])
  const depot = nodeById.get(depotId)!
  const colorOfDelivery = new Map<string, string>()
  plan.routes.forEach((r) => r.stopIds.forEach((id) => colorOfDelivery.set(id, vehicleColor(r.vehicleId))))

  return (
    <svg
      viewBox={`0 40 ${MAP_SIZE.width} ${MAP_SIZE.height - 50}`}
      className="block w-full overflow-hidden rounded border border-steel-200"
      role="img"
      aria-label={`${plan.strategy} routes`}
    >
      <RoadLayer />
      {[...geometries.entries()].map(([id, g]) => (
        <g key={id}>
          <path d={g.d} fill="none" stroke="#29263D" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
          <path
            d={g.d}
            fill="none"
            stroke={vehicleColor(id)}
            strokeWidth={7}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={dashed ? '14 9' : undefined}
          />
        </g>
      ))}
      {deliveries
        .filter((d) => !d.completed)
        .map((d) => {
          const n = nodeById.get(d.nodeId)!
          const color = colorOfDelivery.get(d.id)
          return (
            <circle
              key={d.id}
              cx={n.x}
              cy={n.y}
              r={9}
              fill={color ?? '#fff'}
              stroke={color ? '#29263D' : '#7A7391'}
              strokeWidth={3}
            />
          )
        })}
      <rect x={depot.x - 15} y={depot.y - 15} width={30} height={30} rx={6} fill="#29263D" stroke="#fff" strokeWidth={3} />
    </svg>
  )
}
