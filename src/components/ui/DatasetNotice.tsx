import { Chip } from './Chip'

export const SAMPLE_DATA_TEXT =
  'Sample data: a schematic road network with demo deliveries and a template fleet. These are not real roads, live traffic, or vehicle positions.'

/** Compact label for page headers. */
export function SampleBadge() {
  return (
    <span title={SAMPLE_DATA_TEXT}>
      <Chip tone="warn">Sample data</Chip>
    </span>
  )
}

/** Full sentence for places that have room for it. */
export function DatasetNotice({ className = '' }: { className?: string }) {
  return (
    <p className={`rounded-md bg-peach-soft px-3 py-2 text-[12.5px] leading-snug text-ink ${className}`} role="note">
      <span className="font-bold">Sample data. </span>
      {SAMPLE_DATA_TEXT.replace('Sample data: ', '').replace(/^./, (c) => c.toUpperCase())}
    </p>
  )
}
