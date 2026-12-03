import { useSyncExternalStore } from 'react'
import { kmAt, pointAt, type RouteGeometry } from '../components/map/geometry'
import type { RoutePlan } from '../engine'
import { settingsStore } from './settings'

// ---------------------------------------------------------------------------
// Route replay. A small external store so that the 60 fps vehicle position
// only re-renders the few components that show it (the moving vehicle and the
// live readouts), not the whole app.
// ---------------------------------------------------------------------------

export type ReplayPhase = 'idle' | 'driving' | 'unloading' | 'returning' | 'done'

export interface ReplayState {
  vehicleId: string | null
  phase: ReplayPhase
  playing: boolean
  x: number
  y: number
  angle: number
  distancePx: number
  distanceKm: number
  totalKm: number
  stopsReached: number
  totalStops: number
  /** Delivery ids the vehicle has already served. */
  reachedIds: string[]
  /** Delivery the vehicle is heading to or serving (null on the way back). */
  currentStopId: string | null
}

const IDLE: ReplayState = {
  vehicleId: null,
  phase: 'idle',
  playing: false,
  x: 0,
  y: 0,
  angle: 0,
  distancePx: 0,
  distanceKm: 0,
  totalKm: 0,
  stopsReached: 0,
  totalStops: 0,
  reachedIds: [],
  currentStopId: null,
}

const SPEED_PX_PER_S = 190
const PAUSE_S = 0.85

let state: ReplayState = IDLE
const listeners = new Set<() => void>()

let raf = 0
let lastTime = 0
let geometry: RouteGeometry | null = null
let route: RoutePlan | null = null
let stopIndex = 0
let pauseLeft = 0
let displayAngle = 0

function emit(next: Partial<ReplayState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

function shortestTurn(from: number, to: number) {
  return ((((to - from) % 360) + 540) % 360) - 180
}

function tick(now: number) {
  if (!geometry || !route) return
  const dt = Math.min(0.05, (now - lastTime) / 1000) * settingsStore.get().replaySpeed
  lastTime = now

  if (state.playing) {
    if (pauseLeft > 0) {
      pauseLeft -= dt
      if (pauseLeft <= 0) {
        emit({
          phase: stopIndex >= route.stopIds.length ? 'returning' : 'driving',
          currentStopId: route.stopIds[stopIndex] ?? null,
        })
      }
    } else {
      const target = geometry.stopPx[stopIndex]
      const remaining = target - state.distancePx
      // Slow slightly when arriving at a stop so the vehicle does not skid to a halt.
      const speed = SPEED_PX_PER_S * Math.min(1, 0.3 + remaining / 55)
      const distancePx = Math.min(target, state.distancePx + speed * dt)
      const arrived = distancePx >= target - 0.01
      const p = pointAt(geometry, distancePx)
      displayAngle += shortestTurn(displayAngle, p.angle) * Math.min(1, dt * 10)

      if (!arrived) {
        emit({ distancePx, distanceKm: kmAt(geometry, distancePx), x: p.x, y: p.y, angle: displayAngle })
      } else if (stopIndex < route.stopIds.length) {
        const reached = route.stopIds[stopIndex]
        stopIndex += 1
        pauseLeft = PAUSE_S
        emit({
          distancePx: target,
          distanceKm: kmAt(geometry, target),
          x: p.x,
          y: p.y,
          angle: displayAngle,
          phase: 'unloading',
          stopsReached: stopIndex,
          reachedIds: [...state.reachedIds, reached],
          currentStopId: reached,
        })
      } else {
        emit({
          distancePx: target,
          distanceKm: route.distanceKm,
          x: p.x,
          y: p.y,
          phase: 'done',
          playing: false,
          currentStopId: null,
        })
        return
      }
    }
  }
  raf = requestAnimationFrame(tick)
}

export const replayStore = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  getSnapshot: () => state,

  start(g: RouteGeometry, r: RoutePlan) {
    cancelAnimationFrame(raf)
    geometry = g
    route = r
    stopIndex = 0
    pauseLeft = 0
    const p = pointAt(g, 0)
    const ahead = pointAt(g, 8)
    displayAngle = ahead.angle
    state = {
      ...IDLE,
      vehicleId: r.vehicleId,
      phase: 'driving',
      playing: true,
      x: p.x,
      y: p.y,
      angle: displayAngle,
      totalKm: r.distanceKm,
      totalStops: r.stopIds.length,
      currentStopId: r.stopIds[0] ?? null,
    }
    listeners.forEach((l) => l())
    lastTime = performance.now()
    raf = requestAnimationFrame(tick)
  },

  togglePause() {
    if (state.phase === 'idle' || state.phase === 'done') return
    emit({ playing: !state.playing })
  },

  stop() {
    cancelAnimationFrame(raf)
    geometry = null
    route = null
    if (state !== IDLE) {
      state = IDLE
      listeners.forEach((l) => l())
    }
  },
}

export function useReplay(): ReplayState {
  return useSyncExternalStore(replayStore.subscribe, replayStore.getSnapshot)
}

/** Delivery ids served so far in the current replay. Changes only when a stop is reached. */
export function useReplayReachedIds(): string[] {
  return useSyncExternalStore(replayStore.subscribe, () => state.reachedIds)
}

/** Which vehicle is being replayed (null when idle). Changes rarely, so it is cheap to subscribe to. */
export function useReplayVehicleId(): string | null {
  return useSyncExternalStore(replayStore.subscribe, () => state.vehicleId)
}
