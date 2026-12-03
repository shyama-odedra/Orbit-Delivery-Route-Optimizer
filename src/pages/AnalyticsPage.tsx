import type { ReactNode } from 'react'
import { Zap } from 'lucide-react'
import { GroupedBars, UtilizationBars } from '../components/analytics/Charts'
import { RouteThumbnail } from '../components/analytics/RouteThumbnail'
import { ComparisonRows } from '../components/results/BeforeAfter'
import { Button } from '../components/ui/Button'
import { SampleBadge } from '../components/ui/DatasetNotice'
import { ComparisonNotice } from '../components/results/Fairness'
import { SERVICE_MINUTES_PER_STOP, SPEED_KPH } from '../engine'
import { usePlanner } from '../state/PlannerContext'
import { fmtKm, fmtNum } from '../utils/format'

function Panel({ title, subtitle, children, className = '' }: { title: string; subtitle?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-md border border-steel-200 bg-white p-5 ${className}`}>
      <h3 className="text-[14px] font-bold text-ink">{title}</h3>
      {subtitle && <p className="mt-0.5 text-[12.5px] text-ink-mute">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function AnalyticsPage() {
  const p = usePlanner()
  const result = p.result

  if (!result) {
    return (
      <div className="flex h-full items-center justify-center bg-paper p-6">
        <div className="max-w-sm text-center">
          <h2 className="text-[16px] font-bold text-ink">No plan to analyze</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
            Inputs changed since the last run. Run optimization to compare Orbit with the baseline dispatch.
          </p>
          <Button variant="primary" className="mt-4" icon={<Zap size={14} />} onClick={p.runOptimization} disabled={p.isOptimizing}>
            Run optimization
          </Button>
        </div>
      </div>
    )
  }

  const { baseline, optimized, comparison, request } = result
  const b = baseline.metrics
  const o = optimized.metrics
  const shorter = comparison.savedKm >= 0

  const perVehicle = request.vehicles.map((v) => {
    const base = baseline.routes.find((r) => r.vehicleId === v.id)
    const opt = optimized.routes.find((r) => r.vehicleId === v.id)
    return { v, base, opt }
  })

  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[1240px] space-y-4 px-5 py-6 lg:px-8">
        <header>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[20px] font-extrabold tracking-tight text-ink">Analytics</h2>
            <SampleBadge />
          </div>
          <p className="mt-1 max-w-3xl text-[14px] leading-relaxed text-ink-soft">
            The optimized plan drives <span className="font-bold text-ink">{fmtKm(o.totalDistanceKm)}</span> against{' '}
            <span className="font-bold text-ink">{fmtKm(b.totalDistanceKm)}</span> for first-come, first-served dispatch
            {comparison.valid ? (
              <>
                :{' '}
                <span className="font-bold text-cobalt-dark">
                  {fmtKm(Math.abs(comparison.savedKm))}
                  {comparison.reductionPct === null ? '' : ` (${fmtNum(Math.abs(comparison.reductionPct))}%)`} {shorter ? 'shorter' : 'longer'}
                </span>{' '}
                for the same {comparison.optimizedServed} deliveries
              </>
            ) : (
              <>
                . The plans do not serve the same deliveries (baseline {comparison.baselineServed}, optimized {comparison.optimizedServed}), so these distances are not directly comparable
              </>
            )}
            . Vehicles used: {o.vehiclesUsed} against {b.vehiclesUsed}.
          </p>
          <div className="mt-3 max-w-3xl">
            <ComparisonNotice c={comparison} compact />
          </div>
        </header>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Panel title="Route comparison" subtitle={comparison.valid ? 'Same deliveries, same road network, same fleet' : 'Different deliveries served: read distances with care'}>
            <div className="grid gap-4 sm:grid-cols-2">
              <figure>
                <RouteThumbnail plan={baseline} vehicles={request.vehicles} deliveries={request.deliveries} depotId={request.depotId} dashed />
                <figcaption className="mt-2 flex items-baseline justify-between text-[12.5px]">
                  <span className="font-bold text-ink">Baseline</span>
                  <span className="tabular-nums text-ink-soft">
                    {fmtKm(b.totalDistanceKm)}, {b.vehiclesUsed} vehicles
                  </span>
                </figcaption>
              </figure>
              <figure>
                <RouteThumbnail plan={optimized} vehicles={request.vehicles} deliveries={request.deliveries} depotId={request.depotId} />
                <figcaption className="mt-2 flex items-baseline justify-between text-[12.5px]">
                  <span className="font-bold text-cobalt-dark">Orbit optimized</span>
                  <span className="tabular-nums text-ink-soft">
                    {fmtKm(o.totalDistanceKm)}, {o.vehiclesUsed} vehicles
                  </span>
                </figcaption>
              </figure>
            </div>
          </Panel>

          <Panel title="Baseline vs Orbit" subtitle="Lower is better, except capacity utilization">
            <ComparisonRows result={result} />
          </Panel>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Distance by vehicle" subtitle="Kilometres driven, depot to depot">
            <GroupedBars
              rows={perVehicle.map(({ v, base, opt }) => ({ id: v.id, baseline: base?.distanceKm ?? 0, optimized: opt?.distanceKm ?? 0 }))}
              format={(n) => (n === 0 ? '\u2013' : `${n.toFixed(1)}`)}
            />
          </Panel>
          <Panel title="Vehicle utilization" subtitle="Load against capacity in the Orbit plan">
            <UtilizationBars
              rows={perVehicle.map(({ v, opt }) => ({ id: v.id, loadKg: opt?.loadKg ?? 0, capacityKg: v.capacityKg, used: !!opt }))}
            />
          </Panel>
          <Panel title="Deliveries per vehicle" subtitle="Stops on each route">
            <GroupedBars
              rows={perVehicle.map(({ v, base, opt }) => ({ id: v.id, baseline: base?.stopIds.length ?? 0, optimized: opt?.stopIds.length ?? 0 }))}
              format={(n) => (n === 0 ? '\u2013' : String(n))}
            />
          </Panel>
        </div>

        <p className="max-w-4xl text-[12.5px] leading-relaxed text-ink-mute">
          Baseline: orders are dispatched in the order received, vehicles are filled in fleet order, and each driver visits stops as received. Both plans use
          Dijkstra shortest paths between stops. Travel time assumes {SPEED_KPH.arterial} km/h on arterial roads, {SPEED_KPH.street} km/h on local streets and{' '}
          {SERVICE_MINUTES_PER_STOP} minutes per stop. Figures are specific to the sample road network and the deliveries entered in the planner. No traffic data is used.
        </p>
      </div>
    </div>
  )
}
