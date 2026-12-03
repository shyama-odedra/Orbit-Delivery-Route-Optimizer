import { describeVsBaseline, summarizeOps, telemetryStatusLine } from '../../domain/opsSummary'
import { usePlanner } from '../../state/PlannerContext'
import { useTelemetryService } from '../../state/trackingStore'
import { fmtKm } from '../../utils/format'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { SampleBadge } from '../ui/DatasetNotice'
import { Icon } from '../ui/Icon'

function Cell({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="orbit-ops-cell min-w-0">
      <dt className="text-[11.5px] font-semibold text-ink-mute">{label}</dt>
      <dd className="mt-0.5 break-words text-[15px] font-bold leading-tight tabular-nums text-ink">{value}</dd>
      {note && <dd className="mt-0.5 break-words text-[11.5px] leading-snug text-ink-mute">{note}</dd>}
    </div>
  )
}

/**
 * A compact read-out of the current plan. Every figure comes from the planner's inputs or the engine's result
 * (see domain/opsSummary). It is labelled as sample data because it is: there is no live operation behind it.
 */
export function OpsStrip() {
  const p = usePlanner()
  const telemetry = useTelemetryService()
  const s = summarizeOps({ deliveries: p.deliveries, vehicles: p.vehicles, result: p.result })
  const gps = telemetryStatusLine(telemetry)
  const open = s.openDeliveries
  const vs = s.plan ? describeVsBaseline(s.plan.vsBaseline) : null

  return (
    <section aria-label="Plan snapshot" className="orbit-ops border-t border-steel-200 bg-white">
      <div className="mx-auto max-w-[1240px] px-5 py-3 lg:px-8">
        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2 className="text-[12.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">Plan snapshot</h2>
          <SampleBadge />
          <Chip>{s.plan ? 'Computed by the engine' : 'No plan for current inputs'}</Chip>
          {!s.plan && (
            <Button size="sm" variant="primary" className="ml-auto" disabled={open === 0 || p.isOptimizing} onClick={p.runOptimization} icon={<Icon name="play" size={11} />}>
              {p.isOptimizing ? 'Running' : 'Run optimization'}
            </Button>
          )}
        </div>
        <dl className="orbit-ops-grid">
          <Cell label="Open deliveries" value={String(open)} note={s.plan ? `${s.plan.deliveriesServed} served` : 'inputs'} />
          <Cell label="Vehicles" value={s.plan ? `${s.plan.vehiclesUsed} of ${s.vehiclesAvailable}` : String(s.vehiclesAvailable)} note={s.plan ? 'used in plan' : 'available'} />
          <Cell label="Planned distance" value={s.plan ? fmtKm(s.plan.distanceKm) : 'No plan'} note={s.plan ? 'Orbit optimized' : 'run optimization'} />
          <Cell label="Against baseline" value={vs ? vs.value : 'No plan'} note={vs ? vs.note : 'run optimization'} />
          <Cell label="Vehicle GPS" value={gps.value} note={gps.detail} />
        </dl>
      </div>
    </section>
  )
}
