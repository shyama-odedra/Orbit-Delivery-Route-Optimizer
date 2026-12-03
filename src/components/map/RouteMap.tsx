import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cityNetwork, depotNodes } from '../../data/cityNetwork'
import { nodeById, usePlanner, vehicleColor, vehicleDash } from '../../state/PlannerContext'
import { useReplayReachedIds } from '../../state/replayStore'
import { getDeliveryStatus } from '../../state/status'
import { boundsOf } from './geometry'
import { LocateControl } from './LocateControl'
import { DeliveryTooltip, MapTopLeft, OptimizeBar, ReplayBar, StateLegend, ZoomControls } from './MapOverlays'
import { DepotMarker, FleetLayer, LocalityLabels, StopMarker } from './Markers'
import { MAP_BG, RoadLayer } from './RoadLayer'
import { RouteLayer } from './RouteLayer'
import { useViewport } from './useViewport'

/**
 * The interactive SVG map. It only draws what the planner state describes.
 * To use a real map provider later, replace RoadLayer and the projection that
 * produced node x/y; markers and routes only need screen coordinates.
 */
export function RouteMap() {
  const p = usePlanner()
  const containerRef = useRef<HTMLDivElement>(null)
  const vp = useViewport(containerRef)
  const reachedIds = useReplayReachedIds()

  const pointer = useRef({ x: 0, y: 0 })
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)

  const suppressClick = useCallback(() => vp.dragMoved.current, [vp.dragMoved])
  const onHover = useCallback((id: string | null) => {
    setHover(id ? { id, x: pointer.current.x, y: pointer.current.y } : null)
  }, [])

  const depot = nodeById.get(p.depotId)!
  const routedIds = useMemo(() => new Set(p.plan?.routes.map((r) => r.vehicleId) ?? []), [p.plan])

  // Soft-pan to a delivery chosen elsewhere (for example from the table).
  const { revealPoint } = vp
  useEffect(() => {
    if (!p.selectedDeliveryId) return
    const d = p.deliveryById.get(p.selectedDeliveryId)
    const node = d && nodeById.get(d.nodeId)
    if (node) revealPoint(node.x, node.y)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.selectedDeliveryId])

  const fitRoutes = () => {
    const pts: { x: number; y: number }[] = [{ x: depot.x, y: depot.y }]
    for (const [id, g] of p.geometries) if (!p.hiddenRoutes.includes(id)) pts.push(...g.points)
    for (const d of p.deliveries) {
      const n = nodeById.get(d.nodeId)
      if (n) pts.push({ x: n.x, y: n.y })
    }
    const b = boundsOf(pts)
    vp.fitBounds({ minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY + 40 }, 70)
  }

  const clearSelection = (target: EventTarget) => {
    if (vp.dragMoved.current) return
    if ((target as Element).closest?.('[data-hit]')) return
    p.selectRoute(null)
    p.selectDelivery(null)
  }

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ background: MAP_BG }}>
      <div
        ref={containerRef}
        className={`absolute inset-0 touch-none ${vp.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={vp.onPointerDown}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          pointer.current = { x: e.clientX - rect.left, y: e.clientY - rect.top }
          if (hover) setHover((h) => (h ? { ...h, ...pointer.current } : h))
        }}
        onClick={(e) => clearSelection(e.target)}
      >
        <svg className="block h-full w-full" viewBox={vp.viewBox} role="img" aria-label="Delivery route map">
          <RoadLayer />
          <RouteLayer
            geometries={p.geometries}
            selectedId={p.selectedVehicleId}
            hidden={p.hiddenRoutes}
            mode={p.mapMode}
            version={p.resultVersion}
            colorOf={vehicleColor}
            dashOf={vehicleDash}
            onSelect={p.selectRoute}
            suppressClick={suppressClick}
          />
          <LocalityLabels nodes={cityNetwork.nodes} />
          {depotNodes.map((n) => (
            <DepotMarker key={n.id} node={n} active={n.id === p.depotId} />
          ))}
          {p.deliveries.map((d, i) => {
            const node = nodeById.get(d.nodeId)
            if (!node) return null
            const info = p.stopInfo.get(d.id)
            return (
              <StopMarker
                key={d.id}
                node={node}
                delivery={d}
                status={getDeliveryStatus(d, p.stopInfo, reachedIds)}
                color={info ? vehicleColor(info.vehicleId) : undefined}
                stopNumber={info?.stopNumber}
                selected={p.selectedDeliveryId === d.id}
                dimmed={p.selectedVehicleId !== null && info?.vehicleId !== p.selectedVehicleId}
                appearDelay={0.12 + i * 0.03}
                version={p.resultVersion}
                onSelect={p.selectDelivery}
                onHover={onHover}
                suppressClick={suppressClick}
              />
            )
          })}
          <FleetLayer
            vehicles={p.vehicles}
            depot={depot}
            colorOf={vehicleColor}
            routedIds={routedIds}
            selectedId={p.selectedVehicleId}
            onSelect={p.selectRoute}
            suppressClick={suppressClick}
          />
        </svg>
      </div>

      <OptimizeBar />
      <MapTopLeft />
      <ZoomControls
        onZoomIn={() => vp.zoomAt(1.4, undefined, undefined, true)}
        onZoomOut={() => vp.zoomAt(1 / 1.4, undefined, undefined, true)}
        onFit={fitRoutes}
        onReset={() => vp.reset()}
      />
      <LocateControl />
      <StateLegend />
      <ReplayBar />
      {hover && !vp.dragging && <DeliveryTooltip id={hover.id} x={hover.x} y={hover.y} width={vp.size.w} />}
    </div>
  )
}
