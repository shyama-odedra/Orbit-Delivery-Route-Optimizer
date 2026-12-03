import { useCrisis } from '../../state/crisisStore'

/** Inspector: the recorded explanation for the event that is open. Every line is built from engine results. */
export function CrisisInspector() {
  const c = useCrisis()
  const step = c.session ? c.session.steps.find((s) => s.index === (c.selectedStep ?? c.session!.steps.length)) : null
  if (!c.session) return <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">Start a scenario to see why the plan changed.</p>
  if (!step || c.viewOriginal) return <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">{c.viewOriginal ? 'Showing the original plan. Resume the scenario to see its explanation.' : 'Run an event to see an explanation of what changed and why.'}</p>
  const r = step.result
  return (
    <div className="divide-y divide-steel-200">
      <section className="px-4 py-3.5">
        <h3 className="mb-1.5 text-[13px] font-bold text-ink">Why the plan changed</h3>
        <ol className="list-decimal space-y-2 pl-4 text-[12.5px] leading-snug text-ink-soft">
          {r.explanation.map((l, i) => <li key={i}>{l}</li>)}
        </ol>
      </section>
      <section className="px-4 py-3.5">
        <h3 className="mb-1.5 text-[13px] font-bold text-ink">Method and assumptions</h3>
        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-ink-mute">
          <li>Simulated event at minute {Math.round(r.atMin)}. Not a real incident.</li>
          <li>Open deliveries are re-planned by capacity-aware cheapest insertion, then 2-opt (heuristics, not provably optimal).</li>
          <li>Vehicles restart from the last node reached. Parcels on a broken vehicle are assumed transferable; the transfer itself is not modelled.</li>
          <li>Times use road-class speeds and service minutes. No live traffic.</li>
          <li>Engine events recorded: {r.engine.events.length}, in {r.engine.totalEngineMs.toFixed(1)} ms.</li>
        </ul>
      </section>
    </div>
  )
}
