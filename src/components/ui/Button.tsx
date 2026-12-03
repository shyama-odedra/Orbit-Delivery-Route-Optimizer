import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary:
    'border border-cobalt-dark/30 bg-lav text-ink hover:bg-[#B4A1FB] active:translate-y-px disabled:border-steel-200 disabled:bg-steel-100 disabled:text-ink-mute',
  secondary:
    'bg-white text-ink border border-steel-300 hover:border-steel-400 hover:bg-steel-50 active:translate-y-px disabled:text-ink-mute/60 disabled:hover:bg-white disabled:hover:border-steel-300',
  ghost: 'text-ink-soft hover:bg-steel-100 hover:text-ink active:translate-y-px disabled:text-ink-mute/50 disabled:hover:bg-transparent',
}

const SIZES: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-[12px] gap-1.5',
  md: 'h-8 px-3 text-[13px] gap-1.5',
  lg: 'h-10 px-4 text-[14px] gap-2',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  icon?: ReactNode
}

export function Button({ variant = 'secondary', size = 'md', icon, className = '', children, ...rest }: Props) {
  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center rounded font-semibold transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 items-center justify-center rounded text-ink-soft transition-colors hover:bg-steel-100 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      {children}
    </button>
  )
}
