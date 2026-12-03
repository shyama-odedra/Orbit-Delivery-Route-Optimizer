import { useState } from 'react'
import type { Delivery, Vehicle, VehicleType } from '../../engine'
import { VEHICLE_TYPES, addVehicle, duplicateVehicle, fleetWarnings, removeVehicle, updateVehicle, validateFleet } from '../../domain/fleet'
import { vehicleColor } from '../../state/PlannerContext'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { NumberField, Select } from '../ui/Fields'

interface Props {
  vehicles: Vehicle[]
  /** Called with the new fleet. May return problems (the change is then refused by the caller). */
  onChange: (next: Vehicle[]) => string[] | void
  /** When given, the editor warns if the fleet cannot carry these deliveries. */
  deliveries?: Delivery[]
  maxVehicles?: number
  /** Prefix for accessible labels, so two editors on a page stay distinguishable. */
  label?: string
}

/**
 * Add, edit, duplicate and remove vehicles, choosing each one's type and capacity.
 * Capacities must be positive and finite, ids are unique (the editor generates them).
 */
export function FleetEditor({ vehicles, onChange, deliveries, maxVehicles = 12, label = '' }: Props) {
  const [refused, setRefused] = useState<string[]>([])
  const [newType, setNewType] = useState<VehicleType>('Van')
  const apply = (next: Vehicle[]) => setRefused(onChange(next) ?? [])
  const issues = validateFleet(vehicles)
  const warnings = deliveries ? fleetWarnings(vehicles, deliveries) : []

  return (
    <div className="space-y-2.5">
      <ul className="space-y-1.5" aria-label={`${label}Fleet`}>
        {vehicles.map((v) => (
          <li key={v.id} className="flex items-center gap-2">
            <span className="h-[18px] w-[3px] shrink-0 rounded-full" style={{ background: vehicleColor(v.id) }} aria-hidden />
            <span className="w-[54px] shrink-0 text-[12.5px] font-bold text-ink">{v.id}</span>
            <Select aria-label={`${v.id} type`} className="w-[78px] shrink-0" value={v.type} onChange={(e) => apply(updateVehicle(vehicles, v.id, { type: e.target.value as VehicleType }))}>
              {VEHICLE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <NumberField aria-label={`${v.id} capacity in kilograms`} className="min-w-0 flex-1" value={v.capacityKg} suffix="kg" onValue={(n) => apply(updateVehicle(vehicles, v.id, { capacityKg: n }))} />
            <button
              onClick={() => apply(duplicateVehicle(vehicles, v.id))}
              disabled={vehicles.length >= maxVehicles}
              aria-label={`Duplicate ${v.id}`}
              title={`Duplicate ${v.id}`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-mute hover:bg-steel-100 hover:text-ink disabled:opacity-40"
            >
              <Icon name="layout" size={14} />
            </button>
            <button
              onClick={() => apply(removeVehicle(vehicles, v.id))}
              disabled={vehicles.length <= 1}
              aria-label={`Remove ${v.id}`}
              title={vehicles.length <= 1 ? 'A fleet needs at least one vehicle' : `Remove ${v.id}`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-mute hover:bg-steel-100 hover:text-ink disabled:opacity-40"
            >
              <Icon name="x" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Select aria-label={`${label}Type of vehicle to add`} className="w-[84px]" value={newType} onChange={(e) => setNewType(e.target.value as VehicleType)}>
          {VEHICLE_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Button size="sm" disabled={vehicles.length >= maxVehicles} onClick={() => apply(addVehicle(vehicles, newType))}>
          Add {newType.toLowerCase()}
        </Button>
        <span className="text-[11.5px] text-ink-mute">{vehicles.length} of {maxVehicles}</span>
      </div>
      {[...refused, ...issues.map((i) => i.message)].map((m) => (
        <p key={m} className="flex items-start gap-1.5 text-[12px] leading-snug text-alert" role="alert">
          <Icon name="x-circle" size={13} className="mt-px shrink-0" /> {m}
        </p>
      ))}
      {warnings.map((m) => (
        <p key={m} className="flex items-start gap-1.5 rounded bg-butter-soft px-2 py-1.5 text-[12px] leading-snug text-ink" role="note">
          <Icon name="alert" size={13} className="mt-px shrink-0" /> {m}
        </p>
      ))}
    </div>
  )
}
