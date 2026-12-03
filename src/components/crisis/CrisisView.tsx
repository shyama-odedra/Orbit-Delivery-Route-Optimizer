import type { Plan } from '../../engine'
import type { ReoptimizationResult } from '../../domain/reoptimize'
import { sessionTotals } from '../../domain/scenario'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { crisisStore, useCrisis } from '../../state/crisisStore'
import { fmtKm, fmtPct } from '../../utils/format'
import { ComparisonNotice } from '../results/Fairness'
import { RiskChip } from '../results/EtaPanel'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { SampleBadge } from '../ui/DatasetNotice'
import { plannerDispatchState } from './dispatchState'

const STATUS = {
  handled: { label: 'Handled', icon: 'check-circle' as const, cls: 'bg-cobalt-tint text-cobalt-dark', text: 'A valid replacement plan serves everything that was being served.' },
  partial: { label: 'Partially handled', icon: 'alert' as const, cls: 'bg-butter text-ink', text: 'A valid plan exists, but some deliveries cannot be served.' },
  failed: { label: 'Not handled', icon: 'x-circle' as const, cls: 'bg-alert-tint text-alert', text: 'No acceptable replacement plan exists.' },
}

const min = (n: number) => `${Math.round(n)} min`
function Metric({ label, before, after, note }: { label: string; before: string; after: string; note?: string }) {
  return (
    <tr className="border-t border-steel-100">
      <th scope="row" className="py-1.5 pr-3 text-left font-semibold text-ink-soft">{label}</th>
      <td className="px-3 text-right tabular-nums text-ink-soft">{before}</td>
      <td className="px-3 text-right font-bold tabular-nums text-ink">{after}</td>
      <td className="pl-3 text-[11.5px] text-ink-mute">{note}</td>
    </tr>
  )
}

const unitLoad = (plan: Plan) => `${Math.round(plan.metrics.capacityUtilization * 100)}%`

function ResultPanel({ r }: { r: ReoptimizationResult }) {
  const p = usePlanner()
  const s = STATUS[r.status]
  const b = r.before.metrics
  const a = r.after.metrics
  return (
    <div className="space-y-5">
      <div className={`flex items-start gap-2.5 rounded-md px-3 py-2.5 ${s.cls}`} role="status">
        <Icon name={s.icon} size={18} className="mt-0.5 shrink-0" />
        <div>
          <div className="text-[14px] font-bold">{s.label}: {r.title}</div>
          <p className="text-[12.5px] leading-snug">{s.text}</p>
        </div>
      </div>
      <p className="text-[12.5px] leading-relaxed text-ink-soft">{r.description}</p>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-[12.5px]">
          <caption className="mb-1 text-left text-[13px] font-bold text-ink">Before and after (remaining work, simulated)</caption>
          <thead className="text-[11.5px] text-ink-mute">
            <tr><th className="py-1 pr-3 text-left font-semibold">Metric</th><th className="px-3 text-right font-semibold">Original plan, under the new conditions</th><th className="px-3 text-right font-semibold">Replanned</th><th className="pl-3" /></tr>
          </thead>
          <tbody>
            <Metric label="Deliveries served" before={String(b.deliveriesAssigned)} after={String(a.deliveriesAssigned)} />
            <Metric label="Deliveries unassigned" before={String(b.deliveriesUnassigned)} after={String(a.deliveriesUnassigned)} />
            <Metric label="Total distance" before={fmtKm(b.totalDistanceKm)} after={fmtKm(a.totalDistanceKm)} note={r.comparison.valid ? `${r.comparison.savedKm >= 0 ? 'saves' : 'adds'} ${fmtKm(Math.abs(r.comparison.savedKm))}${r.comparison.reductionPct !== null ? ` (${Math.abs(r.comparison.reductionPct).toFixed(1)}%)` : ''}` : 'not like-for-like'} />
            <Metric label="Estimated time (driving + service)" before={min(b.totalDurationMin)} after={min(a.totalDurationMin)} />
            <Metric label="Vehicles used" before={String(b.vehiclesUsed)} after={String(a.vehiclesUsed)} />
            <Metric label="Capacity respected" before={r.before.capacityFeasible ? 'Yes' : 'No'} after={r.after.capacityFeasible ? 'Yes' : 'No'} />
            <Metric label="Capacity utilization" before={unitLoad(r.before)} after={unitLoad(r.after)} />
            <Metric label="Estimated late deliveries" before={String(r.riskBefore.late)} after={String(r.riskAfter.late)} note={r.riskAfter.withDeadline + r.riskBefore.withDeadline === 0 ? 'no deadlines set' : `${r.riskAfter.atRisk} at risk after`} />
            <Metric label="Deliveries whose vehicle changed" before="-" after={String(r.changes.reassigned.length)} />
            <Metric label="Routes that changed" before="-" after={String(r.changes.changedRoutes.length)} note={r.changes.changedRoutes.join(', ')} />
          </tbody>
        </table>
      </div>
      <ComparisonNotice c={r.comparison} />

      {(r.changes.reassigned.length > 0 || r.changes.newlyServed.length > 0 || r.unserved.length > 0) && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-bold text-ink">Affected deliveries</h3>
          <ul className="divide-y divide-steel-100 rounded-md border border-steel-200 bg-white text-[12.5px]">
            {r.changes.reassigned.map((x) => (
              <li key={x.deliveryId} className="px-3 py-1.5"><span className="font-bold text-ink">{x.deliveryId}</span> {nodeName(p.deliveryById.get(x.deliveryId)?.nodeId ?? '')}: {x.from} to <span className="font-semibold text-ink">{x.to}</span></li>
            ))}
            {r.changes.newlyServed.map((x) => (
              <li key={x.deliveryId} className="px-3 py-1.5"><span className="font-bold text-ink">{x.deliveryId}</span> added to <span className="font-semibold text-ink">{x.to}</span></li>
            ))}
            {r.unserved.map((x) => (
              <li key={x.deliveryId} className="px-3 py-1.5 text-alert"><span className="font-bold">{x.deliveryId}</span> not served: {x.reason}</li>
            ))}
          </ul>
        </section>
      )}

      {r.etaChanges.some((c) => c.direction === 'riskier' || c.direction === 'safer') && (
        <section>
          <h3 className="mb-1.5 text-[13px] font-bold text-ink">Deadline risk changes</h3>
          <ul className="space-y-1 text-[12.5px]">
            {r.etaChanges.filter((c) => c.direction === 'riskier' || c.direction === 'safer').map((c) => (
              <li key={c.deliveryId} className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-ink">{c.deliveryId}</span>
                {c.riskBefore && <RiskChip risk={c.riskBefore} />} <Icon name="chevron-right" size={12} /> {c.riskAfter && <RiskChip risk={c.riskAfter} />}
                <span className="text-ink-mute">arrival {c.arrivalShiftMin! >= 0 ? '+' : '\u2212'}{Math.abs(Math.round(c.arrivalShiftMin!))} min ({c.direction})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.violations.length > 0 && (
        <section className="rounded-md bg-alert-tint p-3 text-[12.5px] text-alert" role="alert">
          <div className="font-bold">Constraint violations: the plan is not used</div>
          <ul className="list-disc pl-5 text-ink">{r.violations.map((v) => <li key={v}>{v}</li>)}</ul>
        </section>
      )}
    </div>
  )
}

export function CrisisView() {
  const p = usePlanner()
  const c = useCrisis()
  const snapshot = plannerDispatchState(p)

  if (!c.session) {
    return (
      <div className="h-full overflow-y-auto bg-paper">
        <div className="mx-auto max-w-[760px] px-5 py-8 lg:px-8">
          <div className="flex flex-wrap items-center gap-2.5"><h2 className="text-[20px] font-extrabold tracking-tight text-ink">Crisis Simulator</h2><SampleBadge /><Chip tone="warn">Simulated events</Chip></div>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">Break a vehicle, cut a capacity, add an urgent delivery, close a road, and watch the real routing engine re-plan the work that is left. Nothing here is a real incident. Your planner data is never modified.</p>
          <ol className="mt-4 list-decimal space-y-1 pl-5 text-[13px] text-ink-soft">
            <li>Start from the current plan.</li>
            <li>Choose an event and when it happens.</li>
            <li>Read what it will touch, then run it.</li>
            <li>Compare before and after, inspect changed assignments, and reset when done.</li>
          </ol>
          <Button className="mt-5" variant="primary" size="lg" disabled={!snapshot} icon={<Icon name="crisis" size={15} />} onClick={() => snapshot && crisisStore.start(snapshot)}>Start from current plan</Button>
          {!snapshot && <p className="mt-2 text-[12.5px] text-ink-mute">There is no plan for the current inputs. Run optimization first.</p>}
        </div>
      </div>
    )
  }

  const session = c.session
  const totals = sessionTotals(session)
  const step = session.steps.find((s) => s.index === (c.selectedStep ?? session.steps.length)) ?? null
  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[920px] space-y-5 px-5 py-6 lg:px-8">
        <header className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-[20px] font-extrabold tracking-tight text-ink">Crisis Simulator</h2>
          <SampleBadge />
          <Chip tone="warn">Simulated events</Chip>
          <div className="ml-auto flex gap-2">
            <Button onClick={() => crisisStore.setViewOriginal(!c.viewOriginal)} disabled={session.steps.length === 0 && !c.viewOriginal}>
              {c.viewOriginal ? 'Resume scenario' : 'Return to Original Plan'}
            </Button>
            <Button icon={<Icon name="reset" size={13} />} onClick={() => crisisStore.reset()} disabled={session.steps.length === 0}>Reset Scenario</Button>
          </div>
        </header>

        <section aria-label="Applied events" className="rounded-md border border-steel-200 bg-white p-3">
          <h3 className="mb-1.5 text-[13px] font-bold text-ink">Events ({session.steps.length})</h3>
          {session.steps.length === 0 ? <p className="text-[12.5px] text-ink-mute">No events yet. Choose one in the explorer and run it.</p> : (
            <ol className="flex flex-wrap gap-2">
              {session.steps.map((s) => (
                <li key={s.index}>
                  <button onClick={() => crisisStore.selectStep(s.index)} aria-pressed={!c.viewOriginal && step?.index === s.index} className={`rounded border px-2.5 py-1 text-[12.5px] font-semibold ${!c.viewOriginal && step?.index === s.index ? 'border-cobalt-dark/40 bg-lav-soft text-ink' : 'border-steel-300 bg-white text-ink-soft hover:bg-steel-50'}`}>
                    {s.index}. {s.result.title} <span className="font-normal text-ink-mute">at min {Math.round(s.atMin)}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-2 text-[12px] tabular-nums text-ink-mute">
            Original plan: {totals.originalServed} served, {fmtKm(totals.originalRemainingKm)}. Current scenario: {totals.currentServed} served, {totals.currentUnassigned} unassigned, {fmtKm(totals.currentKm)}.
          </p>
        </section>

        {c.viewOriginal || !step ? (
          <section aria-label="Original plan">
            <div className="flex items-center gap-2"><h3 className="text-[15px] font-bold text-ink">Original plan</h3><Chip>Untouched</Chip></div>
            <p className="mt-1 text-[12.5px] text-ink-soft">This is the plan the scenario started from. Events never change it.</p>
            <dl className="mt-3 grid max-w-md grid-cols-2 gap-y-1 text-[13px]">
              <dt className="text-ink-mute">Deliveries served</dt><dd className="text-right font-bold tabular-nums">{session.base.plan.metrics.deliveriesAssigned}</dd>
              <dt className="text-ink-mute">Unassigned</dt><dd className="text-right font-bold tabular-nums">{session.base.plan.metrics.deliveriesUnassigned}</dd>
              <dt className="text-ink-mute">Distance</dt><dd className="text-right font-bold tabular-nums">{fmtKm(session.base.plan.metrics.totalDistanceKm)}</dd>
              <dt className="text-ink-mute">Vehicles used</dt><dd className="text-right font-bold tabular-nums">{session.base.plan.metrics.vehiclesUsed}</dd>
              <dt className="text-ink-mute">Utilization</dt><dd className="text-right font-bold tabular-nums">{fmtPct(session.base.plan.metrics.capacityUtilization)}</dd>
            </dl>
            <ul className="mt-3 space-y-1 text-[12.5px]">
              {session.base.plan.routes.map((r) => <li key={r.vehicleId}><span className="font-bold text-ink">{r.vehicleId}</span> <span className="text-ink-soft">{r.stopIds.length} stops, {fmtKm(r.distanceKm)}</span></li>)}
            </ul>
          </section>
        ) : (
          <ResultPanel r={step.result} />
        )}
      </div>
    </div>
  )
}
