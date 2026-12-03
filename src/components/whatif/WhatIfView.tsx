import { useMemo, useState, type ReactNode } from 'react'
import { cityNetwork } from '../../data/cityNetwork'
import { compareToReference, type CostAssumptions, type WhatIfOutcome, type WhatIfScenario } from '../../domain/whatif'
import { fromLocalInputValue, toLocalInputValue } from '../../domain/time'
import { usePlanner } from '../../state/PlannerContext'
import { useWhatIf, whatIfStore } from '../../state/whatIfStore'
import { fmtKm } from '../../utils/format'
import { FleetEditor } from '../fleet/FleetEditor'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { SampleBadge } from '../ui/DatasetNotice'
import { Select } from '../ui/Fields'
import { useOutcomes, useWhatIfBase } from './WhatIfParts'

const money = (n: number) => n.toFixed(2)
const signed = (n: number, digits = 1, unit = '') => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${Math.abs(n).toFixed(digits)}${unit}`

function CostField({ label, value, onChange }: { label: string; value: number | undefined; onChange: (n: number | undefined) => void }) {
  return (
    <label className="block text-[12px] text-ink-soft">
      {label}
      <input type="number" min={0} step="any" aria-label={label} placeholder="not set" className="mt-1 h-8 w-full rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
    </label>
  )
}

function Editor({ s }: { s: WhatIfScenario }) {
  const base = useWhatIfBase()
  const [showDeliveries, setShowDeliveries] = useState(false)
  const [timeError, setTimeError] = useState<string | null>(null)
  const set = (f: (x: WhatIfScenario) => WhatIfScenario) => whatIfStore.update(s.id, f)
  const setCost = (patch: Partial<CostAssumptions>) => set((x) => ({ ...x, costs: Object.fromEntries(Object.entries({ ...x.costs, ...patch }).filter(([, v]) => v !== undefined)) as CostAssumptions }))
  const setKm = (type: 'Van' | 'Truck', v: number | undefined) =>
    set((x) => {
      const km = { ...(x.costs.perKmByType ?? {}) }
      if (v === undefined) delete km[type]
      else km[type] = v
      const costs = { ...x.costs }
      if (Object.keys(km).length) costs.perKmByType = km
      else delete costs.perKmByType
      return { ...x, costs }
    })
  const open = base.deliveries.filter((d) => !d.completed)
  return (
    <section className="space-y-4 rounded-md border border-steel-200 bg-white p-4" aria-label={`Edit ${s.name}`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[200px] flex-1 text-[12px] text-ink-soft">Scenario name
          <input aria-label="Scenario name" className="mt-1 h-8 w-full rounded border border-steel-300 bg-white px-2 text-[13px] font-semibold text-ink" value={s.name} onChange={(e) => set((x) => ({ ...x, name: e.target.value }))} />
        </label>
        <label className="text-[12px] text-ink-soft">Demand multiplier
          <input type="number" min={0.1} max={10} step={0.1} aria-label="Demand multiplier" className="mt-1 h-8 w-[90px] rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink" value={s.demandFactor} onChange={(e) => set((x) => ({ ...x, demandFactor: Number(e.target.value) }))} />
        </label>
        <label className="text-[12px] text-ink-soft">Depot
          <Select aria-label="Depot" className="mt-1 w-[170px]" value={s.depotId} onChange={(e) => set((x) => ({ ...x, depotId: e.target.value }))}>
            {cityNetwork.nodes.filter((n) => n.kind === 'depot').map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
          </Select>
        </label>
        <label className="text-[12px] text-ink-soft">Departure
          <input type="datetime-local" aria-label="Scenario departure" className="mt-1 h-8 rounded border border-steel-300 bg-white px-2 text-[13px] text-ink" value={toLocalInputValue(s.startMs)} onChange={(e) => { const r = fromLocalInputValue(e.target.value); setTimeError(r.ok ? null : r.reason); if (r.ok) set((x) => ({ ...x, startMs: r.ms })) }} />
        </label>
      </div>
      {timeError && <p className="text-[12px] text-alert" role="alert">{timeError}</p>}

      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-[13px] font-bold text-ink">Fleet</h3>
          <FleetEditor label={`${s.name} `} vehicles={s.vehicles} onChange={(v) => set((x) => ({ ...x, vehicles: v }))} deliveries={base.deliveries.map((d) => ({ ...d, weightKg: Math.round(d.weightKg * s.demandFactor * 10) / 10 }))} />
        </div>
        <div>
          <h3 className="mb-1 text-[13px] font-bold text-ink">Operating cost assumptions</h3>
          <p className="mb-2 text-[11.5px] leading-snug text-ink-mute">Your own planning numbers in any currency. Leave blank to leave a component out. Orbit supplies no prices.</p>
          <div className="grid grid-cols-2 gap-2.5">
            <CostField label="Cost per km, Van" value={s.costs.perKmByType?.Van} onChange={(v) => setKm('Van', v)} />
            <CostField label="Cost per km, Truck" value={s.costs.perKmByType?.Truck} onChange={(v) => setKm('Truck', v)} />
            <CostField label="Fixed cost per dispatched vehicle" value={s.costs.fixedPerVehicle} onChange={(v) => setCost({ fixedPerVehicle: v })} />
            <CostField label="Cost per route hour" value={s.costs.hourly} onChange={(v) => setCost({ hourly: v })} />
            <CostField label="Cost per late delivery" value={s.costs.perLateDelivery} onChange={(v) => setCost({ perLateDelivery: v })} />
          </div>
        </div>
      </div>

      <div>
        <button className="flex items-center gap-1.5 text-[13px] font-bold text-ink" aria-expanded={showDeliveries} onClick={() => setShowDeliveries((v) => !v)}>
          <Icon name={showDeliveries ? 'chevron-down' : 'chevron-right'} size={14} /> Delivery edits ({Object.keys(s.deliveryEdits).length} changed)
        </button>
        {showDeliveries && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-[12.5px]">
              <thead className="text-[11.5px] text-ink-mute"><tr><th className="py-1 text-left font-semibold">Delivery</th><th className="px-2 text-right font-semibold">Weight (kg)</th><th className="px-2 text-left font-semibold">Priority</th><th className="px-2 font-semibold">Remove</th></tr></thead>
              <tbody>
                {open.map((d) => {
                  const e = s.deliveryEdits[d.id] ?? {}
                  const patch = (c: Partial<typeof e>) => set((x) => ({ ...x, deliveryEdits: { ...x.deliveryEdits, [d.id]: { ...x.deliveryEdits[d.id], ...c } } }))
                  return (
                    <tr key={d.id} className={`border-t border-steel-100 ${e.removed ? 'opacity-50' : ''}`}>
                      <td className="py-1 text-ink">{d.id} <span className="text-ink-mute">{d.recipient}</span></td>
                      <td className="px-2 text-right"><input type="number" min={1} aria-label={`${d.id} weight in this scenario`} className="h-7 w-[78px] rounded border border-steel-300 px-1.5 text-right tabular-nums" value={e.weightKg ?? Math.round(d.weightKg * s.demandFactor * 10) / 10} onChange={(ev) => patch({ weightKg: Number(ev.target.value) })} /></td>
                      <td className="px-2"><Select aria-label={`${d.id} priority in this scenario`} className="w-[96px]" value={e.priority ?? d.priority} onChange={(ev) => patch({ priority: ev.target.value as 'high' | 'medium' | 'low' })}><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></Select></td>
                      <td className="px-2 text-center"><input type="checkbox" aria-label={`Remove ${d.id} from this scenario`} checked={!!e.removed} onChange={(ev) => patch({ removed: ev.target.checked })} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <Button size="sm" className="mt-2" onClick={() => set((x) => ({ ...x, deliveryEdits: {} }))}>Clear delivery edits</Button>
          </div>
        )}
      </div>
    </section>
  )
}

function Cell({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <td className={`px-3 py-1.5 text-right tabular-nums ${strong ? 'font-bold text-ink' : 'text-ink-soft'}`}>{children}</td>
}

function Comparison({ outcomes, referenceId }: { outcomes: WhatIfOutcome[]; referenceId: string | null }) {
  const deltas = useMemo(() => (referenceId ? compareToReference(outcomes, referenceId) : []), [outcomes, referenceId])
  const rows: { label: string; get: (o: Extract<WhatIfOutcome, { ok: true }>) => string; delta?: (d: (typeof deltas)[number]) => string }[] = [
    { label: 'Configured fleet', get: (o) => `${o.metrics.vehiclesConfigured} (${Object.entries(o.scenario.vehicles.reduce<Record<string, number>>((a, v) => ({ ...a, [v.type]: (a[v.type] ?? 0) + 1 }), {})).map(([t, n]) => `${n} ${t.toLowerCase()}`).join(', ')})` },
    { label: 'Vehicles used', get: (o) => String(o.metrics.vehiclesUsed), delta: (d) => signed(d.vehiclesUsed, 0) },
    { label: 'Fleet capacity', get: (o) => `${Math.round(o.metrics.fleetCapacityKg)} kg` },
    { label: 'Total delivery weight', get: (o) => `${Math.round(o.metrics.totalWeightKg)} kg` },
    { label: 'Deliveries served', get: (o) => `${o.metrics.served} of ${o.metrics.openDeliveries}`, delta: (d) => signed(d.served, 0) },
    { label: 'Deliveries unassigned', get: (o) => String(o.metrics.unassigned), delta: (d) => signed(d.unassigned, 0) },
    { label: 'Total distance', get: (o) => fmtKm(o.metrics.distanceKm), delta: (d) => `${signed(d.distanceKm, 1, ' km')}${d.distancePct !== null ? ` (${signed(d.distancePct, 1, '%')})` : ''}` },
    { label: 'Driving time', get: (o) => `${Math.round(o.metrics.drivingMin)} min` },
    { label: 'Service time', get: (o) => `${Math.round(o.metrics.serviceMin)} min` },
    { label: 'Capacity utilization', get: (o) => `${Math.round(o.metrics.utilization * 100)}%` },
    { label: 'Capacity respected', get: (o) => (o.metrics.capacityFeasible ? 'Yes' : 'No') },
    { label: 'Est. late / at risk', get: (o) => (o.metrics.risk.withDeadline === 0 ? 'no deadlines' : `${o.metrics.risk.late} / ${o.metrics.risk.atRisk}`), delta: (d) => (d.late === 0 ? '' : signed(d.late, 0) + ' late') },
    { label: 'Estimated operating cost', get: (o) => (o.metrics.cost.available ? money(o.metrics.cost.cost.total) : o.metrics.cost.reason.startsWith('No cost') ? 'not configured' : `incomplete: ${o.metrics.cost.reason.replace('Cost per km is missing for ', 'missing per-km for ').replace(', which this plan uses.', '')}`), delta: (d) => (d.cost === null ? '' : signed(d.cost, 2)) },
  ]
  return (
    <section aria-label="Scenario comparison" className="overflow-x-auto rounded-md border border-steel-200 bg-white">
      <table className="w-full min-w-[560px] border-collapse text-[12.5px]">
        <caption className="sr-only">Side-by-side comparison of scenarios, computed by the routing engine</caption>
        <thead className="bg-steel-50 text-[11.5px] text-ink-mute">
          <tr>
            <th className="px-3 py-2 text-left font-semibold">Metric</th>
            {outcomes.map((o) => (
              <th key={o.scenario.id} className="px-3 text-right font-semibold">
                <span className="text-[12.5px] text-ink">{o.scenario.name}</span>
                {o.scenario.id === referenceId && <span className="ml-1"><Chip tone="ready">Reference</Chip></span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-steel-100">
              <th scope="row" className="px-3 py-1.5 text-left font-semibold text-ink-soft">{r.label}</th>
              {outcomes.map((o) => {
                if (!o.ok) return <Cell key={o.scenario.id}>invalid</Cell>
                const d = deltas.find((x) => x.scenarioId === o.scenario.id)
                const dt = d && r.delta ? r.delta(d) : ''
                return (
                  <Cell key={o.scenario.id} strong>
                    {r.get(o)}
                    {dt && <span className="block text-[11px] font-normal text-ink-mute">{dt} vs reference</span>}
                  </Cell>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {deltas.filter((d) => d.note).map((d) => (
        <p key={d.scenarioId} className="border-t border-steel-100 bg-butter-soft px-3 py-2 text-[12px] text-ink" role="note">
          <span className="font-bold">{outcomes.find((o) => o.scenario.id === d.scenarioId)?.scenario.name}:</span> {d.note}
        </p>
      ))}
      <p className="border-t border-steel-100 px-3 py-2 text-[11.5px] leading-snug text-ink-mute">All figures come from running the routing engine on each scenario's own copy of the inputs. Costs are estimates from the assumptions entered above, not invoices. Times assume road-class speeds and no live traffic.</p>
    </section>
  )
}

export function WhatIfView() {
  const p = usePlanner()
  const w = useWhatIf()
  const outcomes = useOutcomes()
  const selected = w.scenarios.find((s) => s.id === w.selectedId)
  const selectedOutcome = outcomes.find((o) => o.scenario.id === w.selectedId)
  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[1040px] space-y-5 px-5 py-6 lg:px-8">
        <header>
          <div className="flex flex-wrap items-center gap-2.5"><h2 className="text-[20px] font-extrabold tracking-tight text-ink">What-If Decision Lab</h2><SampleBadge /><Chip tone="warn">Planning estimates</Chip></div>
          <p className="mt-1 max-w-3xl text-[13.5px] leading-relaxed text-ink-soft">Change the fleet, demand or cost assumptions in a scenario and compare the real engine's results side by side. Your planner inputs are not changed.</p>
        </header>

        {!w.base || !selected ? (
          <div className="rounded-md border border-steel-200 bg-white p-5">
            <p className="text-[13px] text-ink-soft">The lab starts with a copy of your current planner inputs ({p.vehicles.length} vehicles, {p.deliveries.filter((d) => !d.completed).length} open deliveries).</p>
            <Button className="mt-3" variant="primary" icon={<Icon name="whatif" size={13} />} onClick={() => whatIfStore.init({ network: cityNetwork, depotId: p.depotId, deliveries: p.deliveries, vehicles: p.vehicles, startMs: p.startMs })}>Start from current inputs</Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Scenarios">
              {w.scenarios.map((s) => (
                <button key={s.id} role="tab" aria-selected={w.selectedId === s.id} onClick={() => whatIfStore.select(s.id)} className={`rounded border px-3 py-1.5 text-[13px] font-semibold ${w.selectedId === s.id ? 'border-cobalt-dark/40 bg-lav-soft text-ink' : 'border-steel-300 bg-white text-ink-soft hover:bg-steel-50'}`}>{s.name}</button>
              ))}
              <Button size="sm" onClick={() => whatIfStore.add()} disabled={w.scenarios.length >= 6}>Add scenario</Button>
            </div>
            <Editor s={selected} />
            {selectedOutcome && !selectedOutcome.ok && (
              <div className="rounded-md border border-alert/30 bg-alert-tint p-3 text-[12.5px] text-alert" role="alert">
                <div className="flex items-center gap-1.5 font-bold"><Icon name="x-circle" size={14} /> This scenario cannot be planned yet</div>
                <ul className="mt-1 list-disc pl-5 text-ink">{selectedOutcome.issues.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            )}
            <Comparison outcomes={outcomes} referenceId={w.referenceId} />
          </>
        )}
      </div>
    </div>
  )
}
