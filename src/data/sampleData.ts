import type { Delivery, Vehicle } from '../engine/types'
import { cityNetwork, depotNodes } from './cityNetwork'

// ---------------------------------------------------------------------------
// Demo inputs for a single dispatch day. Edit these freely: the planner panel
// reads and writes the same shapes. The order of DELIVERIES is the order the
// orders were received, which is what the baseline plan follows.
// ---------------------------------------------------------------------------

const nodeIdByName = new Map(cityNetwork.nodes.map((n) => [n.name, n.id]))

function delivery(
  id: string,
  locality: string,
  recipient: string,
  weightKg: number,
  priority: Delivery['priority'],
  flags: Pick<Delivery, 'delayed' | 'completed'> = {},
): Delivery {
  const nodeId = nodeIdByName.get(locality)
  if (!nodeId) throw new Error(`Unknown locality: ${locality}`)
  return { id, nodeId, recipient, weightKg, priority, ...flags }
}

export const DEFAULT_DEPOT_ID = depotNodes.find((n) => n.name === 'Makarpura Hub')!.id

export const SAMPLE_DELIVERIES: Delivery[] = [
  delivery('D-1041', 'Ajwa Road', 'Kothari Hardware', 38, 'medium'),
  delivery('D-1042', 'Gorwa', 'Sanghvi Electronics', 22, 'low'),
  delivery('D-1043', 'Manjalpur', 'Desai Medical', 64, 'high'),
  delivery('D-1044', 'Karelibaug', 'Mehta Textiles', 31, 'medium'),
  delivery('D-1045', 'Vasna', 'Patel Stationers', 18, 'high', { delayed: true }),
  delivery('D-1046', 'Sayajigunj', 'Joshi Books', 47, 'high'),
  delivery('D-1047', 'Atladra', 'Shah Agro Supply', 26, 'medium'),
  delivery('D-1048', 'Harni', 'Bhatt Appliances', 52, 'medium'),
  delivery('D-1049', 'Akota', 'Trivedi Optics', 35, 'low'),
  delivery('D-1050', 'Nizampura', 'Parekh Tools', 29, 'medium', { completed: true }),
  delivery('D-1051', 'Tandalja', 'Amin Cycles', 41, 'medium'),
  delivery('D-1052', 'Gotri', 'Dave Furniture', 24, 'low'),
  delivery('D-1053', 'Pratapnagar', 'Gandhi Chemists', 58, 'high'),
  delivery('D-1054', 'Laxmipura', 'Raval Printers', 33, 'high', { delayed: true }),
  delivery('D-1055', 'Subhanpura', 'Vyas Sports', 27, 'low'),
  delivery('D-1056', 'Raopura', 'Pandya Lighting', 44, 'medium'),
  delivery('D-1057', 'Fatehgunj', 'Modi Packaging', 36, 'medium', { completed: true }),
  delivery('D-1058', 'Alkapuri', 'Thakkar Foods', 49, 'high'),
]

/** Vehicle templates. The planner uses the first N, where N is the vehicle count. */
export const FLEET_TEMPLATES: Vehicle[] = [
  { id: 'VAN-01', type: 'Van', capacityKg: 160 },
  { id: 'VAN-02', type: 'Van', capacityKg: 160 },
  { id: 'VAN-03', type: 'Van', capacityKg: 160 },
  { id: 'TRK-01', type: 'Truck', capacityKg: 320 },
  { id: 'VAN-04', type: 'Van', capacityKg: 140 },
]

export const DEFAULT_VEHICLE_COUNT = 4
export const MAX_VEHICLES = FLEET_TEMPLATES.length

/**
 * Route fills: Orbit pastels. Rose is reserved for vehicle markers and selected
 * stops. Pastel fills alone do not separate routes, so every route also gets a
 * dark casing, a dash pattern (ROUTE_DASH) and a text label wherever it appears.
 */
export const VEHICLE_COLORS: Record<string, string> = {
  'VAN-01': '#C4B5FD', // soft lavender
  'VAN-02': '#A5D8F3', // powder blue
  'VAN-03': '#F8E7A1', // butter yellow
  'TRK-01': '#FFD0AE', // soft peach
  'VAN-04': '#C9D3FF', // periwinkle
}
export const FALLBACK_VEHICLE_COLOR = '#DFD9EB'

/** Dash patterns (SVG stroke-dasharray) so routes can be told apart without colour. Empty = solid. */
export const ROUTE_DASH: Record<string, string> = {
  'VAN-01': '',
  'VAN-02': '14 6',
  'VAN-03': '2 6',
  'TRK-01': '16 5 3 5',
  'VAN-04': '8 4 2 4 2 4',
}

/**
 * SAMPLE deadlines for the demo deliveries, in minutes after the assumed departure. They exist so
 * the ETA and deadline-risk screens have something to show. They are example inputs, not real
 * customer commitments, and the person can edit or clear every one.
 */
export const SAMPLE_DEADLINE_OFFSETS: Record<string, number> = {
  'D-1051': 40,
  'D-1042': 90,
  'D-1058': 62,
  'D-1041': 70,
  'D-1044': 66,
  'D-1043': 60,
}

export function withSampleDeadlines<T extends { id: string; completed?: boolean; deadline?: string }>(deliveries: T[], startMs: number): T[] {
  return deliveries.map((d) => {
    const off = SAMPLE_DEADLINE_OFFSETS[d.id]
    return off !== undefined && !d.completed ? { ...d, deadline: new Date(startMs + off * 60_000).toISOString() } : { ...d }
  })
}

/** The assumed departure shown in the UI until the person changes it: today at 09:00 in their time zone. */
export function defaultStartMs(now: number = Date.now()): number {
  const d = new Date(now)
  d.setHours(9, 0, 0, 0)
  return d.getTime()
}
