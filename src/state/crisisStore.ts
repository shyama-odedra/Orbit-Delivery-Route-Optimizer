import { useSyncExternalStore } from 'react'
import { applyEvent, createSession, resetSession, type ScenarioSession } from '../domain/scenario'
import type { DispatchState, Disruption, ReoptOptions } from '../domain/reoptimize'

// ---------------------------------------------------------------------------
// Crisis Simulator state. Entirely separate from the live planner: the session
// works on a frozen snapshot, so nothing here can change the planner's plan.
// ---------------------------------------------------------------------------

export interface CrisisState {
  session: ScenarioSession | null
  /** Show the untouched original plan instead of the scenario (events are kept). */
  viewOriginal: boolean
  /** Which applied event's result is open, 1-based. */
  selectedStep: number | null
  lastError: { error: string; issues: string[] } | null
}

const INITIAL: CrisisState = { session: null, viewOriginal: false, selectedStep: null, lastError: null }
let state: CrisisState = INITIAL
const listeners = new Set<() => void>()
const set = (next: CrisisState) => {
  state = next
  listeners.forEach((l) => l())
}

export const crisisStore = {
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  get: () => state,
  /** Take a snapshot of the planner's current plan and begin a fresh session. */
  start: (base: DispatchState) => set({ session: createSession(base), viewOriginal: false, selectedStep: null, lastError: null }),
  /** Apply an event. Returns true on success. Errors are stored for display, never swallowed. */
  apply(disruption: Disruption, atMin: number, options?: ReoptOptions): boolean {
    if (!state.session) return false
    const out = applyEvent(state.session, disruption, atMin, options)
    if (!out.ok) {
      set({ ...state, lastError: { error: out.error, issues: out.issues } })
      return false
    }
    set({ session: out.session, viewOriginal: false, selectedStep: out.step.index, lastError: null })
    return true
  },
  /** Reset Scenario: remove every event and go back to the snapshot. */
  reset: () => state.session && set({ session: resetSession(state.session), viewOriginal: false, selectedStep: null, lastError: null }),
  /** Return to Original Plan: look at the original plan again, keeping the events so they can be resumed. */
  setViewOriginal: (viewOriginal: boolean) => set({ ...state, viewOriginal }),
  selectStep: (selectedStep: number | null) => set({ ...state, selectedStep, viewOriginal: false }),
  clearError: () => set({ ...state, lastError: null }),
}

export const useCrisis = (): CrisisState => useSyncExternalStore(crisisStore.subscribe, crisisStore.get)
