import { motion } from 'framer-motion'
import { memo } from 'react'
import type { RouteGeometry } from './geometry'
import { useReplay, useReplayVehicleId } from '../../state/replayStore'
import { useMotionAllowed } from '../../state/settings'

const INK = '#29263D'
const SELECT_CASING = '#4B3A9E'

interface Props {
  geometries: Map<string, RouteGeometry>
  selectedId: string | null
  hidden: string[]
  mode: 'optimized' | 'baseline'
  /** Changing this replays the draw-in animation. */
  version: number
  colorOf: (id: string) => string
  /** SVG dash pattern per route; empty string means solid. Lets routes be told apart without colour. */
  dashOf: (id: string) => string
  onSelect: (id: string) => void
  suppressClick: () => boolean
}

/** Draws every route line, with the selected one on top. */
export const RouteLayer = memo(function RouteLayer({
  geometries,
  selectedId,
  hidden,
  mode,
  version,
  colorOf,
  dashOf,
  onSelect,
  suppressClick,
}: Props) {
  const replayVehicle = useReplayVehicleId()
  const motionOn = useMotionAllowed()
  const entries = [...geometries.entries()].filter(([id]) => !hidden.includes(id))
  // Selected route last so it sits above the others.
  entries.sort(([a], [b]) => Number(a === selectedId) - Number(b === selectedId))

  return (
    <g>
      {entries.map(([id, g], i) => {
        const selected = selectedId === id
        const dim = selectedId !== null && !selected
        const color = colorOf(id)
        const replaying = replayVehicle === id
        const width = selected ? 5.6 : dim ? 3.4 : 4.6
        const opacity = replaying ? 0.28 : dim ? 0.3 : 1
        const baseline = mode === 'baseline'

        const dash = baseline ? '9 6' : dashOf(id)
        const draw = motionOn ? 1.15 : 0
        const casing = selected ? SELECT_CASING : INK

        return (
          <g key={`${version}-${mode}-${id}`}>
            {/* Dark casing: keeps every pastel route visible against the pale map and marks the selected route. */}
            <motion.path
              d={g.d}
              fill="none"
              stroke={casing}
              strokeWidth={width + (selected ? 5.2 : 3.2)}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={baseline || !motionOn ? { opacity: 0 } : { pathLength: 0 }}
              animate={baseline || !motionOn ? { opacity: opacity * 0.9 } : { pathLength: 1 }}
              transition={{ duration: baseline ? 0.35 : draw, delay: baseline ? 0 : 0.25 + i * 0.12, ease: 'easeInOut' }}
              style={{ opacity: opacity * 0.9, transition: 'opacity 0.25s' }}
            />
            {dash === '' ? (
              <motion.path
                d={g.d}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={motionOn ? { pathLength: 0 } : { opacity: 0 }}
                animate={motionOn ? { pathLength: 1 } : { opacity }}
                transition={{ duration: draw, delay: 0.25 + i * 0.12, ease: 'easeInOut' }}
                style={{ opacity, transition: 'opacity 0.25s, stroke-width 0.25s' }}
              />
            ) : (
              <motion.path
                d={g.d}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeLinecap="butt"
                strokeLinejoin="round"
                strokeDasharray={dash}
                initial={{ opacity: 0 }}
                animate={{ opacity }}
                transition={{ duration: 0.35, delay: baseline ? 0 : motionOn ? 0.6 + i * 0.12 : 0 }}
              />
            )}

            {/* Direction chevrons along the route */}
            {!dim &&
              !replaying &&
              g.chevrons.map((c, k) => (
                <motion.path
                  key={k}
                  d="M-2.5 -3.1 L2.2 0 L-2.5 3.1"
                  transform={`translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${c.angle.toFixed(0)})`}
                  fill="none"
                  stroke={INK}
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.95 }}
                  transition={{ delay: baseline ? 0.2 : 1.1 + i * 0.12, duration: 0.4 }}
                  pointerEvents="none"
                />
              ))}

            {/* Wide invisible stroke so thin lines are easy to click */}
            <path
              d={g.d}
              fill="none"
              stroke="transparent"
              strokeWidth={16}
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="stroke"
              data-hit="1"
              style={{ cursor: 'pointer' }}
              onClick={() => {
                if (!suppressClick()) onSelect(id)
              }}
            />
          </g>
        )
      })}
      {entries.map(([id, g]) => (
        <ReplayTrail key={`trail-${id}`} id={id} g={g} color={colorOf(id)} />
      ))}
    </g>
  )
})

/** The part of the route already driven during a replay, drawn bright over the dimmed line. */
function ReplayTrail({ id, g, color }: { id: string; g: RouteGeometry; color: string }) {
  const replay = useReplay()
  if (replay.vehicleId !== id) return null
  return (
    <g pointerEvents="none">
      <path
        d={g.d}
        fill="none"
        stroke={INK}
        strokeWidth={9}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={`${replay.distancePx} ${g.lengthPx + 40}`}
        opacity={0.9}
      />
      <path
        d={g.d}
        fill="none"
        stroke={color}
        strokeWidth={5.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={`${replay.distancePx} ${g.lengthPx + 40}`}
      />
    </g>
  )
}
