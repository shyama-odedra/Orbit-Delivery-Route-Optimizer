import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react'
import { buildRouteGeometry, type RouteGeometry } from '../components/map/geometry'
import { cityNetwork, localityNodes } from '../data/cityNetwork'
import {
  DEFAULT_DEPOT_ID,
  DEFAULT_VEHICLE_COUNT,
  FALLBACK_VEHICLE_COLOR,
  FLEET_TEMPLATES,
  MAX_VEHICLES,
  defaultStartMs,
  withSampleDeadlines,
  ROUTE_DASH,
  SAMPLE_DELIVERIES,
  VEHICLE_COLORS,
} from '../data/sampleData'
import {
  OptimizationError,
  RoadGraph,
  optimize,
  type Delivery,
  type EngineEvent,
  type GraphNode,
  type OptimizationResult,
  type OptimizationStage,
  type Plan,
  type Priority,
  type Vehicle,
} from '../engine'
import { validateFleet } from '../domain/fleet'
import { replayStore } from './replayStore'
import type { StopInfo } from './status'

// ---------------------------------------------------------------------------
// App state. The UI never calls the algorithms directly: it sends a request
// (depot, deliveries, vehicles) to `optimize()` and renders what comes back.
//
//   inputs  ->  optimize()  ->  OptimizationResult  ->  map / panels / charts
// ---------------------------------------------------------------------------

export type PageId = 'map' | 'dispatch' | 'routes' | 'tracking' | 'crisis' | 'whatif' | 'lab' | 'fleet' | 'deliveries' | 'analytics' | 'settings'
export type MapMode = 'optimized' | 'baseline'
export type RightTab = 'summary' | 'route'

/** Names for the stages the engine really reports (see OptimizationStage). */
export const STAGE_LABEL: Record<OptimizationStage, string> = {
  analyze: 'Validate input',
  paths: 'Shortest paths (Dijkstra)',
  assign: 'Baseline and assignment',
  sequence: '2-opt improvement',
  ready: 'Compare and finish',
}

const EXTRA_RECIPIENTS = ['Bhavsar Traders', 'Chauhan Stores', 'Solanki Pharma', 'Rana Electricals', 'Jani Garments']

interface State {
  page: PageId
  depotId: string
  deliveries: Delivery[]
  vehicles: Vehicle[]
  result: OptimizationResult | null
  /** Bumps on every new result so the map can replay its draw-in animation. */
  resultVersion: number
  /** True from the moment Run is pressed until the engine returns. */
  optimizing: boolean
  error: string | null
  /** Every problem found when the engine rejected the input. */
  errorIssues: string[]
  /** Recorded engine event the person is looking at in the timeline. */
  selectedEventSeq: number | null
  selectedVehicleId: string | null
  selectedDeliveryId: string | null
  mapMode: MapMode
  hiddenRoutes: string[]
  rightTab: RightTab
  /** Assumed departure of every vehicle (ms since epoch). Shown wherever an ETA is shown. */
  startMs: number
  /** Extra minutes added to every stop's ETA. */
  bufferMinutes: number
}

type EditPatch = Partial<Pick<State, 'depotId' | 'deliveries' | 'vehicles'>>

type Action =
  | { type: 'page'; page: PageId }
  | { type: 'edit'; patch: EditPatch }
  | { type: 'reset' }
  | { type: 'optimizeStart' }
  | { type: 'selectEvent'; seq: number | null }
  | { type: 'optimizeDone'; result: OptimizationResult }
  | { type: 'error'; message: string; issues: string[] }
  | { type: 'selectRoute'; vehicleId: string | null }
  | { type: 'selectDelivery'; id: string | null }
  | { type: 'mapMode'; mode: MapMode }
  | { type: 'toggleRoute'; vehicleId: string }
  | { type: 'rightTab'; tab: RightTab }
  | { type: 'timing'; startMs?: number; bufferMinutes?: number }

function defaultVehicles(count = DEFAULT_VEHICLE_COUNT): Vehicle[] {
  return FLEET_TEMPLATES.slice(0, count).map((v) => ({ ...v }))
}

function runEngine(depotId: string, deliveries: Delivery[], vehicles: Vehicle[]) {
  return optimize({ network: cityNetwork, depotId, deliveries, vehicles })
}

function initialState(): State {
  const vehicles = defaultVehicles()
  const startMs = defaultStartMs()
  const deliveries = withSampleDeadlines(SAMPLE_DELIVERIES, startMs)
  return {
    page: 'map',
    depotId: DEFAULT_DEPOT_ID,
    deliveries,
    vehicles,
    result: runEngine(DEFAULT_DEPOT_ID, deliveries, vehicles),
    resultVersion: 1,
    optimizing: false,
    error: null,
    errorIssues: [],
    selectedEventSeq: null,
    selectedVehicleId: null,
    selectedDeliveryId: null,
    mapMode: 'optimized',
    hiddenRoutes: [],
    rightTab: 'summary',
    startMs,
    bufferMinutes: 0,
  }
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'page':
      return { ...state, page: action.page }
    case 'edit':
      // Any change to the inputs makes the current plan out of date, so it is cleared.
      return {
        ...state,
        ...action.patch,
        result: null,
        error: null,
        errorIssues: [],
        selectedEventSeq: null,
        selectedVehicleId: null,
        hiddenRoutes: [],
        mapMode: 'optimized',
        rightTab: 'summary',
      }
    case 'reset':
      return { ...initialState(), page: state.page }
    case 'optimizeStart':
      return { ...state, optimizing: true, error: null, errorIssues: [] }
    case 'selectEvent':
      return { ...state, selectedEventSeq: action.seq }
    case 'optimizeDone':
      return {
        ...state,
        result: action.result,
        resultVersion: state.resultVersion + 1,
        optimizing: false,
        error: null,
        errorIssues: [],
        selectedEventSeq: null,
        selectedVehicleId: null,
        hiddenRoutes: [],
        mapMode: 'optimized',
        rightTab: 'summary',
      }
    case 'error':
      return { ...state, optimizing: false, error: action.message, errorIssues: action.issues }
    case 'selectRoute':
      return {
        ...state,
        selectedVehicleId: action.vehicleId,
        rightTab: action.vehicleId ? 'route' : 'summary',
        hiddenRoutes: action.vehicleId ? state.hiddenRoutes.filter((v) => v !== action.vehicleId) : state.hiddenRoutes,
      }
    case 'selectDelivery':
      return { ...state, selectedDeliveryId: action.id }
    case 'mapMode':
      return { ...state, mapMode: action.mode }
    case 'toggleRoute': {
      const hidden = state.hiddenRoutes.includes(action.vehicleId)
        ? state.hiddenRoutes.filter((v) => v !== action.vehicleId)
        : [...state.hiddenRoutes, action.vehicleId]
      return {
        ...state,
        hiddenRoutes: hidden,
        selectedVehicleId: state.selectedVehicleId === action.vehicleId && hidden.includes(action.vehicleId) ? null : state.selectedVehicleId,
      }
    }
    case 'timing':
      // Timing only changes ETAs, which are computed from the plan on demand, so the plan stays valid.
      return { ...state, startMs: action.startMs ?? state.startMs, bufferMinutes: action.bufferMinutes ?? state.bufferMinutes }
    case 'rightTab':
      return { ...state, rightTab: action.tab }
  }
}

// ---------------------------------------------------------------------------
// Static helpers shared by the whole app
// ---------------------------------------------------------------------------

const graph = new RoadGraph(cityNetwork)
export const nodeById: Map<string, GraphNode> = graph.nodes
export const nodeName = (id: string) => nodeById.get(id)?.name ?? id
const PALETTE = Object.values(VEHICLE_COLORS)
const DASHES = Object.values(ROUTE_DASH)
const hashId = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
/** Known vehicles keep their colour and dash. Added vehicles get a stable one derived from their id. */
export const vehicleColor = (id: string) => VEHICLE_COLORS[id] ?? PALETTE[hashId(id) % PALETTE.length] ?? FALLBACK_VEHICLE_COLOR
export const vehicleDash = (id: string) => ROUTE_DASH[id] ?? DASHES[hashId(id) % DASHES.length] ?? ''

/** Build drawable geometry for every route of a plan. */
export function geometriesFor(plan: Plan | null, vehicles: Vehicle[]): Map<string, RouteGeometry> {
  const out = new Map<string, RouteGeometry>()
  if (!plan) return out
  for (const route of plan.routes) {
    const lane = Math.max(0, vehicles.findIndex((v) => v.id === route.vehicleId))
    out.set(
      route.vehicleId,
      buildRouteGeometry(route, nodeById, (a, b) => graph.edgeBetween(a, b)?.distanceKm ?? 0, lane),
    )
  }
  return out
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

export interface PlannerApi extends State {
  /** The plan currently shown (optimized or baseline), or null before a run. */
  plan: Plan | null
  geometries: Map<string, RouteGeometry>
  deliveryById: Map<string, Delivery>
  stopInfo: Map<string, StopInfo>
  freeLocalities: GraphNode[]
  isOptimizing: boolean

  setPage: (page: PageId) => void
  setDepot: (id: string) => void
  setVehicleCount: (n: number) => void
  setVehicleCapacity: (id: string, kg: number) => void
  /** Replace the whole fleet. Returns the problems found; when there are any, nothing is changed. */
  setVehicles: (vehicles: Vehicle[]) => string[]
  setStartMs: (ms: number) => void
  setBufferMinutes: (n: number) => void
  updateDelivery: (id: string, patch: Partial<Pick<Delivery, 'weightKg' | 'priority' | 'deadline' | 'serviceMinutes'>>) => void
  addDelivery: (nodeId: string, weightKg: number, priority: Priority) => void
  removeDelivery: (id: string) => void
  resetSample: () => void
  runOptimization: () => void
  selectRoute: (vehicleId: string | null) => void
  selectDelivery: (id: string | null) => void
  selectEvent: (event: EngineEvent | null) => void
  setMapMode: (mode: MapMode) => void
  toggleRoute: (vehicleId: string) => void
  setRightTab: (tab: RightTab) => void
  startReplay: (vehicleId: string) => void
}

const Ctx = createContext<PlannerApi | null>(null)

export function PlannerProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const timers = useRef<number[]>([])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const plan = state.result ? state.result[state.mapMode] : null
  const geometries = useMemo(() => geometriesFor(plan, state.vehicles), [plan, state.vehicles])

  const deliveryById = useMemo(() => new Map(state.deliveries.map((d) => [d.id, d])), [state.deliveries])

  const stopInfo = useMemo(() => {
    const map = new Map<string, StopInfo>()
    plan?.routes.forEach((route) =>
      route.stopIds.forEach((id, i) => map.set(id, { vehicleId: route.vehicleId, stopNumber: i + 1 })),
    )
    return map
  }, [plan])

  const freeLocalities = useMemo(() => {
    const used = new Set(state.deliveries.map((d) => d.nodeId))
    return localityNodes.filter((n) => !used.has(n.id))
  }, [state.deliveries])

  // A replay belongs to one route in one plan: stop it whenever any of those change.
  useEffect(() => {
    replayStore.stop()
  }, [state.result, state.mapMode, state.selectedVehicleId])

  const edit = useCallback((patch: EditPatch) => {
    replayStore.stop()
    dispatch({ type: 'edit', patch })
  }, [])

  const api: PlannerApi = {
    ...state,
    plan,
    geometries,
    deliveryById,
    stopInfo,
    freeLocalities,
    isOptimizing: state.optimizing,

    setPage: (page) => dispatch({ type: 'page', page }),
    setDepot: (id) => edit({ depotId: id }),

    setVehicleCount: (n) => {
      const count = Math.max(1, Math.min(MAX_VEHICLES, n))
      edit({ vehicles: Array.from({ length: count }, (_, i) => state.vehicles[i] ?? { ...FLEET_TEMPLATES[i] }) })
    },
    setVehicles: (vehicles) => {
      const issues = validateFleet(vehicles).map((i) => i.message)
      if (vehicles.length === 0) issues.push('Keep at least one vehicle.')
      if (issues.length === 0) edit({ vehicles })
      return issues
    },
    setStartMs: (ms) => {
      if (Number.isFinite(ms)) dispatch({ type: 'timing', startMs: ms })
    },
    setBufferMinutes: (n) => {
      if (Number.isFinite(n) && n >= 0) dispatch({ type: 'timing', bufferMinutes: n })
    },
    setVehicleCapacity: (id, kg) =>
      edit({ vehicles: state.vehicles.map((v) => (v.id === id ? { ...v, capacityKg: kg } : v)) }),

    updateDelivery: (id, patch) =>
      edit({ deliveries: state.deliveries.map((d) => (d.id === id ? { ...d, ...patch } : d)) }),
    addDelivery: (nodeId, weightKg, priority) => {
      const nextNumber = Math.max(1040, ...state.deliveries.map((d) => Number(d.id.replace('D-', '')) || 0)) + 1
      const recipient = EXTRA_RECIPIENTS[(state.deliveries.length + nextNumber) % EXTRA_RECIPIENTS.length]
      edit({ deliveries: [...state.deliveries, { id: `D-${nextNumber}`, nodeId, recipient, weightKg, priority }] })
    },
    removeDelivery: (id) => {
      if (state.selectedDeliveryId === id) dispatch({ type: 'selectDelivery', id: null })
      edit({ deliveries: state.deliveries.filter((d) => d.id !== id) })
    },
    resetSample: () => {
      replayStore.stop()
      dispatch({ type: 'reset' })
    },

    runOptimization: () => {
      if (state.optimizing) return
      replayStore.stop()
      dispatch({ type: 'optimizeStart' })
      // Let the browser paint the "running" state for one frame, then run the real engine.
      // There is no artificial delay: the engine itself takes a few milliseconds.
      timers.current.push(
        window.setTimeout(() => {
          try {
            dispatch({ type: 'optimizeDone', result: runEngine(state.depotId, state.deliveries, state.vehicles) })
          } catch (e) {
            if (e instanceof OptimizationError) dispatch({ type: 'error', message: 'The input cannot be planned.', issues: e.issues })
            else dispatch({ type: 'error', message: e instanceof Error ? e.message : 'Optimization failed.', issues: [] })
          }
        }, 0),
      )
    },

    selectRoute: (vehicleId) => dispatch({ type: 'selectRoute', vehicleId }),
    selectDelivery: (id) => dispatch({ type: 'selectDelivery', id }),
    selectEvent: (event) => {
      dispatch({ type: 'selectEvent', seq: event ? event.seq : null })
      if (!event) return
      // Show on the map what the event is about, when that object exists in the plan on screen.
      if (event.deliveryId && state.deliveries.some((d) => d.id === event.deliveryId)) dispatch({ type: 'selectDelivery', id: event.deliveryId })
      if (event.vehicleId && plan?.routes.some((r) => r.vehicleId === event.vehicleId)) dispatch({ type: 'selectRoute', vehicleId: event.vehicleId })
    },
    setMapMode: (mode) => dispatch({ type: 'mapMode', mode }),
    toggleRoute: (vehicleId) => dispatch({ type: 'toggleRoute', vehicleId }),
    setRightTab: (tab) => dispatch({ type: 'rightTab', tab }),

    startReplay: (vehicleId) => {
      const route = plan?.routes.find((r) => r.vehicleId === vehicleId)
      const geometry = geometries.get(vehicleId)
      if (route && geometry) replayStore.start(geometry, route)
    },
  }

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>
}

export function usePlanner(): PlannerApi {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('usePlanner must be used inside PlannerProvider')
  return ctx
}
