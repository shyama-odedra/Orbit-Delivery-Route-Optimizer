import { Check, Play } from 'lucide-react'
import { nodeName, usePlanner, vehicleColor } from '../../state/PlannerContext'
import { useReplay } from '../../state/replayStore'
import { getVehicleStatus } from '../../state/status'
import { fmtDuration, fmtKg, fmtKm, fmtPct, pad2 } from '../../utils/format'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Meter } from '../ui/Meter'

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-[11.5px] text-ink-mute">{label}</div>
      <div className="text-[18px] font-bold leading-tight tabular-nums text-ink">{value}</div>
      {sub && <div className="text-[11.5px] text-ink-mute">{sub}</div>}
    </div>
  )
}

export function RouteDetails() {
  const p = usePlanner()
  const replay = useReplay()
  const route = p.plan?.routes.find((r) => r.vehicleId === p.selectedVehicleId)
  const vehicle = p.vehicles.find((v) => v.id === p.selectedVehicleId)

  if (!route || !vehicle) {
    return (
      <div className="p-5 text-[13px] leading-relaxed text-ink-mute">
        Select a route on the map, in the route list, or in the fleet table to see its stops and metrics.
      </div>
    )
  }

  const color = vehicleColor(route.vehicleId)
  const mine = replay.vehicleId === route.vehicleId
  const status = getVehicleStatus(route.vehicleId, true, true, replay)
  const depotName = nodeName(p.depotId)
  const activeIndex = mine && replay.phase !== 'done' ? replay.stopsReached : -1

  // Heading to stop N, serving stop N, or on the way back.
  const currentStopLabel =
    replay.phase === 'driving'
      ? `Stop ${pad2(replay.stopsReached + 1)}`
      : replay.phase === 'unloading'
        ? `Stop ${pad2(replay.stopsReached)}`
        : 'Depot'

  const statusText = (() => {
    if (!mine) return status.label
    if (replay.phase === 'driving') return 'En route to stop'
    if (replay.phase === 'unloading') return 'Unloading'
    if (replay.phase === 'returning') return 'Returning to depot'
    return 'Returned to depot'
  })()

  return (
    <div className="space-y-5 p-4">
      <header className="flex items-center gap-3">
        <span className="h-9 w-1 rounded-full" style={{ background: color }} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[17px] font-extrabold text-ink">{route.vehicleId}</h3>
            <Chip tone={status.tone === 'active' ? 'active' : status.tone === 'ready' ? 'ready' : 'neutral'}>{status.label}</Chip>
          </div>
          <div className="text-[12.5px] text-ink-mute">
            {vehicle.type}, {fmtKg(vehicle.capacityKg)} capacity
          </div>
        </div>
      </header>

      <div className="grid grid-cols-3 gap-x-3 gap-y-4">
        <Metric label="Route distance" value={fmtKm(route.distanceKm)} />
        <Metric label="Estimated time" value={fmtDuration(route.durationMin)} />
        <Metric label="Stops" value={String(route.stopIds.length)} />
        <Metric label="Load" value={fmtKg(route.loadKg)} />
        <div className="col-span-2">
          <div className="flex items-baseline justify-between">
            <span className="text-[11.5px] text-ink-mute">Capacity utilization</span>
            <span className="text-[18px] font-bold leading-tight tabular-nums text-ink">{fmtPct(route.utilization)}</span>
          </div>
          <div className="mt-1.5">
            <Meter value={route.utilization} color={color} height={5} />
          </div>
        </div>
      </div>

      {/* Replay readout */}
      <section className="rounded-md border border-steel-200 bg-steel-50 p-3">
        {mine ? (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[12.5px]">
            <div>
              <dt className="text-[11.5px] text-ink-mute">Current stop</dt>
              <dd className="font-bold text-ink">
                {currentStopLabel}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-mute">Vehicle status</dt>
              <dd className="font-bold text-ink">{statusText}</dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-mute">Distance traveled</dt>
              <dd className="font-bold tabular-nums text-ink">
                {replay.distanceKm.toFixed(1)} <span className="font-normal text-ink-mute">/ {fmtKm(route.distanceKm)}</span>
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-ink-mute">Remaining stops</dt>
              <dd className="font-bold tabular-nums text-ink">{route.stopIds.length - replay.stopsReached}</dd>
            </div>
          </dl>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12.5px] leading-snug text-ink-soft">Watch this vehicle drive the route from the depot and back.</p>
            <Button variant="primary" size="sm" icon={<Play size={12} fill="currentColor" />} onClick={() => p.startReplay(route.vehicleId)}>
              Replay
            </Button>
          </div>
        )}
      </section>

      {/* Stop sequence */}
      <section>
        <h4 className="mb-2.5 text-[12.5px] font-bold text-ink">Stop sequence</h4>
        <ol>
          <Waypoint label="Depot" title={depotName} kind="depot" done={mine} color={color} />
          {route.stopIds.map((id, i) => {
            const d = p.deliveryById.get(id)!
            const reached = mine && replay.reachedIds.includes(id)
            const current = mine && activeIndex === i
            const selected = p.selectedDeliveryId === id
            return (
              <li key={id}>
                <Connector km={route.legs[i].distanceKm} color={color} flowing={!mine || replay.playing} />
                <button
                  onClick={() => p.selectDelivery(selected ? null : id)}
                  className={`flex w-full items-center gap-3 rounded px-1.5 py-1.5 text-left transition-colors ${
                    selected ? 'bg-cobalt-tint' : current ? 'bg-amber-tint' : 'hover:bg-steel-50'
                  }`}
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-ink text-[11px] font-bold text-ink"
                    style={{ background: reached ? '#DFD9EB' : color }}
                  >
                    {reached ? <Check size={13} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="text-[11.5px] font-semibold text-ink-mute">Stop {pad2(i + 1)}</span>
                      <span className={`truncate text-[13px] font-bold ${reached ? 'text-ink-mute' : 'text-ink'}`}>{nodeName(d.nodeId)}</span>
                    </span>
                    <span className="block truncate text-[11.5px] text-ink-mute">
                      {d.id} &middot; {d.recipient} &middot; {fmtKg(d.weightKg)}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
          <li>
            <Connector km={route.legs[route.legs.length - 1].distanceKm} color={color} flowing={!mine || replay.playing} />
          </li>
          <Waypoint label="Depot" title={depotName} kind="return" done={mine && replay.phase === 'done'} color={color} />
        </ol>
      </section>
    </div>
  )
}

function Waypoint({ label, title, kind, done, color }: { label: string; title: string; kind: 'depot' | 'return'; done: boolean; color: string }) {
  return (
    <li className="flex items-center gap-3 px-1.5 py-1">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-ink">
        {done && kind === 'return' ? (
          <Check size={13} strokeWidth={3} className="text-white" />
        ) : (
          <span className="h-2 w-2 rounded-[2px] bg-white" style={kind === 'return' ? { background: color } : undefined} />
        )}
      </span>
      <span className="flex items-baseline gap-2">
        <span className="text-[11.5px] font-semibold text-ink-mute">{kind === 'depot' ? 'Start' : 'Return'}</span>
        <span className="text-[13px] font-bold text-ink">{title}</span>
        <span className="sr-only">{label}</span>
      </span>
    </li>
  )
}

/** Vertical link between two waypoints, with dashes that drift in the direction of travel. */
function Connector({ km, color, flowing }: { km: number; color: string; flowing: boolean }) {
  return (
    <div className="flex h-7 items-center gap-3 px-1.5">
      <div className="flex w-6 justify-center">
        <span
          className={`flow-line h-full ${flowing ? '' : 'flow-paused'}`}
          style={{ ['--flow-color' as string]: color }}
        />
      </div>
      <span className="text-[11.5px] tabular-nums text-ink-mute">{fmtKm(km)}</span>
    </div>
  )
}
