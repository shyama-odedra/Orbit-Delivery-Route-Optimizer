import { motion } from 'framer-motion'
import { memo, type KeyboardEvent } from 'react'
import type { Delivery, GraphNode, Vehicle } from '../../engine'
import { useReplay, useReplayVehicleId } from '../../state/replayStore'
import type { DeliveryStatus } from '../../state/status'

const INK = '#29263D'
const PENDING = '#7A7391'
const DONE = '#8E86A6'
const ALERT = '#B3261E'
const ROSE = '#F5B8D2' // vehicle markers and selected stops

// ---------------------------------------------------------------------------
// Locality names
// ---------------------------------------------------------------------------

export const LocalityLabels = memo(function LocalityLabels({ nodes }: { nodes: GraphNode[] }) {
  return (
    <g pointerEvents="none" fontSize={10.5} fontWeight={600}>
      {nodes
        .filter((n) => n.kind === 'locality')
        .map((n) => (
          <text
            key={n.id}
            x={n.x + 13}
            y={n.y + 3.6}
            fill="#4A4660"
            stroke="#F1EEFB"
            strokeWidth={3.2}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {n.name}
          </text>
        ))}
    </g>
  )
})

// ---------------------------------------------------------------------------
// Depots
// ---------------------------------------------------------------------------

export const DepotMarker = memo(function DepotMarker({ node, active }: { node: GraphNode; active: boolean }) {
  return (
    <g transform={`translate(${node.x} ${node.y})`} pointerEvents="none">
      {active ? (
        <>
          <rect x={-14} y={-14} width={28} height={28} rx={6} fill={INK} stroke="#fff" strokeWidth={2.6} />
          <path d="M-8 -1.2 L0 -8 L8 -1.2 L8 7.5 L-8 7.5 Z" fill="none" stroke="#fff" strokeWidth={1.7} strokeLinejoin="round" />
          <rect x={-3} y={1.5} width={6} height={6} fill="#fff" />
          <text
            y={28}
            textAnchor="middle"
            fontSize={11.5}
            fontWeight={800}
            fill={INK}
            stroke="#F1EEFB"
            strokeWidth={3.4}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {node.name}
          </text>
        </>
      ) : (
        <>
          <rect x={-8} y={-8} width={16} height={16} rx={3.5} fill="#fff" stroke="#A39BB8" strokeWidth={1.8} strokeDasharray="3 2.2" />
          <text
            y={21}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={600}
            fill="#7A7391"
            stroke="#F1EEFB"
            strokeWidth={3}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {node.name}
          </text>
        </>
      )}
    </g>
  )
})

// ---------------------------------------------------------------------------
// Delivery markers. One visual state each:
//   pending   white disc, grey ring
//   assigned  disc in the route colour with the stop number
//   completed grey disc with a check
//   delayed   red ring around the marker (disc is route-coloured if assigned)
//   selected  cobalt halo and an ID tag
// ---------------------------------------------------------------------------

interface StopMarkerProps {
  node: GraphNode
  delivery: Delivery
  status: DeliveryStatus
  /** Route colour when the delivery is on a route in the plan being shown. */
  color?: string
  stopNumber?: number
  selected: boolean
  /** Another route is selected, so this stop is de-emphasised. */
  dimmed: boolean
  appearDelay: number
  /** Changing this replays the entry animation. */
  version: number
  onSelect: (id: string) => void
  onHover: (id: string | null) => void
  suppressClick: () => boolean
}

export const StopMarker = memo(function StopMarker({
  node,
  delivery,
  status,
  color,
  stopNumber,
  selected,
  dimmed,
  appearDelay,
  version,
  onSelect,
  onHover,
  suppressClick,
}: StopMarkerProps) {
  const routed = color !== undefined && stopNumber !== undefined && status !== 'completed'
  const click = () => {
    if (!suppressClick()) onSelect(delivery.id)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(delivery.id)
    }
  }

  return (
    <g
      transform={`translate(${node.x} ${node.y})`}
      role="button"
      data-hit="1"
      tabIndex={0}
      aria-label={`${delivery.id}, ${node.name}`}
      onClick={click}
      onKeyDown={onKey}
      onPointerEnter={() => onHover(delivery.id)}
      onPointerLeave={() => onHover(null)}
      style={{ cursor: 'pointer', outline: 'none', opacity: dimmed ? 0.38 : 1, transition: 'opacity 0.25s' }}
    >
      <circle r={17} fill="transparent" />
      <motion.g
        key={version}
        initial={{ scale: 0.3, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: appearDelay, duration: 0.32, ease: [0.2, 0.8, 0.3, 1] }}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      >
        {selected && <circle r={20} fill={ROSE} fillOpacity={0.7} stroke={INK} strokeWidth={1.6} strokeDasharray="3 2.5" />}
        {status === 'delayed' && <circle r={routed ? 15 : 13.5} fill="none" stroke={ALERT} strokeWidth={1.8} />}

        {routed ? (
          <>
            <circle r={10.5} fill={color} stroke={INK} strokeWidth={1.8} />
            <text textAnchor="middle" y={3.7} fontSize={10.5} fontWeight={800} fill={INK} pointerEvents="none">
              {stopNumber}
            </text>
          </>
        ) : status === 'completed' ? (
          <>
            <circle r={8.5} fill={DONE} stroke="#fff" strokeWidth={2} />
            <path d="M-3.3 0.3 L-1 2.8 L3.5 -2.6" fill="none" stroke="#fff" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : status === 'delayed' ? (
          <>
            <circle r={8.5} fill="#fff" stroke={ALERT} strokeWidth={2} />
            <text textAnchor="middle" y={3.6} fontSize={11} fontWeight={800} fill={ALERT} pointerEvents="none">
              !
            </text>
          </>
        ) : (
          <>
            <circle r={8} fill="#fff" stroke={PENDING} strokeWidth={2} />
            <circle r={2.4} fill={PENDING} />
          </>
        )}

        {selected && (
          <g transform="translate(0 -27)" pointerEvents="none">
            <rect x={-25} y={-9} width={50} height={17} rx={3.5} fill={INK} />
            <text textAnchor="middle" y={3} fontSize={10} fontWeight={700} fill="#fff">
              {delivery.id}
            </text>
          </g>
        )}
      </motion.g>
    </g>
  )
})

// ---------------------------------------------------------------------------
// Vehicles (top-down van and truck, facing +x before rotation)
// ---------------------------------------------------------------------------

export function VehicleGlyph({
  type,
  color,
  x,
  y,
  angle,
  selected,
}: {
  type: Vehicle['type']
  color: string
  x: number
  y: number
  angle: number
  selected?: boolean
}) {
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`} pointerEvents="none">
      {selected && <circle r={type === 'Truck' ? 22 : 19} fill={ROSE} fillOpacity={0.5} stroke={INK} strokeWidth={1.4} strokeDasharray="3 2.5" />}
      <g transform={`rotate(${angle.toFixed(1)})`}>
        <ellipse cx={1.5} cy={2} rx={type === 'Truck' ? 17 : 13} ry={8} fill={INK} fillOpacity={0.16} />
        {type === 'Truck' ? (
          <>
            <rect x={-16} y={-6.4} width={20} height={12.8} rx={2.2} fill={ROSE} stroke={INK} strokeWidth={1.5} />
            <rect x={-13} y={-4} width={14} height={8} rx={1} fill={color} stroke={INK} strokeWidth={0.8} />
            <rect x={5.2} y={-5.4} width={10} height={10.8} rx={2.4} fill={ROSE} stroke={INK} strokeWidth={1.5} />
            <rect x={10.4} y={-3.9} width={3.8} height={7.8} rx={1} fill="#fff" fillOpacity={0.9} />
          </>
        ) : (
          <>
            <rect x={-11.5} y={-5.8} width={23} height={11.6} rx={2.8} fill={ROSE} stroke={INK} strokeWidth={1.5} />
            <rect x={-8.6} y={-3.6} width={10} height={7.2} rx={1} fill={color} stroke={INK} strokeWidth={0.8} />
            <rect x={3.4} y={-4.2} width={5.8} height={8.4} rx={1.4} fill="#fff" fillOpacity={0.9} />
          </>
        )}
        <rect x={type === 'Truck' ? 15.2 : 11} y={-4.4} width={1.5} height={1.8} fill="#F8E7A1" stroke={INK} strokeWidth={0.4} />
        <rect x={type === 'Truck' ? 15.2 : 11} y={2.6} width={1.5} height={1.8} fill="#F8E7A1" stroke={INK} strokeWidth={0.4} />
      </g>
    </g>
  )
}

function VehicleTag({ x, y, label }: { x: number; y: number; label: string }) {
  return (
    <g transform={`translate(${x.toFixed(1)} ${(y - 26).toFixed(1)})`} pointerEvents="none">
      <rect x={-24} y={-9} width={48} height={17} rx={3.5} fill={INK} />
      <text textAnchor="middle" y={3} fontSize={10} fontWeight={700} fill="#fff">
        {label}
      </text>
    </g>
  )
}

interface FleetLayerProps {
  vehicles: Vehicle[]
  depot: GraphNode
  colorOf: (id: string) => string
  /** Vehicles that have a route in the plan being shown. */
  routedIds: Set<string>
  selectedId: string | null
  onSelect: (id: string) => void
  suppressClick: () => boolean
}

const SLOT_WIDTH = { Van: 28, Truck: 38 } as const

/** Vehicles parked in a row under the depot, plus the one being replayed (if any). */
export function FleetLayer({ vehicles, depot, colorOf, routedIds, selectedId, onSelect, suppressClick }: FleetLayerProps) {
  const movingId = useReplayVehicleId()

  const total = vehicles.reduce((s, v) => s + SLOT_WIDTH[v.type], 0)
  let cursor = depot.x - total / 2

  return (
    <g>
      {vehicles.map((v) => {
        const width = SLOT_WIDTH[v.type]
        const x = cursor + width / 2
        cursor += width
        if (v.id === movingId) return null
        const routed = routedIds.has(v.id)
        return (
          <g
            key={v.id}
            data-hit="1"
            style={{ cursor: routed ? 'pointer' : 'default' }}
            onClick={() => {
              if (routed && !suppressClick()) onSelect(v.id)
            }}
          >
            <rect x={x - width / 2} y={depot.y + 36} width={width} height={22} fill="transparent" />
            <VehicleGlyph
              type={v.type}
              color={routed || routedIds.size === 0 ? colorOf(v.id) : '#A39BB8'}
              x={x}
              y={depot.y + 47}
              angle={0}
              selected={selectedId === v.id}
            />
            <title>{`${v.id}, ${v.type}, ${v.capacityKg} kg`}</title>
          </g>
        )
      })}
      <MovingVehicle vehicles={vehicles} colorOf={colorOf} />
    </g>
  )
}

function MovingVehicle({ vehicles, colorOf }: { vehicles: Vehicle[]; colorOf: (id: string) => string }) {
  const replay = useReplay()
  const vehicle = vehicles.find((v) => v.id === replay.vehicleId)
  if (!vehicle) return null
  return (
    <g>
      <VehicleGlyph type={vehicle.type} color={colorOf(vehicle.id)} x={replay.x} y={replay.y} angle={replay.angle} selected />
      <VehicleTag x={replay.x} y={replay.y} label={vehicle.id} />
    </g>
  )
}
