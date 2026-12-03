import { ArrowRight, Download, FileJson, Table2 } from 'lucide-react'
import { useCountUp } from '../../hooks/useCountUp'
import { nodeName, usePlanner, vehicleColor } from '../../state/PlannerContext'
import { useReplayReachedIds } from '../../state/replayStore'
import { STATUS_LABEL, getDeliveryStatus } from '../../state/status'
import { exportRoutesCsv, exportSummaryJson } from '../../utils/export'
import { fmtKg, fmtKm, fmtNum, fmtPct, titleCase } from '../../utils/format'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Meter } from '../ui/Meter'
import { Segmented } from '../ui/Segmented'
import { ComparisonRows } from './BeforeAfter'
import { RouteDetails } from './RouteDetails'
import { ComparisonNotice, UnassignedReasons } from './Fairness'
import { RiskSummaryBlock, RouteEtaSection } from './EtaPanel'

function Headline({ label, value, unit, color, digits = 1, unavailable }: { label: string; value: number | null; unit: string; color: string; digits?: number; unavailable?: string }) {
  const shown = useCountUp(value ?? 0)
  if (value === null) {
    return (
      <div className="px-4 py-3">
        <div className="text-[12px] text-ink-mute">{label}</div>
        <div className="text-[13px] font-semibold leading-snug text-ink-soft">{unavailable ?? 'Not available'}</div>
      </div>
    )
  }
  return (
    <div className="px-4 py-3">
      <div className="text-[12px] text-ink-mute">{label}</div>
      <div className="flex items-baseline gap-1">
        <span className="text-[28px] font-extrabold leading-none tabular-nums tracking-tight" style={{ color }}>
          {fmtNum(shown, digits)}
        </span>
        <span className="text-[13px] font-semibold text-ink-mute">{unit}</span>
      </div>
    </div>
  )
}

function Row({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between py-2 text-[13px]">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="flex items-baseline gap-2">
        {sub && <span className="text-[11.5px] text-ink-mute">{sub}</span>}
        <span className="font-bold tabular-nums text-ink">{value}</span>
      </dd>
    </div>
  )
}

export function SelectedDelivery() {
  const p = usePlanner()
  const reached = useReplayReachedIds()
  const d = p.selectedDeliveryId ? p.deliveryById.get(p.selectedDeliveryId) : undefined
  if (!d) return null
  const status = getDeliveryStatus(d, p.stopInfo, reached)
  const info = p.stopInfo.get(d.id)
  return (
    <section className="border-b border-steel-200 bg-cobalt-tint/50 px-4 py-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[11.5px] font-semibold text-cobalt-dark">Selected delivery {d.id}</div>
          <div className="text-[15px] font-bold text-ink">{nodeName(d.nodeId)}</div>
          <div className="text-[12.5px] text-ink-soft">{d.recipient}</div>
        </div>
        <Chip tone={status === 'delayed' ? 'warn' : status === 'assigned' ? 'ready' : 'neutral'}>{STATUS_LABEL[status]}</Chip>
      </div>
      <div className="mt-2 flex gap-5 text-[12.5px] text-ink-soft">
        <span>{fmtKg(d.weightKg)}</span>
        <span>{titleCase(d.priority)} priority</span>
        <span>{info ? `${info.vehicleId}, stop ${info.stopNumber}` : 'Not assigned'}</span>
      </div>
    </section>
  )
}

function Summary() {
  const p = usePlanner()
  const result = p.result

  if (!result) {
    const open = p.deliveries.filter((d) => !d.completed)
    return (
      <div className="space-y-5 p-5">
        <div>
          <h3 className="text-[15px] font-bold text-ink">No plan for the current inputs</h3>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
            {open.length} deliveries and {p.vehicles.length} vehicles are ready. Run optimization to assign deliveries and build routes.
          </p>
        </div>
        <ol className="space-y-3 border-l-2 border-steel-200 pl-4 text-[13px] text-ink-soft">
          <li>
            <span className="font-semibold text-ink">Shortest paths.</span> Dijkstra finds the road distance between the depot and every stop.
          </li>
          <li>
            <span className="font-semibold text-ink">Assignment.</span> Each delivery goes to the vehicle where it adds the least distance, within capacity.
          </li>
          <li>
            <span className="font-semibold text-ink">Sequencing.</span> Each route is reordered until no swap makes it shorter.
          </li>
        </ol>
      </div>
    )
  }

  const b = result.baseline.metrics
  const o = result.optimized.metrics
  const c = result.comparison
  const plan = result.optimized
  const unassigned = plan.unassignedIds.map((id) => p.deliveryById.get(id)).filter((d) => d !== undefined)
  const unassignedKg = unassigned.reduce((s, d) => s + d.weightKg, 0)
  const nameOf = (id: string) => nodeName(p.deliveryById.get(id)?.nodeId ?? '')

  return (
    <div>
      <SelectedDelivery />

      <section className="grid grid-cols-2 divide-x divide-y divide-steel-200 border-b border-steel-200">
        <Headline label="Baseline distance" value={b.totalDistanceKm} unit="km" color="#4A4660" />
        <Headline label="Optimized distance" value={o.totalDistanceKm} unit="km" color="#4B3A9E" />
        <Headline label={c.savedKm >= 0 ? 'Distance saved' : 'Distance added'} value={c.valid ? Math.abs(c.savedKm) : null} unit="km" color="#7A4318" unavailable="Not comparable: different deliveries served" />
        <Headline label={c.savedKm >= 0 ? 'Reduction' : 'Increase'} value={c.reductionPct === null ? null : Math.abs(c.reductionPct)} unit="%" color="#7A4318" unavailable={c.valid ? 'Not defined (zero baseline)' : 'Not comparable'} />
      </section>

      <section className="space-y-3 p-4 pb-2">
        <ComparisonNotice c={c} compact />
        {unassigned.length > 0 && (
          <>
            <UnassignedReasons plan={plan} deliveryById={p.deliveryById} />
            <p className="text-[12px] text-ink-mute">
              {fmtKg(unassignedKg)} unserved ({unassigned.map((d) => nameOf(d.id)).join(', ')}). Add a vehicle or raise a capacity, then run again.
            </p>
          </>
        )}
        {result.warnings.length > 0 && (
          <ul className="list-disc space-y-0.5 rounded-md bg-peach-soft px-6 py-2 text-[12.5px] text-ink">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="px-4 pt-2">
        <dl className="divide-y divide-steel-100">
          <Row label="Vehicles used" value={`${o.vehiclesUsed} of ${p.vehicles.length}`} sub={`baseline ${b.vehiclesUsed}`} />
          <Row label="Deliveries served" value={`${o.deliveriesAssigned} of ${o.deliveriesAssigned + o.deliveriesUnassigned}`} sub={`baseline ${b.deliveriesAssigned}`} />
          <Row label="Capacity respected" value={plan.capacityFeasible ? 'Yes' : 'No'} sub={`baseline ${result.baseline.capacityFeasible ? 'yes' : 'no'}`} />
          <Row label="Distance before 2-opt" value={fmtKm(c.initialKm)} sub={result.twoOptMoves.length === 0 ? '2-opt found no improving move' : `${result.twoOptMoves.length} move${result.twoOptMoves.length === 1 ? '' : 's'} accepted`} />
          <Row label="Average stops per vehicle" value={fmtNum(o.avgStopsPerVehicle)} />
          <Row label="Capacity utilization" value={fmtPct(o.capacityUtilization)} sub={`baseline ${fmtPct(b.capacityUtilization)}`} />
        </dl>
      </section>

      <section className="mt-3 border-t border-steel-200 px-4 py-4">
        <div className="mb-3 flex items-center justify-between">
          <h4 className="text-[12.5px] font-bold text-ink">Baseline vs Orbit</h4>
          <button
            onClick={() => p.setPage('lab')}
            className="flex items-center gap-1 text-[12px] font-semibold text-cobalt hover:text-cobalt-dark"
          >
            Open Optimization Lab <ArrowRight size={12} />
          </button>
        </div>
        <ComparisonRows result={result} compact />
      </section>

      <section className="border-t border-steel-200 px-4 py-4">
        <h4 className="mb-2 text-[12.5px] font-bold text-ink">Routes</h4>
        <ul className="-mx-2">
          {plan.routes.map((r) => (
            <li key={r.vehicleId}>
              <button
                onClick={() => p.selectRoute(r.vehicleId)}
                className="group flex w-full items-center gap-3 rounded px-2 py-2 text-left transition-colors hover:bg-steel-50"
              >
                <span className="h-9 w-[3px] shrink-0 rounded-full" style={{ background: vehicleColor(r.vehicleId) }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between">
                    <span className="text-[13px] font-bold text-ink">{r.vehicleId}</span>
                    <span className="text-[12.5px] font-semibold tabular-nums text-ink">{fmtKm(r.distanceKm)}</span>
                  </span>
                  <span className="mb-1 flex items-baseline justify-between text-[11.5px] text-ink-mute">
                    <span>{r.stopIds.length} stops</span>
                    <span className="tabular-nums">
                      {fmtKg(r.loadKg)} of {fmtKg(r.capacityKg)}
                    </span>
                  </span>
                  <Meter value={r.utilization} color={vehicleColor(r.vehicleId)} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex items-center gap-2 border-t border-steel-200 px-4 py-3">
        <Download size={14} className="text-ink-mute" />
        <span className="flex-1 text-[12.5px] text-ink-soft">Export plan</span>
        <Button size="sm" icon={<FileJson size={13} />} onClick={() => exportSummaryJson(result, nodeName)}>
          JSON
        </Button>
        <Button size="sm" icon={<Table2 size={13} />} onClick={() => exportRoutesCsv(result, nodeName)}>
          CSV
        </Button>
      </section>
    </div>
  )
}

/** Summary of the plan, or route details when a route is selected. Used by the inspector. */
export function PlanInspector() {
  const p = usePlanner()
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center border-b border-steel-200 px-4">
        <Segmented
          ariaLabel="Inspector view"
          size="sm"
          value={p.rightTab}
          onChange={p.setRightTab}
          options={[
            { value: 'summary', label: 'Summary' },
            { value: 'route', label: 'Route details' },
          ]}
        />
      </div>
      <div
          key={`${p.rightTab}-${p.selectedVehicleId ?? ''}`}
          className="min-h-0 flex-1 overflow-y-auto"
        >
        {p.rightTab === 'route' && p.selectedVehicleId ? (
          <>
            <RouteDetails />
            <RouteEtaSection vehicleId={p.selectedVehicleId} />
          </>
        ) : (
          <>
            <Summary />
            <RiskSummaryBlock />
          </>
        )}
      </div>
    </div>
  )
}
