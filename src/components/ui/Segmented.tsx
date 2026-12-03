import { motion } from 'framer-motion'
import { useId } from 'react'

interface Option<T extends string> {
  value: T
  label: string
  count?: number
  disabled?: boolean
}

interface Props<T extends string> {
  options: Option<T>[]
  value: T
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  ariaLabel: string
}

/** Compact segmented control with a sliding selection. */
export function Segmented<T extends string>({ options, value, onChange, size = 'md', ariaLabel }: Props<T>) {
  const id = useId()
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex items-center rounded bg-steel-100 p-0.5"
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={`relative rounded-[4px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              size === 'sm' ? 'h-6 px-2.5 text-[12px]' : 'h-7 px-3 text-[12.5px]'
            } ${active ? 'text-ink' : 'text-ink-mute hover:text-ink'}`}
          >
            {active && (
              <motion.span
                layoutId={`seg-${id}`}
                className="absolute inset-0 rounded-[4px] bg-white shadow-[0_1px_2px_rgba(41,38,61,0.14)]"
                transition={{ type: 'spring', stiffness: 520, damping: 40 }}
              />
            )}
            <span className="relative flex items-center gap-1.5">
              {o.label}
              {o.count !== undefined && (
                <span className={`tabular-nums ${active ? 'text-ink-mute' : 'text-ink-mute/70'}`}>{o.count}</span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
