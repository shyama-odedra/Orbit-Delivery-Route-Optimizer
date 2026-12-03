import type { ReactNode } from 'react'
import type { EngineEvent } from '../../engine'
import { STAGE_LABEL, nodeName, usePlanner, vehicleColor } from '../../state/PlannerContext'
import { fmtKg, fmtKm, fmtPct } from '../../utils/format'
import { Chip } from '../ui/Chip'
import { DatasetNotice } from '../ui/DatasetNotice'
import { Meter } from '../ui/Meter'
import { DecisionTrace, UnassignedReasons } from '../results/Fairness'
import { SelectedDelivery } from '../results/ResultsPanel'
import { RouteEtaSection } from '../results/EtaPanel'
import { NO_TELEMETRY_STATUS } from '../../location/vehicleTelemetry'

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-steel-200 px-4 py-3.5">
    <h3 className="mb-2 text-[12.5px] font-bold text-ink">{title}</h3>
    {children}
  </section>
)

const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">{children}</p>

// ---------------------------------------------------------------------------
// Dispatch and Deliveries: why was this delivery given to that vehicle?
// ---------------------------------------------------------------------------

export function DispatchInspector() {
  const p = usePlanner()
  const result = p.result
  if (!result) return <Empty>No plan for the current inputs. Run optimization to see assignments and the reasons behind them.</Empty>

  const plan = result.optimized
  const delivery = p.selectedDeliveryId ? p.deliveryById.get(p.selectedDeliveryId) : undefined

  if (delivery) {
    const trace = result.assignmentTrace.find((t) => t.deliveryId === delivery.id)
    const unassigned = plan.unassigned.find((u) => u.deliveryId === delivery.id)
    const baselineRoute = result.baseline.routes.find((r) => r.stopIds.includes(delivery.id))
    return (
      <div>
        <SelectedDelivery />
        {trace ? (
          <Block title="Why this assignment">
            <DecisionTrace trace={trace} />
          </Block>
        ) : delivery.completed ? (
          <Block title="Not planned">
            <p className="text-[12.5px] text-ink-soft">This delivery is already completed, so the engine did not plan it.</p>
          </Block>
        ) : unassigned ? (
          <Block title="Why it is not assigned">
            <p className="text-[12.5px] leading-snug text-ink-soft">{unassigned.message}</p>
          </Block>
        ) : null}
        {!delivery.completed && (
          <Block title="Baseline for comparison">
            <p className="text-[12.5px] text-ink-soft">
              {baselineRoute
                ? `First-come, first-served would give it to ${baselineRoute.vehicleId}.`
                : result.baseline.unassigned.find((u) => u.deliveryId === delivery.id)?.message ?? 'Not part of the baseline plan.'}
            </p>
          </Block>
        )}
      </div>
    )
  }

  const route = p.selectedVehicleId ? plan.routes.find((r) => r.vehicleId === p.selectedVehicleId) : undefined
  if (route) {
    const traces = new Map(result.assignmentTrace.map((t) => [t.deliveryId, t]))
    return (
      <div>
        <Block title={`${route.vehicleId} assignment`}>
          <div className="flex items-baseline justify-between text-[12.5px]">
            <span className="text-ink-soft">Capacity used</span>
            <span className="font-bold tabular-nums text-ink">
              {fmtKg(route.loadKg)} of {fmtKg(route.capacityKg)} ({fmtPct(route.utilization)})
            </span>
          </div>
          <div className="my-1.5">
            <Meter value={route.utilization} color={vehicleColor(route.vehicleId)} height={6} />
          </div>
          <p className="text-[12px] text-ink-mute">
            {fmtKg(Math.max(0, route.capacityKg - route.loadKg))} remaining. {route.stopIds.length} deliveries, {fmtKm(route.distanceKm)}.
          </p>
        </Block>
        <Block title="Deliveries on this vehicle">
          <ol className="-mx-2">
            {route.stopIds.map((id, i) => {
              const d = p.deliveryById.get(id)
              const t = traces.get(id)
              return (
                <li key={id}>
                  <button onClick={() => p.selectDelivery(id)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-steel-50">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">
                        {i + 1}. {d ? nodeName(d.nodeId) : id}
                      </span>
                      <span className="text-[11.5px] tabular-nums text-ink-mute">{d ? fmtKg(d.weightKg) : ''}</span>
                    </span>
                    {t && <span className="block text-[11.5px] text-ink-mute">Assigned #{t.order}, added {t.extraKm === null ? '' : fmtKm(t.extraKm)} when placed</span>}
                  </button>
                </li>
              )
            })}
          </ol>
        </Block>
        <RouteEtaSection vehicleId={route.vehicleId} />
      </div>
    )
  }

  return (
    <div>
      <Block title="Assignment overview">
        <p className="text-[12.5px] leading-snug text-ink-soft">
          {plan.metrics.deliveriesAssigned} of {plan.metrics.deliveriesAssigned + plan.metrics.deliveriesUnassigned} open deliveries have a vehicle. Select a delivery or a vehicle to see the capacity checks behind each decision.
        </p>
      </Block>
      <div className="p-4">
        <UnassignedReasons plan={plan} deliveryById={p.deliveryById} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Optimization Lab
// ---------------------------------------------------------------------------

const STAGE_EXPLANATION: Record<string, string> = {
  analyze:
    'Checks every input before planning: ids are unique, weights and capacities are positive finite numbers, and every destination exists on the network. Invalid input stops the run with a list of every problem found.',
  paths:
    "Dijkstra's algorithm finds the shortest road distance from the depot and from every stop to every other stop. It answers point-to-point questions only. It does not decide which vehicle carries what, or in which order stops are visited.",
  assign:
    'Baseline: deliveries in the order received, filling vehicles in fleet order. Orbit: high priority first, then heaviest; each delivery goes to the vehicle (with capacity left) and route position where it adds the least distance.',
  sequence:
    '2-opt reverses a section of one route when that makes the route shorter, and repeats until no reversal helps. It never moves a delivery to a different vehicle.',
  ready:
    'Compares the plans. A percentage saving is only quoted when both plans serve exactly the same deliveries and respect capacity.',
}

function EventDetails({ e }: { e: EngineEvent }) {
  const rows: [string, string][] = [
    ['Event', `#${e.seq + 1}`],
    ['Measured at', `+${e.atMs.toFixed(2)} ms into the run`],
    ['Kind', e.kind],
    ...(e.stage ? ([['Stage', STAGE_LABEL[e.stage]]] as [string, string][]) : []),
    ...(e.vehicleId ? ([['Vehicle', e.vehicleId]] as [string, string][]) : []),
    ...(e.deliveryId ? ([['Delivery', e.deliveryId]] as [string, string][]) : []),
    ...Object.entries(e.data ?? {}).map(([k, v]) => [k, String(v)] as [string, string]),
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12.5px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-mute">{k}</dt>
          <dd className="break-words text-right font-semibold tabular-nums text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function LabInspector() {
  const p = usePlanner()
  const result = p.result
  const event = result && p.selectedEventSeq !== null ? result.events.find((e) => e.seq === p.selectedEventSeq) : undefined
  return (
    <div>
      {event ? (
        <>
          <Block title="Selected event">
            <p className="mb-2.5 text-[13px] leading-snug text-ink">{event.message}</p>
            <EventDetails e={event} />
          </Block>
          {event.stage && (
            <Block title={`About: ${STAGE_LABEL[event.stage]}`}>
              <p className="text-[12.5px] leading-relaxed text-ink-soft">{STAGE_EXPLANATION[event.stage]}</p>
            </Block>
          )}
        </>
      ) : (
        <Empty>Select a stage on the left, or an event in the timeline, to see exactly what the engine did there.</Empty>
      )}
      <Block title="Three different problems">
        <dl className="space-y-2.5 text-[12.5px] leading-snug text-ink-soft">
          <div>
            <dt className="font-bold text-ink">Shortest path between two places</dt>
            <dd>Solved by Dijkstra. One pair of locations, one answer.</dd>
          </div>
          <div>
            <dt className="font-bold text-ink">Multi-stop route for one vehicle</dt>
            <dd>Choosing the order of stops. Orbit uses cheapest insertion, then 2-opt. These are heuristics: they find good routes, not guaranteed best ones.</dd>
          </div>
          <div>
            <dt className="font-bold text-ink">Multi-vehicle dispatch plan</dt>
            <dd>Choosing which vehicle takes which delivery within capacity. Dijkstra alone does not solve this.</dd>
          </div>
        </dl>
      </Block>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Settings: what this build is and is not
// ---------------------------------------------------------------------------

export function LimitationsPanel() {
  return (
    <div>
      <Block title="Data">
        <DatasetNotice />
      </Block>
      <Block title="What is not available">
        <ul className="space-y-2 text-[12.5px] leading-snug text-ink-soft">
          <li>
            <Chip tone="neutral">No live traffic</Chip> <span className="block pt-1">Travel times come from fixed road-class speeds. No traffic source is configured.</span>
          </li>
          <li>
            <Chip tone="neutral">No vehicle GPS</Chip>{' '}
            <span className="block pt-1">{NO_TELEMETRY_STATUS.connected ? '' : NO_TELEMETRY_STATUS.reason}</span>
          </li>
          <li>
            <Chip tone="neutral">Schematic map</Chip>{' '}
            <span className="block pt-1">Node positions are map units, not latitude and longitude, so a real GPS position cannot be placed on it.</span>
          </li>
        </ul>
      </Block>
    </div>
  )
}
