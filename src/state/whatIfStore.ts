import { useSyncExternalStore } from 'react'
import { scenarioFromBase, type WhatIfBase, type WhatIfScenario } from '../domain/whatif'

// ---------------------------------------------------------------------------
// What-If Lab state: a list of scenarios, each a private copy of the planner
// inputs plus the user's changes. The planner's own data is never modified.
// ---------------------------------------------------------------------------

export const MAX_SCENARIOS = 6

export interface WhatIfState {
  base: WhatIfBase | null
  scenarios: WhatIfScenario[]
  selectedId: string | null
  referenceId: string | null
  counter: number
}

let state: WhatIfState = { base: null, scenarios: [], selectedId: null, referenceId: null, counter: 0 }
const listeners = new Set<() => void>()
const set = (next: WhatIfState) => {
  state = next
  listeners.forEach((l) => l())
}

export const whatIfStore = {
  subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  get: () => state,
  /** Copy the planner's current inputs as the base and start with one unchanged scenario. */
  init(base: WhatIfBase) {
    const first = scenarioFromBase(base, 's1', 'Current plan')
    set({ base: structuredClone(base), scenarios: [first], selectedId: 's1', referenceId: 's1', counter: 1 })
  },
  /** A new scenario starts as a copy of the base, or of the selected scenario when duplicating. */
  add(name?: string) {
    if (!state.base || state.scenarios.length >= MAX_SCENARIOS) return
    const n = state.counter + 1
    const id = `s${n}`
    const s = scenarioFromBase(state.base, id, name ?? `Scenario ${n}`)
    set({ ...state, scenarios: [...state.scenarios, s], selectedId: id, counter: n })
  },
  duplicate(id: string) {
    const src = state.scenarios.find((s) => s.id === id)
    if (!src || state.scenarios.length >= MAX_SCENARIOS) return
    const n = state.counter + 1
    const copy: WhatIfScenario = { ...structuredClone(src), id: `s${n}`, name: `${src.name} (copy)` }
    set({ ...state, scenarios: [...state.scenarios, copy], selectedId: copy.id, counter: n })
  },
  remove(id: string) {
    if (state.scenarios.length <= 1) return
    const scenarios = state.scenarios.filter((s) => s.id !== id)
    set({
      ...state,
      scenarios,
      selectedId: state.selectedId === id ? scenarios[0].id : state.selectedId,
      referenceId: state.referenceId === id ? scenarios[0].id : state.referenceId,
    })
  },
  update(id: string, change: (s: WhatIfScenario) => WhatIfScenario) {
    set({ ...state, scenarios: state.scenarios.map((s) => (s.id === id ? change(structuredClone(s)) : s)) })
  },
  select: (selectedId: string) => set({ ...state, selectedId }),
  setReference: (referenceId: string) => set({ ...state, referenceId }),
}

export const useWhatIf = (): WhatIfState => useSyncExternalStore(whatIfStore.subscribe, whatIfStore.get)
