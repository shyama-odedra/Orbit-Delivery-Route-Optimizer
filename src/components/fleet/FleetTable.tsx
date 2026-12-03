import { useMemo, useState } from 'react'
import { Zap } from 'lucide-react'
import { usePlanner, vehicleColor } from '../../state/PlannerContext'
import { useReplay } from '../../state/replayStore'
import { getVehicleStatus } from '../../state/status'
import { fmtKg, fmtKm, fmtPct } from '../../utils/format'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Meter } from '../ui/Meter'
import { Segmented } from '../ui/Segmented'
import { SampleBadge } from '../ui/DatasetNotice'

type Filter = 'all' | 'used' | 'unused'

export function FleetTable() {
  const p = usePlanner()
  const replay = useReplay()
  const [filter, setFilter] = useState<Filter>('all')

  const rows = useMemo(
    () =>
      p.vehicles.map((v) => {
        const route = p.plan?.routes.find((r) => r.vehicleId === v.id)
        return { vehicle: v, route }
      }),
    [p.vehicles, p.plan],
  )

  const counts = {
    all: rows.length,
    used: rows.filter((r) => r.route).length,
    unused: rows.filter((r) => !r.route).length,
  }
  const visible = rows.filter((r) => (filter === 'all' ? true : filter === 'used' ? r.route : !r.route))

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-steel-200 px-5 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-bold text-ink">Fleet</h2>
            <SampleBadge />
          </div>
          <p className="text-[12.5px] text-ink-mute">
            {p.plan ? `${p.mapMode === 'optimized' ? 'Orbit optimized' : 'Baseline'} plan` : 'No plan for the current inputs'}. Vehicle GPS is not connected: status reflects the plan and any replay simulation, not live tracking.
          </p>
        </div>
        <Segmented
          ariaLabel="Filter vehicles"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'used', label: 'In use', count: counts.used },
            { value: 'unused', label: 'Unused', count: counts.unused },
          ]}
        />
      </div>

      {!p.result && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber/30 bg-amber-tint px-5 py-2.5">
          <span className="flex items-center gap-2 text-[12.5px] text-ink-soft">
            <Zap size={14} className="text-amber-dark" /> Load, distance and status appear once routes are built.
          </span>
          <Button variant="primary" size="sm" onClick={p.runOptimization} disabled={p.isOptimizing}>
            Run optimization
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
          <thead className="sticky top-0 z-10 bg-white text-[11.5px] font-semibold text-ink-mute shadow-[0_1px_0_#DFD9EB]">
            <tr>
              <th className="py-2.5 pl-5 pr-3 font-semibold">Vehicle</th>
              <th className="px-3 font-semibold">Type</th>
              <th className="px-3 text-right font-semibold">Capacity</th>
              <th className="px-3 text-right font-semibold">Load</th>
              <th className="w-[150px] px-3 font-semibold">Utilization</th>
              <th className="px-3 text-right font-semibold">Deliveries</th>
              <th className="px-3 text-right font-semibold">Distance</th>
              <th className="py-2.5 pl-3 pr-5 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ vehicle, route }) => {
              const selected = p.selectedVehicleId === vehicle.id
              const status = getVehicleStatus(vehicle.id, !!p.plan, !!route, replay)
              const color = vehicleColor(vehicle.id)
              return (
                <tr
                  key={vehicle.id}
                  onClick={() => route && p.selectRoute(selected ? null : vehicle.id)}
                  className={`border-b border-steel-100 transition-colors ${route ? 'cursor-pointer hover:bg-steel-50' : ''} ${
                    selected ? 'bg-cobalt-tint/60' : ''
                  }`}
                >
                  <td className="py-2.5 pl-5 pr-3">
                    <span className="flex items-center gap-2.5">
                      <span className="h-5 w-[3px] rounded-full" style={{ background: color }} />
                      <span className="font-bold text-ink">{vehicle.id}</span>
                    </span>
                  </td>
                  <td className="px-3 text-ink-soft">{vehicle.type}</td>
                  <td className="px-3 text-right tabular-nums text-ink-soft">{fmtKg(vehicle.capacityKg)}</td>
                  <td className="px-3 text-right tabular-nums font-semibold text-ink">{route ? fmtKg(route.loadKg) : '\u2013'}</td>
                  <td className="px-3">
                    {route ? (
                      <span className="flex items-center gap-2">
                        <span className="w-16">
                          <Meter value={route.utilization} color={color} />
                        </span>
                        <span className="tabular-nums text-ink-soft">{fmtPct(route.utilization)}</span>
                      </span>
                    ) : (
                      <span className="text-ink-mute">&ndash;</span>
                    )}
                  </td>
                  <td className="px-3 text-right tabular-nums text-ink">{route ? route.stopIds.length : '\u2013'}</td>
                  <td className="px-3 text-right tabular-nums text-ink">{route ? fmtKm(route.distanceKm) : '\u2013'}</td>
                  <td className="py-2.5 pl-3 pr-5">
                    <Chip tone={status.tone === 'active' ? 'active' : status.tone === 'ready' ? 'ready' : 'neutral'}>{status.label}</Chip>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="px-5 py-8 text-center text-[13px] text-ink-mute">No vehicles match this filter.</p>}
      </div>
    </div>
  )
}
