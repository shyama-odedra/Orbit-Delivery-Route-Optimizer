import type { TrackedVehicle } from '../../location/telemetryIngest'

const INK = '#29263D'
const ROSE = '#F5B8D2'
const M_PER_DEG = 111_320

/**
 * Plot of REPORTED positions in latitude/longitude, projected locally (equirectangular around the
 * centre of the reports). There is no basemap: no streets, no coastline. It shows where reports
 * are relative to each other and nothing more.
 */
export function GeoPlot({ vehicles, selectedId }: { vehicles: TrackedVehicle[]; selectedId: string | null }) {
  const pts = vehicles.filter((v) => v.report)
  if (pts.length === 0) return null
  const lat0 = pts.reduce((s, v) => s + v.report!.latitude, 0) / pts.length
  const lon0 = pts.reduce((s, v) => s + v.report!.longitude, 0) / pts.length
  const k = Math.cos((lat0 * Math.PI) / 180)
  const toM = (v: TrackedVehicle) => ({ x: (v.report!.longitude - lon0) * k * M_PER_DEG, y: -(v.report!.latitude - lat0) * M_PER_DEG })
  const m = pts.map(toM)
  const spanM = Math.max(60, ...m.map((p) => Math.abs(p.x)), ...m.map((p) => Math.abs(p.y))) * 1.4
  const W = 400, H = 260, scale = Math.min(W, H) / 2 / spanM
  const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((n) => n * scale >= 50) ?? 5000
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-md border border-steel-200 bg-white" role="img" aria-label="Geographic plot of reported vehicle positions, without a basemap">
      <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="#EEEAF7" />
      <line x1={W / 2} y1={0} x2={W / 2} y2={H} stroke="#EEEAF7" />
      {pts.map((v, i) => {
        const x = W / 2 + m[i].x * scale
        const y = H / 2 + m[i].y * scale
        const acc = (v.report!.accuracyM ?? 0) * scale
        const stale = v.freshness === 'stale'
        return (
          <g key={v.vehicleId} opacity={stale ? 0.55 : 1}>
            {acc > 1 && <circle cx={x} cy={y} r={acc} fill="#C4B5FD" fillOpacity={0.25} stroke={INK} strokeOpacity={0.4} strokeDasharray="2 2" />}
            {v.vehicleId === selectedId && <circle cx={x} cy={y} r={13} fill="none" stroke={INK} strokeDasharray="3 2.5" />}
            <circle cx={x} cy={y} r={7} fill={ROSE} stroke={INK} strokeWidth={1.8} strokeDasharray={stale ? '2 2' : undefined} />
            <text x={x + 10} y={y - 8} fontSize={10} fontWeight={700} fill={INK}>{v.vehicleId}{stale ? ' (stale)' : ''}</text>
          </g>
        )
      })}
      <g transform={`translate(12 ${H - 14})`}>
        <line x1={0} y1={0} x2={nice * scale} y2={0} stroke={INK} strokeWidth={2} />
        <line x1={0} y1={-4} x2={0} y2={4} stroke={INK} strokeWidth={2} />
        <line x1={nice * scale} y1={-4} x2={nice * scale} y2={4} stroke={INK} strokeWidth={2} />
        <text x={nice * scale + 6} y={4} fontSize={10} fill={INK}>{nice >= 1000 ? `${nice / 1000} km` : `${nice} m`}</text>
      </g>
    </svg>
  )
}
