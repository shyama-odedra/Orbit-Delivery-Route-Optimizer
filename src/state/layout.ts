import { useSyncExternalStore } from 'react'

// ---------------------------------------------------------------------------
// Workspace layout: which panels are open and how big they are. Kept for the
// current browser session only (sessionStorage), because panel sizes are a
// working preference, not something to carry between visits.
// ---------------------------------------------------------------------------

export type PresetId = 'explore' | 'dispatch' | 'optimize'

export interface LayoutState {
  /** The preset last applied, or "custom" once any panel has been opened, closed or resized by hand. */
  preset: PresetId | 'custom'
  explorerOpen: boolean
  inspectorOpen: boolean
  timelineOpen: boolean
  /** Pixels. */
  explorerW: number
  inspectorW: number
  timelineH: number
}

export const LIMITS = {
  explorerW: [220, 480],
  inspectorW: [280, 560],
  timelineH: [120, 560],
} as const

/** The map area never gets narrower than this on desktop. */
export const MIN_CENTER_W = 360
/** The two 1px resize bars between the side panels and the map. */
const SEPARATOR_PX = 2
export const MIN_CENTER_H = 220

export const PRESETS: Record<PresetId, Omit<LayoutState, 'preset'>> = {
  // Map and network first: just a narrow explorer.
  explore: { explorerOpen: true, inspectorOpen: false, timelineOpen: false, explorerW: 260, inspectorW: 340, timelineH: 220 },
  // Vehicles on the left, assignment detail on the right.
  dispatch: { explorerOpen: true, inspectorOpen: true, timelineOpen: false, explorerW: 320, inspectorW: 380, timelineH: 220 },
  // Route inspector and an expanded optimization timeline.
  optimize: { explorerOpen: false, inspectorOpen: true, timelineOpen: true, explorerW: 300, inspectorW: 400, timelineH: 320 },
}

export const PRESET_LABEL: Record<PresetId, string> = { explore: 'Explore', dispatch: 'Dispatch', optimize: 'Optimize' }
export const DEFAULT_LAYOUT: LayoutState = { preset: 'dispatch', ...PRESETS.dispatch }

export const clamp = (n: number, [min, max]: readonly [number, number]): number => Math.max(min, Math.min(max, Math.round(n)))

/** Turn whatever was stored into a valid layout. Anything unusable falls back to the default. */
export function sanitizeLayout(raw: unknown): LayoutState {
  if (!raw || typeof raw !== 'object') return DEFAULT_LAYOUT
  const v = raw as Record<string, unknown>
  const num = (x: unknown, fallback: number, limits: readonly [number, number]) =>
    typeof x === 'number' && Number.isFinite(x) ? clamp(x, limits) : fallback
  const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback)
  const preset: LayoutState['preset'] = v.preset === 'explore' || v.preset === 'dispatch' || v.preset === 'optimize' || v.preset === 'custom' ? v.preset : 'dispatch'
  return {
    preset,
    explorerOpen: bool(v.explorerOpen, DEFAULT_LAYOUT.explorerOpen),
    inspectorOpen: bool(v.inspectorOpen, DEFAULT_LAYOUT.inspectorOpen),
    timelineOpen: bool(v.timelineOpen, DEFAULT_LAYOUT.timelineOpen),
    explorerW: num(v.explorerW, DEFAULT_LAYOUT.explorerW, LIMITS.explorerW),
    inspectorW: num(v.inspectorW, DEFAULT_LAYOUT.inspectorW, LIMITS.inspectorW),
    timelineH: num(v.timelineH, DEFAULT_LAYOUT.timelineH, LIMITS.timelineH),
  }
}

/**
 * Largest each docked panel may be so that the map area keeps its minimum size
 * and panels never overlap. `width`/`height` are the size of the area they share.
 */
export function maxSizes(layout: LayoutState, width: number, height: number) {
  const otherSide = (open: boolean, w: number) => (open ? w : 0)
  return {
    explorerW: Math.max(LIMITS.explorerW[0], Math.min(LIMITS.explorerW[1], width - MIN_CENTER_W - SEPARATOR_PX - otherSide(layout.inspectorOpen, layout.inspectorW))),
    inspectorW: Math.max(LIMITS.inspectorW[0], Math.min(LIMITS.inspectorW[1], width - MIN_CENTER_W - SEPARATOR_PX - otherSide(layout.explorerOpen, layout.explorerW))),
    timelineH: Math.max(LIMITS.timelineH[0], Math.min(LIMITS.timelineH[1], height - MIN_CENTER_H)),
  }
}

/** Shrink panels (never below their minimum) until everything fits in the given area. */
export function fitToViewport(layout: LayoutState, width: number, height: number): LayoutState {
  let { explorerW, inspectorW, timelineH } = layout
  const sideBudget = Math.max(0, width - MIN_CENTER_W - SEPARATOR_PX)
  const used = (layout.explorerOpen ? explorerW : 0) + (layout.inspectorOpen ? inspectorW : 0)
  if (used > sideBudget) {
    let over = used - sideBudget
    if (layout.inspectorOpen) {
      const cut = Math.min(over, inspectorW - LIMITS.inspectorW[0])
      inspectorW -= cut
      over -= cut
    }
    if (layout.explorerOpen && over > 0) explorerW -= Math.min(over, explorerW - LIMITS.explorerW[0])
  }
  timelineH = Math.min(timelineH, Math.max(LIMITS.timelineH[0], height - MIN_CENTER_H))
  return explorerW === layout.explorerW && inspectorW === layout.inspectorW && timelineH === layout.timelineH
    ? layout
    : { ...layout, explorerW, inspectorW, timelineH }
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const KEY = 'orbit.layout.v1'

function load(): LayoutState {
  try {
    const raw = window.sessionStorage.getItem(KEY)
    return raw ? sanitizeLayout(JSON.parse(raw)) : DEFAULT_LAYOUT
  } catch {
    return DEFAULT_LAYOUT
  }
}

let state: LayoutState = typeof window === 'undefined' ? DEFAULT_LAYOUT : load()
const listeners = new Set<() => void>()

function commit(next: LayoutState) {
  if (next === state) return
  state = next
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* sessionStorage unavailable: layout still works for this page view */
  }
  listeners.forEach((l) => l())
}

export const layoutStore = {
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  get: () => state,
  /** Any manual change makes the layout "custom". Changing the experiment (plan, selection) never touches this store. */
  patch(change: Partial<Omit<LayoutState, 'preset'>>) {
    commit({ ...state, ...change, preset: 'custom' })
  },
  /**
   * Shrink panels to fit the given area, without leaving the current preset. Always computed from the
   * store's current state (never from a copy captured earlier), so it cannot undo a change made in between.
   */
  fitToArea(width: number, height: number) {
    commit(fitToViewport(state, width, height))
  },
  applyPreset(id: PresetId) {
    commit({ preset: id, ...PRESETS[id] })
  },
  reset() {
    commit(DEFAULT_LAYOUT)
  },
}

export const useLayout = (): LayoutState => useSyncExternalStore(layoutStore.subscribe, layoutStore.get)
