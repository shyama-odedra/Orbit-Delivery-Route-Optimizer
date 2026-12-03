import type { OptimizationResult, Plan } from '../engine'

function download(filename: string, mime: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function describe(result: OptimizationResult, plan: Plan, nodeName: (id: string) => string) {
  const deliveries = new Map(result.request.deliveries.map((d) => [d.id, d]))
  return plan.routes.map((route) => ({
    vehicleId: route.vehicleId,
    distanceKm: round(route.distanceKm),
    durationMin: Math.round(route.durationMin),
    loadKg: route.loadKg,
    capacityKg: route.capacityKg,
    stops: route.stopIds.map((id, i) => {
      const d = deliveries.get(id)!
      return {
        stop: i + 1,
        deliveryId: id,
        destination: nodeName(d.nodeId),
        recipient: d.recipient,
        weightKg: d.weightKg,
        priority: d.priority,
        legDistanceKm: round(route.legs[i].distanceKm),
      }
    }),
    returnLegKm: round(route.legs[route.legs.length - 1].distanceKm),
  }))
}

const round = (n: number) => Math.round(n * 100) / 100

export function exportSummaryJson(result: OptimizationResult, nodeName: (id: string) => string) {
  const { baseline, optimized, comparison } = result
  const body = {
    generatedAt: new Date().toISOString(),
    depot: nodeName(result.request.depotId),
    comparison: {
      baselineKm: round(baseline.metrics.totalDistanceKm),
      optimizedKm: round(optimized.metrics.totalDistanceKm),
      savedKm: round(comparison.savedKm),
      // Null when the plans serve different deliveries (or the baseline is zero): no like-for-like percentage exists.
      reductionPct: comparison.reductionPct === null ? null : round(comparison.reductionPct),
      likeForLike: comparison.valid,
      baselineServed: comparison.baselineServed,
      optimizedServed: comparison.optimizedServed,
      initialKmBefore2opt: round(comparison.initialKm),
      notes: comparison.notes,
    },
    dataset: 'Sample data: schematic road network and demo deliveries. Not real roads, traffic or vehicle positions.',
    baselineMetrics: baseline.metrics,
    optimizedMetrics: optimized.metrics,
    unassignedDeliveries: optimized.unassigned.map((u) => ({ deliveryId: u.deliveryId, code: u.code, reason: u.message })),
    assignmentTrace: result.assignmentTrace,
    twoOptMoves: result.twoOptMoves,
    engineEvents: result.events,
    routes: describe(result, optimized, nodeName),
  }
  download('orbit-dispatch-summary.json', 'application/json', JSON.stringify(body, null, 2))
}

export function exportRoutesCsv(result: OptimizationResult, nodeName: (id: string) => string) {
  const rows = [['vehicle_id', 'stop', 'delivery_id', 'destination', 'recipient', 'weight_kg', 'priority', 'leg_distance_km']]
  for (const route of describe(result, result.optimized, nodeName)) {
    for (const s of route.stops) {
      rows.push([route.vehicleId, String(s.stop), s.deliveryId, s.destination, s.recipient, String(s.weightKg), s.priority, String(s.legDistanceKm)])
    }
    rows.push([route.vehicleId, 'return', '', nodeName(result.request.depotId), '', '', '', String(route.returnLegKm)])
  }
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
  download('orbit-routes.csv', 'text/csv', csv)
}
