import type { ReactNode } from 'react'

export type Tone = 'neutral' | 'ready' | 'active' | 'warn'

const TONES: Record<Tone, string> = {
  neutral: 'bg-steel-100 text-ink-soft',
  ready: 'bg-cobalt-tint text-cobalt-dark',
  active: 'bg-amber-tint text-amber-dark',
  warn: 'bg-alert-tint text-alert',
}

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[20px] items-center rounded-sm px-1.5 text-[11.5px] font-semibold ${TONES[tone]}`}>
      {children}
    </span>
  )
}
