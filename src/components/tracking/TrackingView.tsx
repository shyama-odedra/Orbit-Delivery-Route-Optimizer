import { useEffect, useState } from 'react'
import { cityNetwork } from '../../data/cityNetwork'
import { formatClock } from '../../domain/time'
import { nodeName, usePlanner, vehicleColor } from '../../state/PlannerContext'
import { useMotionAllowed } from '../../state/settings'
import { SIM_SPEEDS, backendFeedRunning, connectBackendFeed, disconnectBackendFeed, gpsReporter, injectBadReport, mockFeedRunning, setTelemetryFleet, simStore, startMockFeed, stopMockFeed, useSim, useSimDriver, useTelemetry, type SimSpeed } from '../../state/trackingStore'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { Meter } from '../ui/Meter'
import { Segmented } from '../ui/Segmented'
import { SampleBadge } from '../ui/DatasetNotice'
import { fmtKm } from '../../utils/format'
import { GPS_STATUS_LABEL, ageText, gpsStatus, type GpsStatus } from '../../location/vehicleStatus'
import { GpsPanel } from './GpsPanel'
import { GeoPlot } from './GeoPlot'
import { SimMap } from './SimMap'
import { PHASE_LABEL, useSimStates } from './useSimStates'

type Mode = 'simulation' | 'telemetry'

function SimulationPanel() {
  const p = usePlanner()
  const motionOn = useMotionAllowed()
  const view = useSimStates()
  const sim = useSim()
  useSimDriver(view.totalMin, motionOn)
  const plan = p.result?.optimized ?? null

  if (!plan || !view.available) {
    return <p className="rounded-md border border-steel-200 bg-white p-4 text-[13px] text-ink-soft">There is no plan to simulate. Run optimization first: simulated vehicles follow the planned routes.</p>
  }
  const clock = formatClock(p.startMs + view.elapsedMin * 60_000)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-steel-200 bg-white px-3 py-2.5">
        <Button variant="primary" size="md" icon={<Icon name={sim.playing ? 'pause' : 'play'} size={13} />} onClick={() => (sim.playing ? simStore.pause() : simStore.play(view.totalMin))}>
          {sim.playing ? 'Pause' : view.elapsedMin >= view.totalMin ? 'Play again' : view.elapsedMin > 0 ? 'Resume' : 'Play'}
        </Button>
        <Button icon={<Icon name="reset" size={13} />} onClick={() => simStore.restart()}>
          Restart
        </Button>
        <Segmented
          ariaLabel="Simulation speed"
          size="sm"
          value={String(sim.speed) as '1' | '2' | '4' | '8'}
          onChange={(v) => simStore.setSpeed(Number(v) as SimSpeed)}
          options={SIM_SPEEDS.map((s) => ({ value: String(s) as '1' | '2' | '4' | '8', label: `${s}x` }))}
        />
        <label className="flex min-w-[200px] flex-1 items-center gap-2 text-[12px] text-ink-soft">
          <span className="whitespace-nowrap">Simulated time</span>
          <input
            type="range"
            aria-label="Simulated time in minutes"
            className="min-w-0 flex-1 accent-[#6D54C9]"
            min={0}
            max={Math.ceil(view.totalMin)}
            step={0.5}
            value={Math.min(view.elapsedMin, Math.ceil(view.totalMin))}
            onChange={(e) => simStore.seek(Number(e.target.value))}
          />
          <span className="w-[130px] text-right tabular-nums text-ink">
            +{Math.round(view.elapsedMin)} min, {clock} <span className="text-ink-mute">(simulated)</span>
          </span>
        </label>
      </div>
      {!motionOn && <p className="text-[12px] text-ink-mute">Reduced motion is on: the simulation advances in one-second steps instead of animating smoothly. You can also drag the time slider.</p>}

      <SimMap network={cityNetwork} routes={plan.routes} states={view.states} selectedId={p.selectedVehicleId} />
      <p className="text-[12px] text-ink-mute">Schematic map in map units, not geographic coordinates. Every position above is simulated from the planned route; none is GPS.</p>

      <div className="overflow-x-auto rounded-md border border-steel-200 bg-white">
        <table className="w-full min-w-[640px] border-collapse text-left text-[12.5px]">
          <caption className="sr-only">Simulated vehicle state</caption>
          <thead className="bg-steel-50 text-[11.5px] text-ink-mute">
            <tr>
              <th className="px-3 py-1.5 font-semibold">Vehicle</th>
              <th className="px-3 font-semibold">Simulated status</th>
              <th className="px-3 font-semibold">Progress</th>
              <th className="px-3 font-semibold">Current / next stop</th>
              <th className="px-3 text-right font-semibold">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {view.states.map((s) => {
              const selected = p.selectedVehicleId === s.vehicleId
              const stop = s.currentStopId ?? s.nextStopId
              const d = stop ? p.deliveryById.get(stop) : undefined
              return (
                <tr key={s.vehicleId} className={`border-t border-steel-100 ${selected ? 'bg-cobalt-tint' : ''}`}>
                  <td className="px-3 py-1.5">
                    <button className="flex items-center gap-2 font-bold text-ink" onClick={() => p.selectRoute(selected ? null : s.vehicleId)} aria-pressed={selected}>
                      <span className="h-3 w-1 rounded-full" style={{ background: vehicleColor(s.vehicleId) }} aria-hidden />
                      {s.vehicleId}
                    </button>
                  </td>
                  <td className="px-3">
                    <Chip tone="warn">Simulated</Chip> <span className="ml-1 text-ink-soft">{PHASE_LABEL[s.phase]}</span>
                  </td>
                  <td className="px-3">
                    <div className="flex items-center gap-2">
                      <span className="w-[90px]"><Meter value={s.progress} color={vehicleColor(s.vehicleId)} height={6} /></span>
                      <span className="w-9 tabular-nums text-ink-soft">{Math.round(s.progress * 100)}%</span>
                    </div>
                  </td>
                  <td className="px-3 text-ink-soft">{s.currentStopId ? 'Serving ' : s.nextStopId ? 'Next: ' : ''}{d ? `${nodeName(d.nodeId)} (${d.id})` : 'none'}</td>
                  <td className="px-3 text-right tabular-nums text-ink-soft">{fmtKm(s.remainingKm)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Chip tone for each reported-position status. Simulated vehicles have their own "Simulated" chip elsewhere. */
export const GPS_TONE: Record<GpsStatus, 'ready' | 'active' | 'warn' | 'neutral'> = { live: 'ready', stale: 'active', offline: 'warn', 'no-data': 'neutral' }
const STATUS_TEXT: Record<string, string> = {
  'not-configured': 'Not connected. No telemetry source is configured.',
  connected: 'Source connected',
  silent: 'Source connected but silent: no valid report recently',
  error: 'Source error',
  disconnected: 'Disconnected',
}

export function sourceLabel(source: string | undefined): string {
  return source === 'mock' ? 'MOCK (test double, not a real vehicle)' : source === 'gps-device' ? 'Device GPS, via the Orbit backend' : source === 'telematics-api' ? 'Telematics provider' : 'none'
}

const backendWasSelected = (adapterId: string | null) => adapterId === 'orbit-backend'

function TelemetryPanel() {
  const p = usePlanner()
  const t = useTelemetry()
  const running = mockFeedRunning()
  const first = p.vehicles[0]?.id ?? ''
  const real = t.service.status === 'connected' && t.service.realSource
  const backend = backendFeedRunning(t.service)
  return (
    <div className="space-y-4">
      <GpsPanel />

      <section className="rounded-md border border-steel-200 bg-white p-4" aria-label="Telemetry connection">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[14px] font-bold text-ink">Telemetry source</h3>
          {real ? <Chip tone="ready">Real telemetry connected</Chip> : running ? <Chip tone="warn">Mock feed running (not real GPS)</Chip> : <Chip>No real telemetry connected</Chip>}
        </div>
        <p className="mt-1.5 text-[13px] text-ink-soft" role="status">
          {STATUS_TEXT[t.service.status]}
          {t.service.adapterLabel ? ` Adapter: ${t.service.adapterLabel}.` : ''}
          {t.service.lastError ? ` Last error: ${t.service.lastError}.` : ''}
        </p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-mute">
          The backend feed reads the latest position of each vehicle from the Orbit backend, which receives them from devices running Send GPS above. Every report is still checked by Orbit before it is stored. No vehicle hardware or telematics provider is connected. The mock feed sends generated reports through the same checks so they can be seen working; its coordinates are synthetic and its vehicles do not exist. Only one source is connected at a time.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {backend ? (
            <Button icon={<Icon name="pause" size={13} />} onClick={() => disconnectBackendFeed()}>Disconnect backend feed</Button>
          ) : (
            <Button variant="primary" icon={<Icon name="tracking" size={13} />} onClick={() => connectBackendFeed(p.vehicles.map((v) => v.id))}>Connect backend feed</Button>
          )}
          {running ? (
            <Button icon={<Icon name="pause" size={13} />} onClick={() => stopMockFeed()}>Stop mock feed</Button>
          ) : (
            <Button icon={<Icon name="play" size={13} />} onClick={() => startMockFeed(p.vehicles.map((v) => v.id))}>Start mock feed (demo)</Button>
          )}
          <Button size="sm" disabled={!running} onClick={() => injectBadReport('invalid-coordinates', first)}>Send invalid coordinates</Button>
          <Button size="sm" disabled={!running} onClick={() => injectBadReport('stale', first)}>Send stale report</Button>
          <Button size="sm" disabled={!running} onClick={() => injectBadReport('unknown-vehicle', first)}>Send unknown vehicle</Button>
        </div>
        {t.service.status === 'error' && backendWasSelected(t.service.adapterId) && (
          <p className="mt-2 text-[12.5px] text-alert" role="alert">The backend feed stopped. Check that the Orbit backend is running (npm run dev in the server folder), then connect again.</p>
        )}
        <p className="mt-3 text-[12.5px] tabular-nums text-ink-soft" aria-live="polite">
          Accepted reports: <span className="font-bold text-ink">{t.accepted}</span>. Rejected: <span className="font-bold text-ink">{t.totalRejected}</span>
          {t.totalRejected > 0 && (
            <> ({Object.entries(t.rejections).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ')})</>
          )}
          . Rejected reports never change a vehicle&apos;s stored position or any plan.
        </p>
      </section>

      <GeoPlot vehicles={t.vehicles} selectedId={p.selectedVehicleId} />
      {t.vehicles.some((v) => v.report) ? (
        <p className="text-[12px] text-ink-mute">Geographic plot of reported positions (latitude and longitude, to scale). It is not a street map: there are no map tiles, roads or place names, and it cannot be overlaid on the schematic road network. Stale and offline vehicles are drawn faded.</p>
      ) : (
        <p className="rounded-md border border-steel-200 bg-white p-4 text-[13px] text-ink-soft">No position has been received yet. Press Start GPS on a device, then connect the backend feed. Simulated vehicles are in the Simulation tab and never appear here.</p>
      )}

      <div className="overflow-x-auto rounded-md border border-steel-200 bg-white">
        <table className="w-full min-w-[720px] border-collapse text-left text-[12.5px]">
          <caption className="sr-only">Reported vehicle positions</caption>
          <thead className="bg-steel-50 text-[11.5px] text-ink-mute">
            <tr>
              <th className="px-3 py-1.5 font-semibold">Vehicle</th>
              <th className="px-3 font-semibold">Status</th>
              <th className="px-3 font-semibold">Latitude, longitude</th>
              <th className="px-3 text-right font-semibold">Accuracy</th>
              <th className="px-3 text-right font-semibold">Speed</th>
              <th className="px-3 font-semibold">Last update</th>
              <th className="px-3 font-semibold">Source</th>
            </tr>
          </thead>
          <tbody>
            {t.vehicles.map((v) => {
              const gs = gpsStatus(v)
              const selected = p.selectedVehicleId === v.vehicleId
              return (
                <tr key={v.vehicleId} className={`border-t border-steel-100 ${selected ? 'bg-cobalt-tint' : ''}`}>
                  <td className="px-3 py-1.5">
                    <button className="font-bold text-ink" onClick={() => p.selectRoute(selected ? null : v.vehicleId)} aria-pressed={selected}>{v.vehicleId}</button>
                  </td>
                  <td className="px-3"><Chip tone={GPS_TONE[gs]}>{v.report?.source === 'mock' ? 'Mock' : GPS_STATUS_LABEL[gs]}</Chip></td>
                  <td className="px-3 tabular-nums text-ink-soft">{v.report ? `${v.report.latitude.toFixed(5)}, ${v.report.longitude.toFixed(5)}` : 'no report'}</td>
                  <td className="px-3 text-right tabular-nums text-ink-soft">{v.report?.accuracyM !== undefined ? `${Math.round(v.report.accuracyM)} m` : '\u2013'}</td>
                  <td className="px-3 text-right tabular-nums text-ink-soft">{v.report?.speedKph !== undefined ? `${Math.round(v.report.speedKph)} km/h` : '\u2013'}</td>
                  <td className="px-3 tabular-nums text-ink-soft">{v.recordedAtMs === null ? 'never' : `${ageText(v.ageMs)} (${new Date(v.recordedAtMs).toLocaleTimeString()})`}</td>
                  <td className="px-3 text-ink-soft">{sourceLabel(v.report?.source)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <section className="rounded-md border border-steel-200 bg-white p-4" aria-label="Route deviation">
        <h3 className="text-[14px] font-bold text-ink">Route deviation from GPS</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink">Unavailable.</span> A deviation can only be measured when the planned route and the reports use the same geographic coordinates. The planned routes live on a schematic network without latitude and longitude, so Orbit does not claim a real deviation. The detector (threshold, consecutive reports, fresh and valid reports only) is implemented and tested for routes that do have coordinates.
        </p>
        <Button className="mt-3" onClick={() => p.setPage('crisis')} icon={<Icon name="crisis" size={13} />}>Simulate a deviation in the Crisis Simulator</Button>
      </section>
    </div>
  )
}

/** How many Tracking views are mounted right now (normally 0 or 1). */
let mountedTrackingViews = 0
let lastMode: Mode = 'simulation'

export function TrackingView() {
  const p = usePlanner()
  // Kept outside the component so a layout change that remounts this view does not switch the tab back.
  const [mode, setModeState] = useState<Mode>(lastMode)
  const setMode = (m: Mode) => {
    lastMode = m
    setModeState(m)
  }
  // The telemetry store only accepts reports for vehicles in the current fleet.
  useEffect(() => {
    setTelemetryFleet(p.vehicles.map((v) => v.id))
  }, [p.vehicles])
  // Leaving the view releases the feed and stops GPS reporting: no timer, subscription or location watch outlives it.
  // Resizing across the desktop/tab breakpoint unmounts and remounts this view in one go, which must not
  // stop anything, so the release waits one tick and only happens if no Tracking view is mounted again.
  useEffect(() => {
    mountedTrackingViews++
    return () => {
      mountedTrackingViews--
      window.setTimeout(() => {
        if (mountedTrackingViews === 0) {
          stopMockFeed()
          gpsReporter.stop()
        }
      }, 0)
    }
  }, [])
  return (
    <div className="h-full overflow-y-auto bg-paper">
      <div className="mx-auto max-w-[980px] space-y-4 px-5 py-6 lg:px-8">
        <header>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[20px] font-extrabold tracking-tight text-ink">Vehicle Tracking</h2>
            <SampleBadge />
          </div>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">Two different things, kept apart: a simulation driven by the planned routes, and real GPS reports sent from a device through the Orbit backend.</p>
        </header>
        <Segmented
          ariaLabel="Tracking mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'simulation', label: 'Simulation' },
            { value: 'telemetry', label: 'Real telemetry' },
          ]}
        />
        {mode === 'simulation' ? (
          <>
            <p className="flex items-start gap-2 rounded-md bg-butter-soft px-3 py-2 text-[12.5px] leading-snug text-ink" role="note">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              <span><span className="font-bold">Simulation mode.</span> Positions and times are calculated from the planned route and a simulated clock. They are not GPS, and no vehicle is being tracked.</span>
            </p>
            <SimulationPanel />
          </>
        ) : (
          <TelemetryPanel />
        )}
      </div>
    </div>
  )
}
