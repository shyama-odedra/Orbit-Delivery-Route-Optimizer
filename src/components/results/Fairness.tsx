import { Icon } from '../ui/Icon'
import type { AssignmentTrace, Comparison, Plan } from '../../engine'
import { nodeName } from '../../state/PlannerContext'
import { fmtKg, fmtKm } from '../../utils/format'
import type { Delivery } from '../../engine'

/**
 * Tells the person whether the distance saving is a like-for-like claim.
 * Everything it says is computed by the engine (see `compare()`).
 */
export function ComparisonNotice({ c, compact = false }: { c: Comparison; compact?: boolean }) {
  if (c.valid && c.notes.length === 0) {
    return (
      <p className="flex items-start gap-2 rounded-md bg-cobalt-tint px-3 py-2 text-[12.5px] leading-snug text-cobalt-dark">
        <Icon name="check-circle" size={15} className="mt-px shrink-0" />
        <span>
          <span className="font-bold">Like-for-like comparison.</span> Both plans serve the same {c.optimizedServed} deliveries and respect every vehicle capacity.
        </span>
      </p>
    )
  }
  return (
    <div className="rounded-md border border-ink/20 bg-butter px-3 py-2.5 text-[12.5px] leading-snug text-ink" role="note">
      <div className="flex items-start gap-2">
        <Icon name="alert" size={15} className="mt-px shrink-0" />
        <div className="space-y-1">
          <div className="font-bold">{c.valid ? 'Read with care' : 'Not a like-for-like comparison'}</div>
          {!compact || !c.valid ? (
            <ul className="list-disc space-y-0.5 pl-4">
              {c.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
          <div className="tabular-nums">
            Served: baseline {c.baselineServed}, optimized {c.optimizedServed}. Unassigned: baseline {c.baselineUnassigned}, optimized {c.optimizedUnassigned}.
          </div>
        </div>
      </div>
    </div>
  )
}

/** One line per unserved delivery, with the engine's recorded reason. */
export function UnassignedReasons({
  plan,
  deliveryById,
  title,
}: {
  plan: Plan
  deliveryById: Map<string, Delivery>
  title?: string
}) {
  if (plan.unassigned.length === 0) {
    return (
      <p className="flex items-center gap-2 text-[12.5px] text-ink-soft">
        <Icon name="check-circle" size={14} className="text-cobalt" /> Every open delivery is assigned in this plan.
      </p>
    )
  }
  return (
    <div className="rounded-md border border-alert/30 bg-alert-tint p-3">
      <div className="flex items-center gap-2 text-[13px] font-bold text-alert">
        <Icon name="x-circle" size={15} /> {title ?? `${plan.unassigned.length} ${plan.unassigned.length === 1 ? 'delivery is' : 'deliveries are'} not assigned`}
      </div>
      <ul className="mt-2 space-y-2">
        {plan.unassigned.map((u) => {
          const d = deliveryById.get(u.deliveryId)
          return (
            <li key={u.deliveryId} className="text-[12.5px] leading-snug text-ink-soft">
              <span className="font-bold text-ink">
                {u.deliveryId}
                {d ? ` · ${nodeName(d.nodeId)}` : ''}
              </span>{' '}
              <span className="text-ink-mute">({fmtKg(u.weightKg)})</span>
              <div>{u.message}</div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const OUTCOME_TEXT: Record<string, string> = {
  chosen: 'Chosen',
  'rejected-costlier': 'Fits, but adds more distance',
  'rejected-capacity': 'Rejected: not enough capacity',
  'rejected-unavailable': 'Rejected: vehicle unavailable',
  'rejected-unreachable': 'Rejected: cannot reach it from where it starts',
}

/** Everything the engine considered for one delivery: capacity before and after, added distance, and why each vehicle won or lost. */
export function DecisionTrace({ trace }: { trace: AssignmentTrace }) {
  return (
    <div className="space-y-2 text-[12.5px]">
      <p className="flex items-start gap-2 leading-snug text-ink-soft">
        <Icon name="info" size={14} className="mt-0.5 shrink-0 text-cobalt" />
        <span>
          <span className="font-semibold text-ink">Decision #{trace.order}</span> ({trace.priority} priority, {fmtKg(trace.weightKg)}). {trace.reason}
        </span>
      </p>
      {trace.tieBreakerApplied && (
        <p className="rounded bg-butter-soft px-2 py-1 text-[12px] text-ink" role="note">
          <span className="font-bold">Tie-breaker applied.</span> Two or more vehicles added the same distance, so the one with the most room left was chosen.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-left text-[12px]">
          <thead className="text-[11px] text-ink-mute">
            <tr>
              <th className="py-1 pr-2 font-semibold">Vehicle</th>
              <th className="px-2 text-right font-semibold">Capacity</th>
              <th className="px-2 text-right font-semibold">Room before</th>
              <th className="px-2 text-right font-semibold">Room after</th>
              <th className="px-2 text-right font-semibold">Added km</th>
              <th className="pl-2 font-semibold">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {trace.candidates.map((c) => {
              const chosen = c.outcome === 'chosen'
              return (
                <tr key={c.vehicleId} className={`border-t border-steel-100 ${chosen ? 'bg-cobalt-tint font-semibold' : ''}`}>
                  <td className="py-1 pr-2 text-ink">{c.vehicleId}</td>
                  <td className="px-2 text-right tabular-nums text-ink-soft">{fmtKg(c.capacityKg)}</td>
                  <td className="px-2 text-right tabular-nums text-ink-soft">{fmtKg(Math.max(0, c.remainingKg))}</td>
                  <td className="px-2 text-right tabular-nums text-ink-soft">{c.remainingAfterKg === null ? '\u2013' : fmtKg(c.remainingAfterKg)}</td>
                  <td className="px-2 text-right tabular-nums text-ink-soft">{c.extraKm === null ? '\u2013' : fmtKm(c.extraKm)}</td>
                  <td className="pl-2 text-ink-soft">{OUTCOME_TEXT[c.outcome]}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
