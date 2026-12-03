import { Eye, EyeOff, Maximize2, Minus, Pause, Play, Plus, RotateCcw, Zap } from 'lucide-react'
import { nodeName, usePlanner, vehicleColor } from '../../state/PlannerContext'
import { replayStore, useReplay } from '../../state/replayStore'
import { fmtKm } from '../../utils/format'
import { Button } from '../ui/Button'
import { Segmented } from '../ui/Segmented'
import { Chip } from '../ui/Chip'
import { settingsStore, useSettings } from '../../state/settings'
import { STATUS_LABEL, getDeliveryStatus } from '../../state/status'
import { useReplayReachedIds } from '../../state/replayStore'
import { titleCase } from '../../utils/format'

const panel = 'rounded-md bg-white shadow-float'

// ---------------------------------------------------------------------------
// Top-left: baseline/optimized switch and one chip per route
// ---------------------------------------------------------------------------

export function MapTopLeft() {
  const p = usePlanner()
  if (!p.result || !p.plan) return null
  return (
    <div className="pointer-events-none absolute left-3 top-3 flex max-w-[calc(100%-76px)] flex-col items-start gap-2">
      <div className="pointer-events-auto flex items-center gap-2">
        <div className={`${panel} p-1`}>
          <Segmented
            ariaLabel="Plan shown on map"
            size="sm"
            value={p.mapMode}
            onChange={p.setMapMode}
            options={[
              { value: 'optimized', label: 'Orbit optimized' },
              { value: 'baseline', label: 'Baseline' },
            ]}
          />
        </div>
        {p.mapMode === 'baseline' && (
          <span className={`${panel} hidden px-2.5 py-1.5 text-[12px] text-ink-soft md:block`}>
            Orders dispatched as received, no re-sequencing
          </span>
        )}
      </div>
      <div className="pointer-events-auto flex flex-wrap gap-1.5">
        {p.plan.routes.map((r) => {
          const color = vehicleColor(r.vehicleId)
          const hidden = p.hiddenRoutes.includes(r.vehicleId)
          const selected = p.selectedVehicleId === r.vehicleId
          return (
            <div
              key={r.vehicleId}
              className={`${panel} flex items-stretch overflow-hidden ${selected ? 'ring-2 ring-cobalt' : ''}`}
            >
              <button
                onClick={() => p.selectRoute(selected ? null : r.vehicleId)}
                className="flex items-center gap-2 py-1 pl-2 pr-2 text-left hover:bg-steel-50"
                aria-pressed={selected}
              >
                <span className="h-[3px] w-4 rounded-full" style={{ background: color, opacity: hidden ? 0.35 : 1 }} />
                <span className={`text-[12px] font-bold ${hidden ? 'text-ink-mute' : 'text-ink'}`}>{r.vehicleId}</span>
                <span className="text-[12px] tabular-nums text-ink-mute">{fmtKm(r.distanceKm)}</span>
              </button>
              <button
                onClick={() => p.toggleRoute(r.vehicleId)}
                className="flex w-7 items-center justify-center border-l border-steel-200 text-ink-mute hover:bg-steel-50 hover:text-ink"
                aria-label={hidden ? `Show ${r.vehicleId} route` : `Hide ${r.vehicleId} route`}
                title={hidden ? 'Show route' : 'Hide route'}
              >
                {hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Top-right: zoom, fit routes, reset view
// ---------------------------------------------------------------------------

export function ZoomControls({
  onZoomIn,
  onZoomOut,
  onFit,
  onReset,
}: {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
  onReset: () => void
}) {
  const btn =
    'flex h-8 w-8 items-center justify-center text-ink-soft transition-colors hover:bg-steel-100 hover:text-ink'
  return (
    <div className={`${panel} absolute right-3 top-3 flex flex-col divide-y divide-steel-200 overflow-hidden`}>
      <button className={btn} onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">
        <Plus size={16} />
      </button>
      <button className={btn} onClick={onZoomOut} aria-label="Zoom out" title="Zoom out">
        <Minus size={16} />
      </button>
      <button className={btn} onClick={onFit} aria-label="Fit all routes" title="Fit all routes">
        <Maximize2 size={14} />
      </button>
      <button className={btn} onClick={onReset} aria-label="Reset view" title="Reset view">
        <RotateCcw size={14} />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bottom-left: what the delivery marker states mean
// ---------------------------------------------------------------------------

export function StateLegend() {
  return (
    <div className={`${panel} pointer-events-none absolute bottom-3 left-3 hidden items-center gap-3 px-2.5 py-1.5 text-[11.5px] text-ink-soft md:flex`}>
      <span className="flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="5" fill="#fff" stroke="#7A7391" strokeWidth="1.8" /></svg>
        Pending
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="5.6" fill="#C4B5FD" stroke="#29263D" strokeWidth="1.6" /></svg>
        Assigned
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="5.5" fill="#8E86A6" /></svg>
        Completed
      </span>
      <span className="flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="-7 -7 14 14"><circle r="5.2" fill="#fff" stroke="#B3261E" strokeWidth="1.8" /></svg>
        Delayed
      </span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Bottom-centre: replay controls or a hint about what to do next
// ---------------------------------------------------------------------------

export function ReplayBar() {
  const p = usePlanner()
  const replay = useReplay()
  const settings = useSettings()
  const route = p.plan?.routes.find((r) => r.vehicleId === p.selectedVehicleId)
  const shell = `${panel} pointer-events-auto absolute bottom-3 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-3 px-2 py-1.5`

  if (p.isOptimizing) return null

  if (!p.result) {
    return (
      <div className={shell}>
        <Zap size={14} className="ml-1 text-amber-dark" />
        <span className="pr-2 text-[12.5px] text-ink-soft">Inputs changed. Run optimization to build routes.</span>
      </div>
    )
  }

  if (!route) return null

  const active = replay.vehicleId === route.vehicleId && replay.phase !== 'idle'
  const finished = active && replay.phase === 'done'
  const stopName = (id: string | null) => {
    const d = id ? p.deliveryById.get(id) : undefined
    return d ? nodeName(d.nodeId) : ''
  }

  let status = `${route.vehicleId}: ${route.stopIds.length} stops, ${fmtKm(route.distanceKm)}`
  if (active) {
    if (replay.phase === 'driving') status = `Heading to stop ${replay.stopsReached + 1}, ${stopName(replay.currentStopId)}`
    if (replay.phase === 'unloading') status = `Unloading at ${stopName(replay.currentStopId)}`
    if (replay.phase === 'returning') status = 'Returning to depot'
    if (replay.phase === 'done') status = `Back at depot after ${fmtKm(route.distanceKm)}`
  }

  return (
    <div className={shell}>
      {!active || finished ? (
        <Button variant="primary" size="md" icon={<Play size={14} fill="currentColor" />} onClick={() => p.startReplay(route.vehicleId)}>
          {finished ? 'Replay again' : 'Replay route'}
        </Button>
      ) : (
        <>
          <Button variant="secondary" size="md" icon={replay.playing ? <Pause size={14} /> : <Play size={14} />} onClick={() => replayStore.togglePause()}>
            {replay.playing ? 'Pause' : 'Resume'}
          </Button>
          <Button variant="ghost" size="md" icon={<RotateCcw size={14} />} onClick={() => p.startReplay(route.vehicleId)}>
            Restart
          </Button>
        </>
      )}
      <Segmented
        ariaLabel="Replay speed"
        size="sm"
        value={String(settings.replaySpeed) as '0.5' | '1' | '2' | '4'}
        onChange={(v) => settingsStore.set({ replaySpeed: Number(v) as 0.5 | 1 | 2 | 4 })}
        options={[
          { value: '0.5', label: '0.5x' },
          { value: '1', label: '1x' },
          { value: '2', label: '2x' },
          { value: '4', label: '4x' },
        ]}
      />
      <span title="This marker moves along the planned route. It is not a GPS position from a vehicle.">
        <Chip tone="warn">Simulation</Chip>
      </span>
      <span className="hidden max-w-[260px] truncate pr-2 text-[12.5px] text-ink-soft md:block">{status}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Top edge: progress bar while an optimization run is in progress
// ---------------------------------------------------------------------------

export function OptimizeBar() {
  const { isOptimizing } = usePlanner()
  if (!isOptimizing) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] overflow-hidden bg-lav-soft" role="progressbar" aria-label="Running the routing engine">
      <div className="orbit-indeterminate h-full w-1/3 bg-cobalt" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Hover card for a delivery
// ---------------------------------------------------------------------------

export function DeliveryTooltip({ id, x, y, width }: { id: string; x: number; y: number; width: number }) {
  const p = usePlanner()
  const reached = useReplayReachedIds()
  const d = p.deliveryById.get(id)
  if (!d) return null
  const status = getDeliveryStatus(d, p.stopInfo, reached)
  const info = p.stopInfo.get(id)
  const flip = x > width - 230
  const rows: [string, string][] = [
    ['Weight', `${d.weightKg} kg`],
    ['Priority', titleCase(d.priority)],
    ['Status', STATUS_LABEL[status]],
    ['Vehicle', info ? `${info.vehicleId}, stop ${info.stopNumber}` : 'Not assigned'],
  ]
  return (
    <div
      className="pointer-events-none absolute z-10 w-[212px] rounded-md bg-ink px-3 py-2.5 text-white shadow-float"
      style={{ left: flip ? x - 224 : x + 16, top: Math.max(8, y - 12) }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-bold">{nodeName(d.nodeId)}</span>
        <span className="text-[11.5px] text-white/60">{d.id}</span>
      </div>
      <div className="mb-1.5 text-[12px] text-white/70">{d.recipient}</div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-white/55">{k}</dt>
            <dd className="text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
