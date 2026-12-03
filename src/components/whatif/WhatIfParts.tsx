import { useMemo } from 'react'
import { cityNetwork } from '../../data/cityNetwork'
import { buildInsights, compareToReference, runWhatIf, type WhatIfBase, type WhatIfOutcome } from '../../domain/whatif'
import { usePlanner } from '../../state/PlannerContext'
import { MAX_SCENARIOS, useWhatIf, whatIfStore } from '../../state/whatIfStore'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/** The planner's current inputs as the What-If base (a copy is taken when the lab starts). */
export function useWhatIfBase(): WhatIfBase {
  const p = usePlanner()
  return useMemo(() => ({ network: cityNetwork, depotId: p.depotId, deliveries: p.deliveries, vehicles: p.vehicles, startMs: p.startMs }), [p.depotId, p.deliveries, p.vehicles, p.startMs])
}

/** Every scenario run through the real engine. Re-runs when any scenario or the base changes. */
export function useOutcomes(): WhatIfOutcome[] {
  const w = useWhatIf()
  return useMemo(() => (w.base ? w.scenarios.map((s) => runWhatIf(w.base!, s)) : []), [w.base, w.scenarios])
}

/** Explorer: scenario list with select, duplicate, remove and the reference choice. */
export function WhatIfExplorer() {
  const w = useWhatIf()
  const base = useWhatIfBase()
  const outcomes = useOutcomes()
  if (!w.base) {
    return (
      <div className="space-y-3 p-4">
        <p className="text-[12.5px] leading-relaxed text-ink-soft">Each scenario is a copy of your planner inputs plus the changes you make. Running one calls the real routing engine. Nothing changes the planner.</p>
        <Button variant="primary" icon={<Icon name="whatif" size={13} />} onClick={() => whatIfStore.init(base)}>Start from current inputs</Button>
      </div>
    )
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2 border-b border-steel-200 p-4">
        <Button size="sm" disabled={w.scenarios.length >= MAX_SCENARIOS} onClick={() => whatIfStore.add()}>Add scenario</Button>
        <Button size="sm" onClick={() => whatIfStore.init(base)} title="Replace all scenarios with the planner's current inputs">Reload from planner</Button>
        <p className="w-full text-[11.5px] text-ink-mute">{w.scenarios.length} of {MAX_SCENARIOS} scenarios.</p>
      </div>
      <ul>
        {w.scenarios.map((s, i) => {
          const o = outcomes[i]
          const selected = w.selectedId === s.id
          return (
            <li key={s.id} className={`border-l-2 ${selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent'}`}>
              <button className="block w-full px-4 pt-2.5 text-left" onClick={() => whatIfStore.select(s.id)} aria-pressed={selected}>
                <span className="text-[13px] font-bold text-ink">{s.name}</span>
                <span className="block text-[11.5px] tabular-nums text-ink-mute">{o?.ok ? `${o.metrics.served}/${o.metrics.openDeliveries} served, ${o.metrics.distanceKm.toFixed(1)} km` : 'invalid: see the editor'}</span>
              </button>
              <div className="flex items-center gap-3 px-4 pb-2 pt-1 text-[12px]">
                <label className="flex items-center gap-1 text-ink-soft"><input type="radio" name="reference" checked={w.referenceId === s.id} onChange={() => whatIfStore.setReference(s.id)} aria-label={`Use ${s.name} as the reference`} /> Reference</label>
                <button className="font-semibold text-cobalt-dark hover:underline" onClick={() => whatIfStore.duplicate(s.id)} disabled={w.scenarios.length >= MAX_SCENARIOS}>Duplicate</button>
                <button className="font-semibold text-cobalt-dark hover:underline disabled:opacity-40" onClick={() => whatIfStore.remove(s.id)} disabled={w.scenarios.length <= 1} aria-label={`Remove ${s.name}`}>Remove</button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Inspector: evidence-based insights, the input changes and the assumptions of the selected scenario. */
export function WhatIfInspector() {
  const w = useWhatIf()
  const outcomes = useOutcomes()
  const insights = useMemo(() => buildInsights(outcomes), [outcomes])
  const selected = outcomes.find((o) => o.scenario.id === w.selectedId)
  if (!w.base) return <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">Start the lab to compare scenarios.</p>
  return (
    <div className="divide-y divide-steel-200">
      <section className="px-4 py-3.5">
        <h3 className="mb-1.5 text-[13px] font-bold text-ink">Decision insights</h3>
        {insights.length === 0 ? <p className="text-[12.5px] text-ink-mute">Add a second valid scenario to compare.</p> : (
          <ul className="space-y-3">
            {insights.map((i, n) => (
              <li key={n} className="text-[12.5px] leading-snug text-ink-soft">
                {i.text}
                <details className="mt-0.5 text-[11.5px] text-ink-mute"><summary className="cursor-pointer font-semibold text-cobalt-dark">Based on</summary><ul className="mt-0.5 list-disc pl-4 tabular-nums">{i.evidence.map((e) => <li key={e}>{e}</li>)}</ul></details>
              </li>
            ))}
          </ul>
        )}
      </section>
      {selected && (
        <section className="px-4 py-3.5">
          <h3 className="mb-1.5 text-[13px] font-bold text-ink">{selected.scenario.name}: input changes</h3>
          {selected.ok ? (selected.changes.length === 0 ? <p className="text-[12.5px] text-ink-soft">No changes: identical to the planner inputs.</p> : <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-ink-soft">{selected.changes.map((c) => <li key={c.what}>{c.what}</li>)}</ul>) : <ul className="list-disc space-y-1 pl-4 text-[12.5px] text-alert">{selected.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
          {selected.ok && selected.metrics.unassignedReasons.length > 0 && (
            <>
              <h4 className="mb-1 mt-3 text-[12.5px] font-bold text-ink">Why deliveries are unassigned</h4>
              <ul className="space-y-1.5 text-[12px] leading-snug text-ink-soft">{selected.metrics.unassignedReasons.map((r) => <li key={r.deliveryId}>{r.message}</li>)}</ul>
            </>
          )}
        </section>
      )}
      {selected?.ok && (
        <section className="px-4 py-3.5">
          <h3 className="mb-1.5 text-[13px] font-bold text-ink">Assumptions</h3>
          <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-ink-mute">{selected.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </section>
      )}
    </div>
  )
}

export { compareToReference }
