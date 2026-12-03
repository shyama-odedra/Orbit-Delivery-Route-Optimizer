import type { ReactNode } from 'react'
import { STAGE_LABEL, nodeName, usePlanner, vehicleColor, vehicleDash } from '../../state/PlannerContext'
import { settingsStore, useSettings, type MotionPreference } from '../../state/settings'
import { NO_TELEMETRY_STATUS } from '../../location/vehicleTelemetry'
import { exportRoutesCsv, exportSummaryJson } from '../../utils/export'
import { fmtKg, fmtKm, fmtPct } from '../../utils/format'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { DatasetNotice } from '../ui/DatasetNotice'
import { Icon } from '../ui/Icon'
import { Meter } from '../ui/Meter'
import { Segmented } from '../ui/Segmented'
import type { OptimizationStage } from '../../engine'

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-steel-200 px-4 py-3.5">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-[12.5px] font-bold text-ink">{title}</h3>
        {aside && <span className="text-[12px] text-ink-mute">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">{children}</p>

/** A short sample of a route's line style, so colour is never the only cue. */
function LineSwatch({ id }: { id: string }) {
  return (
    <svg width="34" height="10" viewBox="0 0 34 10" aria-hidden className="shrink-0">
      <line x1="1" y1="5" x2="33" y2="5" stroke="#29263D" strokeWidth="8" strokeLinecap="round" />
      <line x1="1" y1="5" x2="33" y2="5" stroke={vehicleColor(id)} strokeWidth="5" strokeLinecap="butt" strokeDasharray={vehicleDash(id) || undefined} />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Vehicles (Dispatch, Fleet)
// ---------------------------------------------------------------------------

export function VehicleList() {
  const p = usePlanner()
  return (
    <ul>
      {p.vehicles.map((v) => {
        const route = p.plan?.routes.find((r) => r.vehicleId === v.id)
        const selected = p.selectedVehicleId === v.id
        return (
          <li key={v.id}>
            <button
              disabled={!route}
              onClick={() => p.selectRoute(selected ? null : v.id)}
              aria-pressed={selected}
              className={`block w-full border-l-2 px-4 py-2.5 text-left transition-colors disabled:cursor-default ${
                selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent hover:bg-steel-50 disabled:hover:bg-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LineSwatch id={v.id} />
                <span className="text-[13px] font-bold text-ink">{v.id}</span>
                <span className="flex-1 text-[12px] text-ink-mute">{v.type}</span>
                {route ? (
                  <span className="text-[12px] tabular-nums text-ink-soft">{route.stopIds.length} stops</span>
                ) : (
                  <Chip>{p.plan ? 'Not used' : 'No plan'}</Chip>
                )}
              </span>
              <span className="mt-1.5 flex items-center gap-2">
                <span className="flex-1">
                  <Meter value={route ? route.utilization : 0} color={vehicleColor(v.id)} height={6} />
                </span>
                <span className="w-[92px] text-right text-[11.5px] tabular-nums text-ink-mute">
                  {route ? `${fmtKg(route.loadKg)} / ${fmtKg(v.capacityKg)}` : `0 / ${fmtKg(v.capacityKg)}`}
                </span>
              </span>
              {route && (
                <span className="mt-0.5 block text-[11.5px] tabular-nums text-ink-mute">
                  {fmtKg(Math.max(0, route.capacityKg - route.loadKg))} room left, {fmtPct(route.utilization)} used
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function DispatchExplorer() {
  const p = usePlanner()
  if (!p.result) return <Empty>No plan for the current inputs. Run optimization to see which vehicle takes each delivery.</Empty>
  const plan = p.result.optimized
  return (
    <div>
      <Section title="Vehicles" aside={`${plan.routes.length} of ${p.vehicles.length} used`}>
        <p className="text-[12px] text-ink-mute">Select a vehicle to see its deliveries and the capacity checks behind them.</p>
      </Section>
      <VehicleList />
      <Section title="Unassigned" aside={String(plan.unassigned.length)}>
        {plan.unassigned.length === 0 ? (
          <p className="text-[12.5px] text-ink-soft">Every open delivery has a vehicle.</p>
        ) : (
          <ul className="-mx-2">
            {plan.unassigned.map((u) => {
              const d = p.deliveryById.get(u.deliveryId)
              const selected = p.selectedDeliveryId === u.deliveryId
              return (
                <li key={u.deliveryId}>
                  <button
                    onClick={() => p.selectDelivery(selected ? null : u.deliveryId)}
                    aria-pressed={selected}
                    className={`block w-full rounded px-2 py-1.5 text-left hover:bg-steel-50 ${selected ? 'bg-cobalt-tint' : ''}`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12.5px] font-semibold text-ink">{d ? nodeName(d.nodeId) : u.deliveryId}</span>
                      <span className="text-[11.5px] tabular-nums text-ink-mute">{fmtKg(u.weightKg)}</span>
                    </span>
                    <span className="block text-[11.5px] text-alert">{reasonLabel(u.code)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Section>
    </div>
  )
}

function reasonLabel(code: string): string {
  switch (code) {
    case 'exceeds-all-capacities':
      return 'Heavier than every vehicle'
    case 'insufficient-remaining-capacity':
      return 'No vehicle had room left'
    case 'baseline-forward-only':
      return 'Baseline never goes back'
    case 'unreachable':
      return 'Not reachable by road'
    case 'no-vehicles':
      return 'No vehicles'
    default:
      return code
  }
}

export function FleetExplorer() {
  return (
    <div>
      <Section title="Vehicles">
        <p className="text-[12px] text-ink-mute">Select a vehicle to highlight its route.</p>
      </Section>
      <VehicleList />
      <Section title="Vehicle GPS">
        <p className="flex items-start gap-2 text-[12.5px] leading-snug text-ink-soft">
          <Icon name="info" size={14} className="mt-0.5 shrink-0 text-cobalt" />
          <span>
            <span className="font-bold text-ink">Not connected.</span> {NO_TELEMETRY_STATUS.connected ? '' : NO_TELEMETRY_STATUS.reason}
          </span>
        </p>
      </Section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function RoutesExplorer() {
  const p = usePlanner()
  if (!p.result || !p.plan) return <Empty>No routes yet. Run optimization to build them.</Empty>
  return (
    <div>
      <Section title="Plan shown">
        <Segmented
          ariaLabel="Plan shown on map"
          size="sm"
          value={p.mapMode}
          onChange={p.setMapMode}
          options={[
            { value: 'optimized', label: 'Optimized' },
            { value: 'baseline', label: 'Baseline' },
          ]}
        />
        <p className="mt-2 text-[12px] leading-snug text-ink-mute">
          {p.mapMode === 'optimized' ? 'Cheapest-insertion routes after 2-opt.' : 'Orders dispatched as received, no re-sequencing. Drawn dashed.'}
        </p>
      </Section>
      <ul>
        {p.plan.routes.map((r) => {
          const selected = p.selectedVehicleId === r.vehicleId
          const hidden = p.hiddenRoutes.includes(r.vehicleId)
          return (
            <li key={r.vehicleId} className={`flex items-stretch border-l-2 ${selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent'}`}>
              <button onClick={() => p.selectRoute(selected ? null : r.vehicleId)} aria-pressed={selected} className="min-w-0 flex-1 px-4 py-2.5 text-left hover:bg-steel-50">
                <span className="flex items-center gap-2.5">
                  <LineSwatch id={r.vehicleId} />
                  <span className="text-[13px] font-bold text-ink">{r.vehicleId}</span>
                  <span className="flex-1 text-right text-[12.5px] font-semibold tabular-nums text-ink">{fmtKm(r.distanceKm)}</span>
                </span>
                <span className="mt-0.5 block text-[11.5px] text-ink-mute">
                  {r.stopIds.length} stops, {fmtKg(r.loadKg)} of {fmtKg(r.capacityKg)}
                </span>
              </button>
              <button
                onClick={() => p.toggleRoute(r.vehicleId)}
                aria-label={hidden ? `Show ${r.vehicleId} route` : `Hide ${r.vehicleId} route`}
                aria-pressed={hidden}
                title={hidden ? 'Show route' : 'Hide route'}
                className="flex w-10 items-center justify-center text-[11.5px] font-semibold text-ink-mute hover:bg-steel-50 hover:text-ink"
              >
                {hidden ? 'Show' : 'Hide'}
              </button>
            </li>
          )
        })}
      </ul>
      {p.plan.unassignedIds.length > 0 && (
        <Section title="Not on any route">
          <p className="text-[12.5px] text-ink-soft">{p.plan.unassignedIds.length} deliveries. See Dispatch for the reasons.</p>
        </Section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Optimization Lab
// ---------------------------------------------------------------------------

const STAGES: OptimizationStage[] = ['analyze', 'paths', 'assign', 'sequence', 'ready']

export function LabExplorer() {
  const p = usePlanner()
  const result = p.result
  if (!result) return <Empty>No run recorded. Run optimization to inspect each stage of the engine.</Empty>
  const focus = p.selectedEventSeq === null ? null : result.events.find((e) => e.seq === p.selectedEventSeq)?.stage ?? null
  return (
    <div>
      <Section title="Engine stages" aside={`${result.totalEngineMs.toFixed(1)} ms`}>
        <p className="text-[12px] text-ink-mute">Select a stage to jump to its first recorded event.</p>
      </Section>
      <ol>
        {STAGES.map((stage, i) => {
          const first = result.events.find((e) => e.stage === stage)
          const end = result.events.find((e) => e.stage === stage && e.kind === 'stage-end')
          const count = result.events.filter((e) => e.stage === stage).length
          const active = focus === stage
          return (
            <li key={stage}>
              <button
                onClick={() => first && p.selectEvent(first)}
                aria-current={active ? 'true' : undefined}
                className={`flex w-full items-center gap-3 border-l-2 px-4 py-2.5 text-left transition-colors ${active ? 'border-cobalt bg-cobalt-tint' : 'border-transparent hover:bg-steel-50'}`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-ink text-[11px] font-bold text-ink">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink">{STAGE_LABEL[stage]}</span>
                  <span className="block text-[11.5px] tabular-nums text-ink-mute">
                    {count} events{end ? `, ${Number(end.data?.durationMs ?? 0).toFixed(2)} ms` : ''}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export function AnalyticsExplorer() {
  const p = usePlanner()
  return (
    <div>
      <Section title="Dataset">
        <DatasetNotice />
      </Section>
      <Section title="This run">
        {p.result ? (
          <dl className="space-y-1.5 text-[12.5px]">
            <Fact label="Open deliveries" value={String(p.result.openDeliveryCount)} />
            <Fact label="Completed (not planned)" value={String(p.result.completedDeliveryCount)} />
            <Fact label="Vehicles available" value={String(p.vehicles.length)} />
            <Fact label="Engine events" value={String(p.result.events.length)} />
            <Fact label="Engine time" value={`${p.result.totalEngineMs.toFixed(1)} ms`} />
          </dl>
        ) : (
          <p className="text-[12.5px] text-ink-mute">No run for the current inputs.</p>
        )}
      </Section>
      <Section title="Export">
        <div className="flex gap-2">
          <Button size="sm" disabled={!p.result} onClick={() => p.result && exportSummaryJson(p.result, nodeName)}>
            JSON
          </Button>
          <Button size="sm" disabled={!p.result} onClick={() => p.result && exportRoutesCsv(p.result, nodeName)}>
            CSV
          </Button>
        </div>
      </Section>
    </div>
  )
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-3">
    <dt className="text-ink-soft">{label}</dt>
    <dd className="font-bold tabular-nums text-ink">{value}</dd>
  </div>
)

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function SettingsExplorer() {
  const s = useSettings()
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' })
  return (
    <div>
      <Section title="Sections">
        <ul className="-mx-2 space-y-0.5">
          {[
            ['settings-motion', 'Motion'],
            ['settings-intro', 'Intro'],
            ['settings-layout', 'Layout'],
            ['settings-about', 'About this build'],
          ].map(([id, label]) => (
            <li key={id}>
              <button onClick={() => jump(id)} className="w-full rounded px-2 py-1.5 text-left text-[13px] text-ink-soft hover:bg-steel-50 hover:text-ink">
                {label}
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Current">
        <dl className="space-y-1.5 text-[12.5px]">
          <Fact label="Motion" value={MOTION_LABEL[s.motion]} />
          <Fact label="Intro" value={s.intro === 'session' ? 'Once per session' : 'Never'} />
          <Fact label="Replay speed" value={`${s.replaySpeed}x`} />
        </dl>
        <Button size="sm" className="mt-3" onClick={() => settingsStore.set({ motion: 'system', intro: 'session', replaySpeed: 1 })}>
          Restore defaults
        </Button>
      </Section>
    </div>
  )
}

export const MOTION_LABEL: Record<MotionPreference, string> = { system: 'Follow system', reduced: 'Reduced', full: 'Full' }
