import type { Delivery, Vehicle, VehicleType } from '../engine'

export const VEHICLE_TYPES: VehicleType[] = ['Van', 'Truck']
export const DEFAULT_CAPACITY: Record<VehicleType, number> = { Van: 160, Truck: 320 }

export interface FleetIssue {
  /** Id of the vehicle the issue belongs to, or null for the fleet as a whole. */
  vehicleId: string | null
  message: string
}

/** Hard errors: a fleet with any of these must not be planned. */
export function validateFleet(vehicles: Vehicle[]): FleetIssue[] {
  const issues: FleetIssue[] = []
  const seen = new Set<string>()
  for (const v of vehicles) {
    const id = typeof v.id === 'string' ? v.id.trim() : ''
    if (id === '') issues.push({ vehicleId: v.id ?? null, message: 'Every vehicle needs an id.' })
    else if (seen.has(id)) issues.push({ vehicleId: v.id, message: `${v.id}: this id is used more than once.` })
    seen.add(id)
    if (!VEHICLE_TYPES.includes(v.type)) issues.push({ vehicleId: v.id, message: `${v.id}: type must be Van or Truck.` })
    if (!(typeof v.capacityKg === 'number' && Number.isFinite(v.capacityKg) && v.capacityKg > 0)) {
      issues.push({ vehicleId: v.id, message: `${v.id}: capacity must be a finite number greater than zero.` })
    }
  }
  return issues
}

/** Warnings: the fleet is valid but cannot serve everything. Never blocks planning. */
export function fleetWarnings(vehicles: Vehicle[], deliveries: Delivery[]): string[] {
  const usable = vehicles.filter((v) => v.available !== false && Number.isFinite(v.capacityKg) && v.capacityKg > 0)
  const open = deliveries.filter((d) => !d.completed)
  const warnings: string[] = []
  if (open.length === 0) return warnings
  if (usable.length === 0) return ['No available vehicle: every delivery will be unassigned.']
  const largest = Math.max(...usable.map((v) => v.capacityKg))
  const tooHeavy = open.filter((d) => d.weightKg > largest)
  if (tooHeavy.length) warnings.push(`${tooHeavy.length} delivery weigh${tooHeavy.length === 1 ? 's' : ''} more than the largest vehicle (${largest} kg): ${tooHeavy.map((d) => d.id).join(', ')}.`)
  const totalWeight = open.reduce((s, d) => s + d.weightKg, 0)
  const totalCapacity = usable.reduce((s, v) => s + v.capacityKg, 0)
  if (totalWeight > totalCapacity) warnings.push(`Total load ${Math.round(totalWeight)} kg exceeds fleet capacity ${Math.round(totalCapacity)} kg, so at least ${Math.ceil(totalWeight - totalCapacity)} kg cannot be carried.`)
  return warnings
}

const prefix = (t: VehicleType) => (t === 'Truck' ? 'TRK' : 'VAN')

/** Next free id of the form VAN-05 / TRK-02. */
export function nextVehicleId(type: VehicleType, vehicles: Vehicle[]): string {
  const taken = new Set(vehicles.map((v) => v.id))
  for (let n = 1; n < 1000; n++) {
    const id = `${prefix(type)}-${String(n).padStart(2, '0')}`
    if (!taken.has(id)) return id
  }
  throw new Error('Too many vehicles.')
}

export function addVehicle(vehicles: Vehicle[], type: VehicleType, capacityKg = DEFAULT_CAPACITY[type]): Vehicle[] {
  return [...vehicles, { id: nextVehicleId(type, vehicles), type, capacityKg }]
}

export function duplicateVehicle(vehicles: Vehicle[], id: string): Vehicle[] {
  const i = vehicles.findIndex((v) => v.id === id)
  if (i < 0) return vehicles
  const copy: Vehicle = { id: nextVehicleId(vehicles[i].type, vehicles), type: vehicles[i].type, capacityKg: vehicles[i].capacityKg }
  return [...vehicles.slice(0, i + 1), copy, ...vehicles.slice(i + 1)]
}

export const removeVehicle = (vehicles: Vehicle[], id: string): Vehicle[] => vehicles.filter((v) => v.id !== id)

/** Edit type and/or capacity. Ids are not edited in place (they are keys); duplicate or remove instead. */
export function updateVehicle(vehicles: Vehicle[], id: string, patch: Partial<Pick<Vehicle, 'type' | 'capacityKg'>>): Vehicle[] {
  return vehicles.map((v) => (v.id === id ? { ...v, ...patch } : v))
}
