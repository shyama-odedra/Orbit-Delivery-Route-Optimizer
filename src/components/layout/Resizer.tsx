import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

interface Props {
  /** "vertical" is a bar between side-by-side panels; "horizontal" is a bar above a bottom panel. */
  orientation: 'vertical' | 'horizontal'
  label: string
  value: number
  min: number
  max: number
  /** True when dragging toward the start of the screen (left/up) makes the panel bigger. */
  invert?: boolean
  onChange: (size: number) => void
  onDragChange: (dragging: boolean) => void
  onReset: () => void
}

const STEP = 16

/**
 * Drag handle that is also a keyboard-operable separator (arrow keys, double-click to reset).
 * Uses pointer capture, so there are no document-level listeners to clean up.
 */
export function Resizer({ orientation, label, value, min, max, invert = false, onChange, onDragChange, onReset }: Props) {
  const start = useRef<{ pos: number; size: number } | null>(null)
  const vertical = orientation === 'vertical'
  const clampSize = (n: number) => Math.max(min, Math.min(max, Math.round(n)))

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { pos: vertical ? e.clientX : e.clientY, size: value }
    onDragChange(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const delta = ((vertical ? e.clientX : e.clientY) - start.current.pos) * (invert ? -1 : 1)
    onChange(clampSize(start.current.size + delta))
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    start.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    onDragChange(false)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const growKey = vertical ? (invert ? 'ArrowLeft' : 'ArrowRight') : invert ? 'ArrowUp' : 'ArrowDown'
    const shrinkKey = vertical ? (invert ? 'ArrowRight' : 'ArrowLeft') : invert ? 'ArrowDown' : 'ArrowUp'
    const step = e.shiftKey ? STEP * 3 : STEP
    if (e.key === growKey) {
      e.preventDefault()
      onChange(clampSize(value + step))
    } else if (e.key === shrinkKey) {
      e.preventDefault()
      onChange(clampSize(value - step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onChange(min)
    } else if (e.key === 'End') {
      e.preventDefault()
      onChange(max)
    }
  }

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={`${label}. Drag, or use arrow keys. Double-click to reset.`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={`group relative z-10 shrink-0 touch-none bg-steel-200 transition-colors hover:bg-lav focus-visible:bg-lav ${
        vertical ? 'w-px cursor-col-resize' : 'h-px cursor-row-resize'
      }`}
    >
      {/* Wider invisible hit area so the 1px line is easy to grab */}
      <span className={`absolute ${vertical ? '-inset-x-[3px] inset-y-0' : '-inset-y-[3px] inset-x-0'}`} />
    </div>
  )
}
