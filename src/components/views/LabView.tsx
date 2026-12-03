import type { ReactNode } from 'react'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { fmtKg, fmtKm, fmtNum, fmtPct } from '../../utils/format'
import { ComparisonRows } from '../results/BeforeAfter'
import { ComparisonNotice, DecisionTrace, UnassignedReasons } from '../results/Fairness'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { SampleBadge } from '../ui/DatasetNotice'
import type { OptimizationStage, Plan } from '../../engine'

function Step({ n, stage, title, focus, children }: { n: number; stage?: OptimizationStage; title: string; focus: OptimizationStage | null; children: ReactNode }) {
  const active = stage !== undefined && focus === stage
  return (
    <li className="relative flex gap-4 pb-7 last:pb-0">
      <div className="flex flex-col items-center">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-ink text-[12px] font-bold text-ink ${active ? 'bg-lav' : 'bg-white'}`}>{n}</span>
        <span className="mt-1 w-px flex-1 bg-steel-200" aria-hidden />
      </div>
      <div className={`min-w-0 flex-1 rounded-md pb-1 ${active ? 'bg-cobalt-tint/50 outline outline-1 outline-lav' : ''}`}>
        <h3 className="px-1 text-[14px] font-bold text-ink">{title}</h3>
        <div className="px-1 pt-1 text-[13px] leading-relaxed text-ink-soft">{children}</div>
      </div>
    </li>
  )
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div>
    <div className="text-[11.5px] text-ink-mute">{label}</div>
    <div className="text-[17px] font-bold leading-tight tabular-nums text-ink">{value}</div>
    {sub && <div className="text-[11.5px] text-ink-mute">{sub}</div>}
  </div>
)

function PlanStats({ plan, openCount }: { plan: Plan; openCount: number }) {
  const m = plan.metrics
  return (
    <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
      <Stat label="Distance" value={fmtKm(m.totalDistanceKm)} />
      <Stat label="Served" value={`${m.deliveriesAssigned} of ${openCount}`} sub={`${m.deliveriesUnassigned} unassigned`} />
      <Stat label="Vehicles" value={String(m.vehiclesUsed)} />
      <Stat label="Capacity respected" value={plan.capacityFeasible ? 'Yes' : 'No'} sub={`${fmtPct(m.capacityUtilization)} utilized`} />
    </div>
  )
}

/** Three horizontal bars on one scale, straight from the three plans' distances. */
function DistanceBars({ rows }: { rows: { label: string; km: number; strong?: boolean }[] }) {
  const max = Math.max(1e-9, ...rows.map((r) => r.km))
  return (
    <ul className="mt-3 space-y-2" aria-label="Total distance of each plan">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[120px_1fr_64px] items-center gap-3 text-[12.5px]">
          <span className="text-ink-soft">{r.label}</span>
          <span className="h-3 rounded-sm bg-steel-100">
            <span className="block h-full rounded-sm border border-ink/50" style={{ width: `${Math.max(1.5, (r.km / max) * 100)}%`, background: r.strong ? '#C4B5FD' : '#DFD9EB' }} />
          </span>
          <span className="text-right font-bold tabular-nums text-ink">{fmtKm(r.km)}</span>
        </li>
      ))}
    </ul>
  )
}

export function LabView() {
  const p = usePlanner()
  const result = p.result

  if (!result) {
    return (
      <div className="flex h-full items-center justify-center bg-paper p-6">
        <div className="max-w-sm text-center">
          <h2 className="text-[16px] font-bold text-ink">Nothing to compare yet</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
            {p.error ? 'The last run was rejected. Fix the inputs listed in the timeline and run again.' : 'Inputs changed since the last run. Run optimization to see every stage with real numbers.'}
          </p>
          <Button variant="primary" className="mt-4" icon={<Icon name="play" size={13} />} onClick={p.runOptimization} disabled={p.isOptimizing}>
            Run optimization
          </Button>
        </div>
      </div>
    )
  }

  const { baseline, initial, optimized, comparison: c, request, twoOptRoutes, twoOptMoves } = result
  const focus = p.selectedEventSeq === null ? null : result.events.find((e) => e.seq === p.selectedEventSeq)?.stage ?? null
  const openDeliveries = request.deliveries.filter((d) => !d.completed)
  const openKg = openDeliveries.reduce((s, d) => s + d.weightKg, 0)
  const fleetKg = request.vehicles.reduce((s, v) => s + v.capacityKg, 0)

  const verdict = c.valid
    ? c.direction === 'equal'
      ? 'Both plans drive the same distance for the same deliveries.'
      : c.direction === 'shorter'
        ? `For the same ${c.optimizedServed} deliveries, the optimized plan is ${fmtKm(c.savedKm)} shorter${c.reductionPct === null ? '.' : ` (${fmtNum(c.reductionPct)}% less than the baseline).`}`
        : `For the same ${c.optimizedServed} deliveries, the optimized plan is ${fmtKm(Math.abs(c.savedKm))} LONGER than the baseline${c.reductionPct === null ? '.' : ` (${fmtNum(Math.abs(c.reductionPct))}% more).`} Orbit does not hide this.`
    : `The plans serve different deliveries (baseline ${c.baselineServed}, optimized ${c.optimizedServed}), so total distance is not a fair comparison and no percentage is shown.`

  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[920px] px-5 py-6 lg:px-8">
        <header className="mb-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[20px] font-extrabold tracking-tight text-ink">Optimization Lab</h2>
            <SampleBadge />
          </div>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            Every figure below was computed by the engine in this browser during the last run. Open the timeline to see the individual decisions.
          </p>
        </header>

        <ol>
          <Step n={1} stage="analyze" title="Input data" focus={focus}>
            {openDeliveries.length} open deliveries ({fmtKg(openKg)}) for {request.vehicles.length} vehicles ({fmtKg(fleetKg)} capacity), departing from {nodeName(request.depotId)}.
            {result.completedDeliveryCount > 0 && ` ${result.completedDeliveryCount} completed deliveries are not planned.`}
            {openKg > fleetKg && <span className="mt-1 block font-semibold text-ink">Total load exceeds fleet capacity by {fmtKg(openKg - fleetKg)}, so some deliveries cannot be served.</span>}
          </Step>

          <Step n={2} stage="paths" title="Shortest paths: Dijkstra" focus={focus}>
            Road distances between the depot and every stop. Dijkstra answers one question: how far, and by which roads, between two places. It does not choose vehicles or stop order.
          </Step>

          <Step n={3} stage="assign" title="Baseline plan: first come, first served" focus={focus}>
            Deliveries in the order received; each vehicle is filled in fleet order and never revisited.
            <PlanStats plan={baseline} openCount={result.openDeliveryCount} />
          </Step>

          <Step n={4} stage="assign" title="Initial routes: capacity-aware cheapest insertion" focus={focus}>
            High priority first, then heaviest. Each delivery goes where it adds the least distance among vehicles that still have room. {result.assignmentTrace.length} decisions were recorded.
            <PlanStats plan={initial} openCount={result.openDeliveryCount} />
          </Step>

          <Step n={5} stage="sequence" title="2-opt improvement" focus={focus}>
            {twoOptMoves.length === 0 ? (
              <span>
                2-opt tried reversing sections of every route and found <span className="font-bold text-ink">no change that shortens it</span>. The cheapest-insertion routes were already 2-opt optimal for this input, so this stage saved 0 km.
              </span>
            ) : (
              <span>
                Accepted <span className="font-bold text-ink">{twoOptMoves.length}</span> reversal{twoOptMoves.length === 1 ? '' : 's'}, saving <span className="font-bold text-ink">{fmtKm(c.twoOptSavedKm)}</span> over the initial routes.
              </span>
            )}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[420px] border-collapse text-left text-[12.5px]">
                <thead className="text-[11.5px] text-ink-mute">
                  <tr>
                    <th className="py-1 pr-3 font-semibold">Vehicle</th>
                    <th className="px-3 text-right font-semibold">Before</th>
                    <th className="px-3 text-right font-semibold">After</th>
                    <th className="px-3 text-right font-semibold">Moves</th>
                    <th className="pl-3 text-right font-semibold">Passes</th>
                  </tr>
                </thead>
                <tbody>
                  {twoOptRoutes.map((r) => (
                    <tr key={r.vehicleId} className="border-t border-steel-200">
                      <td className="py-1 pr-3 font-bold text-ink">{r.vehicleId}</td>
                      <td className="px-3 text-right tabular-nums">{fmtKm(r.distanceBeforeKm)}</td>
                      <td className="px-3 text-right tabular-nums">{fmtKm(r.distanceAfterKm)}</td>
                      <td className="px-3 text-right tabular-nums">{r.moves}</td>
                      <td className="pl-3 text-right tabular-nums">{r.passes}</td>
                    </tr>
                  ))}
                  {twoOptRoutes.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-2 text-ink-mute">
                        No routes to improve.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Step>

          <Step n={6} title="Final routes" focus={focus}>
            <PlanStats plan={optimized} openCount={result.openDeliveryCount} />
            <div className="mt-3">
              <UnassignedReasons plan={optimized} deliveryById={p.deliveryById} />
            </div>
          </Step>

          <Step n={7} stage="ready" title="Comparison and explanation" focus={focus}>
            <p className="font-semibold text-ink">{verdict}</p>
            <DistanceBars
              rows={[
                { label: 'Baseline', km: baseline.metrics.totalDistanceKm },
                { label: 'Initial routes', km: initial.metrics.totalDistanceKm },
                { label: 'Final (optimized)', km: optimized.metrics.totalDistanceKm, strong: true },
              ]}
            />
            <div className="mt-4">
              <ComparisonNotice c={c} />
            </div>
            <div className="mt-5 max-w-xl">
              <ComparisonRows result={result} />
            </div>
          </Step>
        </ol>

        <section className="mt-10" aria-labelledby="trace-h">
          <h3 id="trace-h" className="text-[16px] font-bold text-ink">
            Decision trace
          </h3>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
            Every assignment and every 2-opt move the engine made, in order. Nothing here is written after the fact: it is the record the engine kept while it ran.
          </p>

          <h4 className="mb-1 mt-5 text-[13.5px] font-bold text-ink">Assignments ({result.assignmentTrace.length})</h4>
          <ul className="divide-y divide-steel-200 rounded-md border border-steel-200 bg-white">
            {result.assignmentTrace.map((t) => (
              <li key={t.deliveryId}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-[12.5px] hover:bg-steel-50">
                    <span className="w-6 tabular-nums text-ink-mute">#{t.order}</span>
                    <span className="font-bold text-ink">{t.deliveryId}</span>
                    <span className="text-ink-soft">{nodeName(p.deliveryById.get(t.deliveryId)?.nodeId ?? '')}</span>
                    <span className="tabular-nums text-ink-mute">{fmtKg(t.weightKg)}</span>
                    <span className={t.chosenVehicleId ? 'font-semibold text-ink' : 'font-semibold text-alert'}>
                      {t.chosenVehicleId ? `to ${t.chosenVehicleId}${t.extraKm !== null ? `, +${fmtKm(t.extraKm)}` : ''}` : 'not assigned'}
                    </span>
                    {t.tieBreakerApplied && <span className="text-[11.5px] text-ink-mute">tie-break</span>}
                    <span className="ml-auto text-[11.5px] font-semibold text-cobalt-dark">details</span>
                  </summary>
                  <div className="border-t border-steel-100 px-3 py-3">
                    <DecisionTrace trace={t} />
                  </div>
                </details>
              </li>
            ))}
            {result.assignmentTrace.length === 0 && <li className="px-3 py-3 text-[12.5px] text-ink-mute">No deliveries were assigned in this run.</li>}
          </ul>

          <h4 className="mb-1 mt-6 text-[13.5px] font-bold text-ink">2-opt: route distance, move by move</h4>
          <div className="space-y-3">
            {twoOptRoutes.map((r) => {
              const moves = twoOptMoves.filter((m) => m.vehicleId === r.vehicleId)
              return (
                <div key={r.vehicleId} className="rounded-md border border-steel-200 bg-white p-3 text-[12.5px]">
                  <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                    <span className="font-bold text-ink">{r.vehicleId}</span>
                    <span className="tabular-nums text-ink-soft">
                      initial {fmtKm(r.distanceBeforeKm)}, final {fmtKm(r.distanceAfterKm)}, saved {fmtKm(r.distanceBeforeKm - r.distanceAfterKm)}
                    </span>
                  </div>
                  {moves.length === 0 ? (
                    <p className="mt-1 text-ink-mute">No reversal shortened this route{r.passes > 0 ? ` (checked in ${r.passes} pass${r.passes === 1 ? '' : 'es'})` : ' (too few stops for 2-opt to change the order)'}. No further improvement was found.</p>
                  ) : (
                    <>
                      <ol className="mt-1.5 space-y-1">
                        {moves.map((m) => (
                          <li key={m.moveNumber} className="tabular-nums text-ink-soft">
                            Move {m.moveNumber} (pass {m.pass}): reversed stops {m.fromPosition} to {m.toPosition} ({m.reversedStopIds.join(', ')}). Route {fmtKm(m.routeKmAfter - m.deltaKm)} to {fmtKm(m.routeKmAfter)}, saving{' '}
                            <span className="font-semibold text-ink">{fmtKm(-m.deltaKm)}</span>.
                          </li>
                        ))}
                      </ol>
                      <p className="mt-1 text-ink-mute">After the last accepted move, one more pass found no further improvement.</p>
                    </>
                  )}
                </div>
              )
            })}
            {twoOptRoutes.length === 0 && <p className="text-[12.5px] text-ink-mute">There were no routes to improve.</p>}
          </div>
        </section>
      </div>
    </div>
  )
}
