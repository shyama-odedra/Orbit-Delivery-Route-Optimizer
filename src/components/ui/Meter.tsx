interface Props {
  /** 0..1 */
  value: number
  color?: string
  height?: number
}

/** Thin horizontal fill bar used for capacity utilization. */
export function Meter({ value, color = '#6D54C9', height = 4 }: Props) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-steel-200" style={{ height }}>
      <div
        className="h-full rounded-full transition-[width] duration-500 ease-out"
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }}
      />
    </div>
  )
}
