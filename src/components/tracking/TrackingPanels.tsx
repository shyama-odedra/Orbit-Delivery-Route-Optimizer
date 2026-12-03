import { nodeName, usePlanner } from '../../state/PlannerContext'
import { formatClock } from '../../domain/time'
import { useTelemetry } from '../../state/trackingStore'
import { fmtKm } from '../../utils/format'
import { Chip } from '../ui/Chip'
import { Meter } from '../ui/Meter'
import { vehicleColor } from '../../state/PlannerContext'
import { GPS_STATUS_LABEL, ageText, gpsStatus } from '../../location/vehicleStatus'
import { GPS_TONE, sourceLabel } from './TrackingView'
import { PHASE_LABEL, useSimStates } from './useSimStates'

/** Explorer: every vehicle with its simulated status and its telemetry freshness. */
export function TrackingExplorer() {
  const p = usePlanner()
  const view = useSimStates()
  const t = useTelemetry()
  return (
    <ul>
      {p.vehicles.map((v) => {
        const s = view.states.find((x) => x.vehicleId === v.id)
        const tv = t.vehicles.find((x) => x.vehicleId === v.id)
        const selected = p.selectedVehicleId === v.id
        return (
          <li key={v.id}>
            <button onClick={() => p.selectRoute(selected ? null : v.id)} aria-pressed={selected} className={`block w-full border-l-2 px-4 py-2.5 text-left transition-colors ${selected ? 'border-cobalt bg-cobalt-tint' : 'border-transparent hover:bg-steel-50'}`}>
              <span className="flex items-center gap-2.5">
                <span className="h-4 w-1 rounded-full" style={{ background: vehicleColor(v.id) }} aria-hidden />
                <span className="text-[13px] font-bold text-ink">{v.id}</span>
                <span className="flex-1 text-[12px] text-ink-mute">{v.type}</span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-soft">
                <Chip tone="warn">Simulated</Chip>
                {s ? PHASE_LABEL[s.phase] : 'not on a route'}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-soft">
                <Chip tone={tv?.report?.source === 'mock' ? 'active' : GPS_TONE[tv ? gpsStatus(tv) : 'no-data']}>{tv?.report?.source === 'mock' ? 'Mock telemetry' : tv && gpsStatus(tv) !== 'no-data' ? `GPS: ${GPS_STATUS_LABEL[gpsStatus(tv)]}` : 'No GPS data'}</Chip>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-3 py-0.5">
    <dt className="text-ink-mute">{k}</dt>
    <dd className="text-right font-semibold tabular-nums text-ink">{v}</dd>
  </div>
)

/** Inspector: the full detail panel for the selected vehicle, with simulated and real data kept in separate blocks. */
export function TrackingInspector() {
  const p = usePlanner()
  const view = useSimStates()
  const t = useTelemetry()
  const v = p.vehicles.find((x) => x.id === p.selectedVehicleId)
  if (!v) return <p className="px-4 py-5 text-[12.5px] leading-relaxed text-ink-mute">Select a vehicle to see where it is (simulated), what real telemetry says about it, and its route progress.</p>
  const s = view.states.find((x) => x.vehicleId === v.id)
  const route = p.result?.optimized.routes.find((r) => r.vehicleId === v.id)
  const tv = t.vehicles.find((x) => x.vehicleId === v.id)
  const stop = s ? s.currentStopId ?? s.nextStopId : null
  const d = stop ? p.deliveryById.get(stop) : undefined
  const gs = tv ? gpsStatus(tv) : 'no-data'
  const errors = [t.service.lastError, t.service.status === 'silent' ? 'The source has been silent.' : null].filter(Boolean)
  return (
    <div className="divide-y divide-steel-200">
      <section className="px-4 py-3.5">
        <h3 className="mb-1.5 text-[13px] font-bold text-ink">{v.id}</h3>
        <dl className="text-[12.5px]">
          <Row k="Type" v={v.type} />
          <Row k="Capacity" v={`${v.capacityKg} kg`} />
          <Row k="Planned route" v={route ? `${fmtKm(route.distanceKm)}, ${route.stopIds.length} stops` : 'not on a route'} />
        </dl>
      </section>

      <section className="px-4 py-3.5">
        <div className="mb-1.5 flex items-center gap-2"><h3 className="text-[13px] font-bold text-ink">Simulation</h3><Chip tone="warn">Simulated</Chip></div>
        {s ? (
          <>
            <dl className="text-[12.5px]">
              <Row k="Status" v={PHASE_LABEL[s.phase]} />
              <Row k="Position (map units)" v={`${s.x.toFixed(0)}, ${s.y.toFixed(0)}`} />
              <Row k="Heading (on the map)" v={s.headingDeg === null ? 'stationary' : `${Math.round(s.headingDeg)} deg`} />
              <Row k={s.currentStopId ? 'Serving' : 'Next stop'} v={d ? `${nodeName(d.nodeId)} (${d.id})` : 'none'} />
              <Row k="Route progress" v={`${Math.round(s.progress * 100)}%`} />
              <Row k="Distance remaining" v={fmtKm(s.remainingKm)} />
              <Row k="Simulated clock" v={formatClock(p.startMs + s.elapsedMin * 60_000)} />
            </dl>
            <div className="mt-1.5"><Meter value={s.progress} color={vehicleColor(v.id)} height={6} /></div>
            <p className="mt-2 text-[11.5px] leading-snug text-ink-mute">Position source: simulated from the planned route geometry on the schematic map. Not geographic and not GPS.</p>
          </>
        ) : (
          <p className="text-[12.5px] text-ink-soft">This vehicle has no route in the current plan, so there is nothing to simulate.</p>
        )}
      </section>

      <section className="px-4 py-3.5">
        <div className="mb-1.5 flex items-center gap-2">
          <h3 className="text-[13px] font-bold text-ink">Real telemetry</h3>
          <Chip tone={tv?.report?.source === 'mock' ? 'active' : GPS_TONE[gs]}>{tv?.report ? (tv.report.source === 'mock' ? 'Mock data' : GPS_STATUS_LABEL[gs]) : 'None'}</Chip>
        </div>
        {tv?.report ? (
          <dl className="text-[12.5px]">
            <Row k="Source" v={sourceLabel(tv.report.source)} />
            <Row k="Status" v={GPS_STATUS_LABEL[gs]} />
            <Row k="Last update" v={`${ageText(tv.ageMs)} (${new Date(tv.recordedAtMs ?? 0).toLocaleTimeString()})`} />
            <Row k="Latitude, longitude" v={`${tv.report.latitude.toFixed(5)}, ${tv.report.longitude.toFixed(5)}`} />
            <Row k="Accuracy" v={tv.report.accuracyM !== undefined ? `about ${Math.round(tv.report.accuracyM)} m` : 'not reported'} />
            <Row k="Speed" v={tv.report.speedKph !== undefined ? `${Math.round(tv.report.speedKph)} km/h` : 'not reported'} />
            <Row k="Heading" v={tv.report.headingDeg !== undefined ? `${Math.round(tv.report.headingDeg)} deg` : 'not reported'} />
          </dl>
        ) : (
          <p className="text-[12.5px] leading-snug text-ink-soft">No position report received for {v.id}, so Orbit shows no real location for it. Start GPS on a device and connect the backend feed in the Real telemetry tab.</p>
        )}
        <p className="mt-2 text-[12px] text-ink-soft">
          Tracking status: <span className="font-semibold text-ink">{t.service.status === 'not-configured' ? 'no telemetry source' : t.service.status}</span>
        </p>
        {errors.map((e) => (
          <p key={String(e)} className="mt-1 text-[12px] text-alert" role="alert">{e}</p>
        ))}
      </section>
    </div>
  )
}
