import { useMemo } from 'react'
import type { Plan } from '../../engine'
import { RISK_LABEL, computeRouteEta, summarizeRisk, type RiskLevel, type RiskSummary, type RouteEta } from '../../domain/eta'
import { formatClock } from '../../domain/time'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { fmtKm } from '../../utils/format'
import { Chip, type Tone } from '../ui/Chip'
import { Icon } from '../ui/Icon'

const TONE: Record<RiskLevel, Tone> = { late: 'warn', 'invalid-deadline': 'warn', 'at-risk': 'active', watch: 'active', 'on-time': 'ready', 'no-deadline': 'neutral', completed: 'neutral' }

/** The label always carries the meaning; colour only reinforces it. */
export function RiskChip({ risk }: { risk: RiskLevel }) {
  return (
    <Chip tone={TONE[risk]}>
      {(risk === 'late' || risk === 'invalid-deadline') && <Icon name="alert" size={11} className="mr-1" />}
      {risk === 'on-time' && <Icon name="check-circle" size={11} className="mr-1" />}
      {RISK_LABEL[risk]}
    </Chip>
  )
}

/** ETAs for every route of a plan, from the planner's assumed departure time. */
export function usePlanEtas(plan: Plan | null): { etas: RouteEta[]; summary: RiskSummary } | null {
  const p = usePlanner()
  return useMemo(() => {
    if (!plan) return null
    const etas = plan.routes.map((r) => computeRouteEta(r, p.deliveryById, { startMs: p.startMs, bufferMinutesPerStop: p.bufferMinutes }))
    return { etas, summary: summarizeRisk(etas) }
  }, [plan, p.deliveryById, p.startMs, p.bufferMinutes])
}

export function EtaAssumption() {
  const p = usePlanner()
  return (
    <p className="text-[11.5px] leading-snug text-ink-mute">
      <span className="font-semibold text-ink-soft">Estimated.</span> Departure {formatClock(p.startMs)} is an assumption (change it in the Planner). Travel uses road-class speeds, service time is per stop
      {p.bufferMinutes > 0 ? `, plus ${p.bufferMinutes} min buffer per stop` : ''}. No live traffic. Calculated from the planned route, not from a vehicle position.
    </p>
  )
}

export function RouteEtaTable({ eta }: { eta: RouteEta }) {
  const p = usePlanner()
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[320px] border-collapse text-left text-[12px]">
        <thead className="text-[11px] text-ink-mute">
          <tr>
            <th className="py-1 pr-2 font-semibold">Stop</th>
            <th className="px-2 font-semibold">Arrive</th>
            <th className="px-2 text-right font-semibold">Slack</th>
            <th className="pl-2 font-semibold">Deadline risk</th>
          </tr>
        </thead>
        <tbody>
          {eta.stops.map((s) => {
            const d = p.deliveryById.get(s.deliveryId)
            return (
              <tr key={s.deliveryId} className="border-t border-steel-100">
                <td className="py-1 pr-2">
                  <span className="font-semibold text-ink">
                    {s.position}. {d ? nodeName(d.nodeId) : s.deliveryId}
                  </span>
                  <span className="block text-[11px] text-ink-mute">leaves {formatClock(s.departureMs)} after {Math.round(s.serviceMin)} min service</span>
                </td>
                <td className="px-2 tabular-nums text-ink">{formatClock(s.arrivalMs)}</td>
                <td className="px-2 text-right tabular-nums text-ink-soft">{s.slackMin === null ? '\u2013' : `${s.slackMin >= 0 ? '+' : '\u2212'}${Math.abs(Math.round(s.slackMin))} min`}</td>
                <td className="pl-2">
                  <RiskChip risk={s.risk} />
                  {s.lateMin ? <span className="ml-1 text-[11px] tabular-nums text-alert">{Math.round(s.lateMin)} min late</span> : null}
                  {s.deadlineError && <span className="block text-[11px] text-alert">{s.deadlineError}</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-1.5 text-[11.5px] tabular-nums text-ink-mute">
        Back at the depot about {formatClock(eta.returnMs)} ({Math.round(eta.totalMin)} min, {fmtKm(eta.totalKm)}).
      </p>
    </div>
  )
}

/** ETA table for one vehicle of the plan on screen. Used in the inspectors. */
export function RouteEtaSection({ vehicleId }: { vehicleId: string }) {
  const p = usePlanner()
  const e = usePlanEtas(p.plan)
  const eta = e?.etas.find((x) => x.vehicleId === vehicleId)
  if (!eta) return null
  return (
    <section className="space-y-2 border-t border-steel-200 px-4 py-3.5">
      <h3 className="text-[12.5px] font-bold text-ink">ETA and deadline risk (estimated)</h3>
      <RouteEtaTable eta={eta} />
      <EtaAssumption />
    </section>
  )
}

/** Counts of deadline risk across the plan on screen. */
export function RiskSummaryBlock() {
  const p = usePlanner()
  const e = usePlanEtas(p.plan)
  if (!e) return null
  const s = e.summary
  return (
    <section className="space-y-1.5 border-t border-steel-200 px-4 py-3.5">
      <h3 className="text-[12.5px] font-bold text-ink">Deadline risk (estimated)</h3>
      {s.withDeadline === 0 ? (
        <p className="text-[12.5px] text-ink-soft">No deliveries have a deadline. Set one in the Planner to see slack and risk.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            <RiskChip risk="late" />
            <span className="text-[12px] tabular-nums text-ink-soft">{s.late}</span>
            <RiskChip risk="at-risk" />
            <span className="text-[12px] tabular-nums text-ink-soft">{s.atRisk}</span>
            <RiskChip risk="watch" />
            <span className="text-[12px] tabular-nums text-ink-soft">{s.watch}</span>
            <RiskChip risk="on-time" />
            <span className="text-[12px] tabular-nums text-ink-soft">{s.onTime}</span>
          </div>
          <p className="text-[12px] tabular-nums text-ink-mute">
            {s.withDeadline} with deadlines. Worst slack {s.worstSlackMin === null ? 'n/a' : `${Math.round(s.worstSlackMin)} min`}.{s.totalLateMin > 0 ? ` ${Math.round(s.totalLateMin)} late minutes in total.` : ''}
          </p>
        </>
      )}
      <EtaAssumption />
    </section>
  )
}
