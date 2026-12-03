import { ChevronDown } from 'lucide-react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

const BASE =
  'h-8 rounded border border-steel-300 bg-white text-[13px] text-ink transition-colors hover:border-steel-400 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20 disabled:bg-steel-50 disabled:text-ink-mute'

export function Select({
  className = '',
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <div className={`relative ${className}`}>
      <select {...rest} className={`${BASE} w-full cursor-pointer appearance-none pl-2.5 pr-7`}>
        {children}
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-mute"
        aria-hidden
      />
    </div>
  )
}

interface NumberProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: number
  onValue: (n: number) => void
  suffix?: string
}

/** Number input that only commits valid positive values. */
export function NumberField({ value, onValue, suffix, className = '', ...rest }: NumberProps) {
  return (
    <div className={`relative ${className}`}>
      <input
        {...rest}
        type="number"
        inputMode="numeric"
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (Number.isFinite(n) && n > 0) onValue(Math.round(n))
        }}
        className={`${BASE} w-full pl-2 text-right tabular-nums ${suffix ? 'pr-7' : 'pr-2'}`}
      />
      {suffix && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11.5px] text-ink-mute">
          {suffix}
        </span>
      )}
    </div>
  )
}

export function SectionLabel({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="text-[12.5px] font-bold tracking-[0.01em] text-ink">{children}</h3>
      {aside && <div className="text-[12px] text-ink-mute">{aside}</div>}
    </div>
  )
}
