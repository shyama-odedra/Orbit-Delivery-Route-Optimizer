import { motion } from 'framer-motion'
import type { OptimizationResult } from '../../engine'
import { fmtKm, fmtNum, fmtPct } from '../../utils/format'
import { Chip } from '../ui/Chip'

interface RowSpec {
  label: string
  baseline: number
  optimized: number
  format: (n: number) => string
  /** Lower is better for distance, vehicles and km per delivery; higher is better for utilization. */
  lowerIsBetter: boolean
  /** How to describe the change. */
  delta: (b: number, o: number) => string
  /** True when the figures are only meaningful if both plans served the same deliveries. */
  needsSameWorkload?: boolean
}

const pctChange = (b: number, o: number) => (b === 0 ? '0%' : `${o - b >= 0 ? '+' : '\u2212'}${Math.abs(((o - b) / b) * 100).toFixed(1)}%`)

export function comparisonRows(result: OptimizationResult): RowSpec[] {
  const b = result.baseline.metrics
  const o = result.optimized.metrics
  return [
    {
      label: 'Total distance',
      baseline: b.totalDistanceKm,
      optimized: o.totalDistanceKm,
      format: (n) => fmtKm(n),
      lowerIsBetter: true,
      delta: pctChange,
      needsSameWorkload: true,
    },
    {
      label: 'Deliveries served',
      baseline: b.deliveriesAssigned,
      optimized: o.deliveriesAssigned,
      format: (n) => String(n),
      lowerIsBetter: false,
      delta: (x, y) => (y === x ? 'Same' : `${y - x > 0 ? '+' : '\u2212'}${Math.abs(y - x)}`),
    },
    {
      label: 'Vehicles used',
      baseline: b.vehiclesUsed,
      optimized: o.vehiclesUsed,
      format: (n) => String(n),
      lowerIsBetter: true,
      delta: (x, y) => (y === x ? 'No change' : `${y - x > 0 ? '+' : '\u2212'}${Math.abs(y - x)}`),
    },
    {
      label: 'Capacity utilization',
      baseline: b.capacityUtilization,
      optimized: o.capacityUtilization,
      format: (n) => fmtPct(n),
      lowerIsBetter: false,
      delta: (x, y) => `${y - x >= 0 ? '+' : '\u2212'}${Math.abs(Math.round((y - x) * 100))} pts`,
    },
    {
      label: 'Distance per served delivery (km)',
      baseline: b.kmPerDelivery,
      optimized: o.kmPerDelivery,
      format: (n) => fmtNum(n, 2),
      lowerIsBetter: true,
      delta: pctChange,
    },
  ]
}

function Bar({ ratio, color, delay }: { ratio: number; color: string; delay: number }) {
  return (
    <div className="h-2 w-full rounded-full bg-steel-100">
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(2, Math.min(1, ratio) * 100)}%` }}
        transition={{ duration: 0.8, delay, ease: [0.2, 0.7, 0.2, 1] }}
      />
    </div>
  )
}

/** Baseline and Orbit side by side for the four headline measures. */
export function ComparisonRows({ result, compact = false }: { result: OptimizationResult; compact?: boolean }) {
  const rows = comparisonRows(result)
  const c = result.comparison
  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-5'}>
      <div className="flex items-center gap-4 text-[12px] text-ink-mute">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-full bg-steel-400" /> Baseline
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3.5 rounded-full bg-cobalt" /> Orbit optimized
        </span>
      </div> 

      {rows.map((r, i) => {
        const max = Math.max(r.baseline, r.optimized, 1e-9)
        const better = r.lowerIsBetter ? r.optimized < r.baseline : r.optimized > r.baseline
        const same = Math.abs(r.optimized - r.baseline) < 1e-9
        const unfair = r.needsSameWorkload && !c.valid
        return (
          <div key={r.label} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-ink">{r.label}</span>
              <Chip tone={unfair ? 'warn' : same ? 'neutral' : better ? 'ready' : 'warn'}>{unfair ? 'Different workload' : r.delta(r.baseline, r.optimized)}</Chip>
            </div>
            <div className="grid grid-cols-[1fr_64px] items-center gap-x-3 gap-y-1">
              <Bar ratio={r.baseline / max} color="#A39BB8" delay={0.05 + i * 0.07} />
              <span className="text-right text-[12.5px] tabular-nums text-ink-mute">{r.format(r.baseline)}</span>
              <Bar ratio={r.optimized / max} color="#6D54C9" delay={0.12 + i * 0.07} />
              <span className="text-right text-[12.5px] font-bold tabular-nums text-ink">{r.format(r.optimized)}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
