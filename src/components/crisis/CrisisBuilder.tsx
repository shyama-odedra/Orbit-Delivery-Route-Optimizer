import { useMemo, useState, type ReactNode } from 'react'
import { cityNetwork } from '../../data/cityNetwork'
import { suggestDeviationNode, type Disruption } from '../../domain/reoptimize'
import { buildUrgentDelivery, describeImpact } from '../../domain/scenario'
import { nodeName, usePlanner } from '../../state/PlannerContext'
import { crisisStore, useCrisis } from '../../state/crisisStore'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { NumberField, Select } from '../ui/Fields'
import { plannerDispatchState } from './dispatchState'

type Kind = Disruption['kind']
const KINDS: { value: Kind; label: string }[] = [
  { value: 'breakdown', label: 'Vehicle breakdown' },
  { value: 'vehicle-unavailable', label: 'Vehicle temporarily unavailable' },
  { value: 'capacity-reduction', label: 'Vehicle capacity reduction' },
  { value: 'urgent-delivery', label: 'Urgent delivery' },
  { value: 'cancellation', label: 'Delivery cancellation' },
  { value: 'demand-increase', label: 'Delivery demand increase' },
  { value: 'deviation', label: 'Route deviation (simulated)' },
  { value: 'road-closure', label: 'Road closure' },
]

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-[12px] text-ink-soft">
    <span className="mb-1 block font-semibold text-ink">{label}</span>
    {children}
  </label>
)

/** Explorer for the Crisis Simulator: start a session, choose an event, see what it touches, run it. */
export function CrisisBuilder() {
  const p = usePlanner()
  const c = useCrisis()
  const snapshot = plannerDispatchState(p)
  const [kind, setKind] = useState<Kind>('breakdown')
  const [atMin, setAtMin] = useState(30)
  const [vehicleId, setVehicleId] = useState('')
  const [deliveryId, setDeliveryId] = useState('')
  const [capacity, setCapacity] = useState(100)
  const [factor, setFactor] = useState(1.5)
  const [allDemand, setAllDemand] = useState(true)
  const [nodeId, setNodeId] = useState('')
  const [urgentKg, setUrgentKg] = useState(25)
  const [urgentDeadlineMin, setUrgentDeadlineMin] = useState('')
  const [edgeId, setEdgeId] = useState('')

  const state = c.session?.current ?? null
  const routeVehicles = state?.plan.routes.map((r) => r.vehicleId) ?? []
  const availableVehicles = state?.vehicles.filter((v) => v.available !== false).map((v) => v.id) ?? []
  const vehicleOptions = kind === 'deviation' ? routeVehicles.filter((id) => availableVehicles.includes(id)) : availableVehicles
  const vid = vehicleOptions.includes(vehicleId) ? vehicleId : vehicleOptions[0] ?? ''
  const openDeliveries = state?.deliveries.filter((d) => !d.completed) ?? []
  const did = openDeliveries.some((d) => d.id === deliveryId) ? deliveryId : openDeliveries[0]?.id ?? ''
  const localities = cityNetwork.nodes.filter((n) => n.kind === 'locality')
  const nid = localities.some((n) => n.id === nodeId) ? nodeId : localities[0]?.id ?? ''
  const usedEdges = useMemo(() => {
    if (!state) return []
    const seen = new Map<string, string>()
    for (const r of state.plan.routes)
      for (let i = 1; i < r.nodePath.length; i++) {
        const e = state.network.edges.find((x) => (x.from === r.nodePath[i - 1] && x.to === r.nodePath[i]) || (x.to === r.nodePath[i - 1] && x.from === r.nodePath[i]))
        if (e) seen.set(e.id, `${nodeName(e.from)} to ${nodeName(e.to)} (${e.kind})`)
      }
    return [...seen.entries()]
  }, [state])
  const eid = usedEdges.some(([id]) => id === edgeId) ? edgeId : usedEdges[0]?.[0] ?? ''
  const offNode = state && kind === 'deviation' && vid ? suggestDeviationNode(state, vid, atMin) : null

  const disruption: Disruption | null = useMemo(() => {
    if (!state) return null
    switch (kind) {
      case 'breakdown': return vid ? { kind, vehicleId: vid } : null
      case 'vehicle-unavailable': return vid ? { kind, vehicleId: vid, reason: 'temporarily unavailable' } : null
      case 'capacity-reduction': return vid ? { kind, vehicleId: vid, newCapacityKg: capacity } : null
      case 'urgent-delivery': {
        const dl = urgentDeadlineMin !== '' && Number.isFinite(Number(urgentDeadlineMin)) ? new Date(state.startMs + (atMin + Number(urgentDeadlineMin)) * 60_000).toISOString() : undefined
        return nid ? { kind, delivery: buildUrgentDelivery(state, { nodeId: nid, weightKg: urgentKg, deadline: dl }) } : null
      }
      case 'cancellation': return did ? { kind, deliveryId: did } : null
      case 'demand-increase': return { kind, factor, deliveryId: allDemand ? undefined : did }
      case 'deviation': return vid && offNode ? { kind, vehicleId: vid, offRouteNodeId: offNode } : null
      case 'road-closure': return eid ? { kind, edgeId: eid } : null
    }
  }, [state, kind, vid, capacity, nid, urgentKg, urgentDeadlineMin, did, factor, allDemand, offNode, eid, atMin])

  const impact = useMemo(() => {
    if (!state || !disruption) return []
    try {
      return describeImpact(state, disruption, atMin)
    } catch {
      return []
    }
  }, [state, disruption, atMin])

  if (!c.session) {
    return (
      <div className="space-y-3 p-4">
        <p className="text-[12.5px] leading-relaxed text-ink-soft">A scenario works on a frozen copy of your current plan. The planner, its plan and its inputs are never changed by anything you do here.</p>
        <Button variant="primary" disabled={!snapshot} icon={<Icon name="crisis" size={13} />} onClick={() => snapshot && crisisStore.start(snapshot)}>
          Start from current plan
        </Button>
        {!snapshot && <p className="text-[12px] text-ink-mute">There is no plan for the current inputs. Run optimization in the Map view first.</p>}
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4">
      <Field label="Event">
        <Select aria-label="Event type" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label}</option>
          ))}
        </Select>
      </Field>
      <Field label="Minutes after the plan started or was last re-planned">
        <input type="number" min={0} aria-label="Event time in minutes" className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20" value={atMin} onChange={(e) => setAtMin(Number(e.target.value))} />
      </Field>

      {(kind === 'breakdown' || kind === 'vehicle-unavailable' || kind === 'capacity-reduction' || kind === 'deviation') && (
        <Field label="Vehicle">
          <Select aria-label="Affected vehicle" value={vid} onChange={(e) => setVehicleId(e.target.value)}>
            {vehicleOptions.map((id) => <option key={id} value={id}>{id}</option>)}
          </Select>
        </Field>
      )}
      {kind === 'capacity-reduction' && (
        <Field label="New capacity">
          <NumberField aria-label="New capacity in kilograms" value={capacity} suffix="kg" onValue={setCapacity} />
        </Field>
      )}
      {kind === 'urgent-delivery' && (
        <>
          <Field label="Destination">
            <Select aria-label="Urgent delivery destination" value={nid} onChange={(e) => setNodeId(e.target.value)}>
              {localities.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </Select>
          </Field>
          <Field label="Weight">
            <NumberField aria-label="Urgent delivery weight in kilograms" value={urgentKg} suffix="kg" onValue={setUrgentKg} />
          </Field>
          <Field label="Deadline, minutes after the event (optional)">
            <input type="number" min={0} aria-label="Urgent deadline in minutes" className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink" value={urgentDeadlineMin} onChange={(e) => setUrgentDeadlineMin(e.target.value)} />
          </Field>
        </>
      )}
      {(kind === 'cancellation' || (kind === 'demand-increase' && !allDemand)) && (
        <Field label="Delivery">
          <Select aria-label="Affected delivery" value={did} onChange={(e) => setDeliveryId(e.target.value)}>
            {openDeliveries.map((d) => <option key={d.id} value={d.id}>{d.id} - {nodeName(d.nodeId)} ({d.weightKg} kg)</option>)}
          </Select>
        </Field>
      )}
      {kind === 'demand-increase' && (
        <>
          <label className="flex items-center gap-2 text-[12.5px] text-ink-soft">
            <input type="checkbox" checked={allDemand} onChange={(e) => setAllDemand(e.target.checked)} /> Every open delivery
          </label>
          <Field label="Weight multiplier">
            <input type="number" min={1.01} max={10} step={0.05} aria-label="Demand multiplier" className="h-8 w-full rounded border border-steel-300 bg-white px-2 text-right text-[13px] tabular-nums text-ink" value={factor} onChange={(e) => setFactor(Number(e.target.value))} />
          </Field>
        </>
      )}
      {kind === 'deviation' && (
        <p className="rounded bg-butter-soft px-2 py-1.5 text-[12px] leading-snug text-ink" role="note">
          {offNode ? `Simulates ${vid} at ${nodeName(offNode)}, a node next to it that is off its planned path.` : 'No off-route node is next to this vehicle at that time.'} This is a scenario action, not GPS.
        </p>
      )}
      {kind === 'road-closure' && (
        <Field label="Road (only roads the current routes use are listed)">
          <Select aria-label="Road to close" value={eid} onChange={(e) => setEdgeId(e.target.value)}>
            {usedEdges.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </Select>
        </Field>
      )}

      <section aria-label="What will change" className="rounded-md bg-steel-50 p-3">
        <h3 className="mb-1 text-[12.5px] font-bold text-ink">What will change</h3>
        {impact.length === 0 ? <p className="text-[12px] text-ink-mute">Choose the event details above.</p> : (
          <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-ink-soft">
            {impact.map((l) => <li key={l}>{l}</li>)}
          </ul>
        )}
      </section>

      <Button variant="primary" className="w-full" disabled={!disruption} icon={<Icon name="play" size={13} />} onClick={() => disruption && crisisStore.apply(disruption, atMin)}>
        Run simulation
      </Button>
      {c.lastError && (
        <div className="rounded-md border border-alert/30 bg-alert-tint p-2.5 text-[12px] leading-snug text-alert" role="alert">
          <div className="flex items-center gap-1.5 font-bold"><Icon name="x-circle" size={14} /> {c.lastError.error}</div>
          <ul className="mt-1 list-disc pl-5 text-ink">{c.lastError.issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </div>
      )}
    </div>
  )
}
