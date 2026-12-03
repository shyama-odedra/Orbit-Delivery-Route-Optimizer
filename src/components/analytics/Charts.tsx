import { motion } from 'framer-motion'
import { vehicleColor } from '../../state/PlannerContext'
import { Meter } from '../ui/Meter'

export interface GroupedRow {
  id: string
  baseline: number
  optimized: number
}

/** Two thin bars per vehicle: baseline (grey) and Orbit (cobalt), on a shared scale. */
export function GroupedBars({ rows, format }: { rows: GroupedRow[]; format: (n: number) => string }) {
  const max = Math.max(1e-9, ...rows.flatMap((r) => [r.baseline, r.optimized]))
  return (
    <div>
      <div className="mb-3 flex items-center gap-4 text-[12px] text-ink-mute">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-full bg-steel-400" /> Baseline
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-full bg-cobalt" /> Orbit
        </span>
      </div>
      <ul className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.id} className="grid grid-cols-[58px_1fr_52px] items-center gap-x-3 gap-y-1">
            <span className="row-span-2 flex items-center gap-2 text-[12.5px] font-bold text-ink">
              <span className="h-6 w-[3px] rounded-full" style={{ background: vehicleColor(r.id) }} />
              {r.id}
            </span>
            <Bar ratio={r.baseline / max} color="#A39BB8" delay={i * 0.05} />
            <span className="text-right text-[12px] tabular-nums text-ink-mute">{format(r.baseline)}</span>
            <Bar ratio={r.optimized / max} color="#6D54C9" delay={0.06 + i * 0.05} />
            <span className="text-right text-[12px] font-bold tabular-nums text-ink">{format(r.optimized)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Bar({ ratio, color, delay }: { ratio: number; color: string; delay: number }) {
  return (
    <div className="h-2 rounded-full bg-steel-100">
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: ratio <= 0 ? 0 : `${Math.max(2, ratio * 100)}%` }}
        transition={{ duration: 0.7, delay, ease: [0.2, 0.7, 0.2, 1] }}
      />
    </div>
  )
}

export interface UtilRow {
  id: string
  loadKg: number
  capacityKg: number
  used: boolean
}

export function UtilizationBars({ rows }: { rows: UtilRow[] }) {
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.id}>
          <div className="mb-1 flex items-baseline justify-between text-[12.5px]">
            <span className="flex items-center gap-2 font-bold text-ink">
              <span className="h-4 w-[3px] rounded-full" style={{ background: vehicleColor(r.id) }} />
              {r.id}
            </span>
            {r.used ? (
              <span className="tabular-nums text-ink-soft">
                <span className="font-bold text-ink">{Math.round((r.loadKg / r.capacityKg) * 100)}%</span>{' '}
                <span className="text-ink-mute">
                  {Math.round(r.loadKg)} of {r.capacityKg} kg
                </span>
              </span>
            ) : (
              <span className="text-ink-mute">Not needed</span>
            )}
          </div>
          <Meter value={r.used ? r.loadKg / r.capacityKg : 0} color={vehicleColor(r.id)} height={6} />
        </li>
      ))}
    </ul>
  )
}
