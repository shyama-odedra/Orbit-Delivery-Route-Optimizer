# Orbit

Delivery route planning, dispatch and disruption response, running entirely in your browser.

You give Orbit a depot, deliveries and vehicles. It decides which vehicle serves each delivery within capacity, builds a route for each vehicle, compares the result with a first-come, first-served baseline, estimates arrival times and deadline risk, and can re-plan when something goes wrong. Every decision is recorded and explained.

> **Everything shown is sample data and simulation.** The road network is schematic, the deliveries and fleet are demo inputs, vehicle movement is simulated, and there is no live traffic. Orbit is **not connected to any GPS hardware or telematics provider**. Real tracking requires a configured telemetry source (see [Telemetry](#gps-simulation-versus-real-telemetry)).

## Run it

```bash
npm install          # also updates package-lock.json (see "Lockfile")
npm run dev          # http://localhost:5173
npm test             # Vitest, run once
npm run build        # type-check + production build
npm run check:engine # engine invariants without the UI
```

No API keys, accounts, backend or environment variables are needed, so there is no `.env.example`. After `npm install` the app works fully offline.

**Lockfile.** `vitest` is in `devDependencies` but `package-lock.json` could not be regenerated where these changes were made (no network). Run **`npm install`** (not `npm ci`) once and commit the updated lockfile.

## Features

| View | What it does |
| --- | --- |
| **Map** | Planner inputs (depot, fleet editor, deliveries with deadlines, departure time), schematic route map, plan summary |
| **Dispatch** | Which vehicle serves each delivery and why: capacity before/after, added km, rejected alternatives |
| **Routes** | Route list, baseline/optimized, route replay, per-stop ETA and deadline risk |
| **Vehicle Tracking** | Simulated positions along planned routes; the real-telemetry ingestion pipeline; per-vehicle detail |
| **Crisis Simulator** | Simulate a disruption, re-plan with the real engine, compare before/after, reset |
| **What-If Lab** | Compare up to six fleet / demand / cost scenarios side by side with evidence-based insights |
| **Optimization Lab** | The engine stage by stage; every assignment decision and every 2-opt move |
| **Fleet, Deliveries, Analytics, Settings** | Tables and charts from the current run; motion, intro and layout settings |

The workspace has a primary rail, a contextual explorer, a central work area, a contextual inspector and a bottom optimization timeline. Panels are docked (never overlay each other), resizable with the mouse or keyboard, collapsible, and have Explore / Dispatch / Optimize presets plus Reset Layout. Below 1024 px they become tabs.

## Algorithms

1. **Dijkstra** (`src/engine/dijkstra.ts`): shortest road distance between any two places.
2. **Capacity-aware cheapest insertion** (`assignDeliveries`): deliveries ordered by priority then weight; each goes where it adds the least distance among vehicles with room. Ties go to the vehicle with more room.
3. **2-opt** (`twoOptTraced`): reverse part of a route when that shortens it; repeat until nothing helps.
4. **Baseline** (`planBaseline`): deliveries in order received, vehicles filled in fleet order, never revisited.

These are heuristics: they find good plans, **not provably optimal ones**. Dijkstra alone does not solve the multi-vehicle routing problem.

**Engine capabilities added for dispatch:** a vehicle may start from any graph node (`startNodeId`) and may be unavailable (`available: false`); unreachable stops and unavailable vehicles are reported as unassigned with a reason instead of failing the run; `evaluateAssignments` scores an explicit plan on the same engine (used for the "before" side of re-optimization).

### Fair comparison

A distance saving is a like-for-like claim only when both plans serve exactly the same deliveries and respect capacity. Otherwise Orbit shows the difference, names the deliveries that differ and **withholds the percentage**. A longer optimized plan is reported as longer. A zero baseline never yields NaN or Infinity.

### Explainable optimizer

The engine records what it did (`result.events`, `assignmentTrace`, `twoOptMoves`). For each delivery: every candidate vehicle, its capacity before and after, added km, the outcome (chosen / costlier / no capacity / unavailable / cannot reach it) and whether a tie-break decided. Unassigned deliveries carry a code (`exceeds-all-capacities`, `insufficient-remaining-capacity`, `unreachable`, `vehicle-unavailable`, `no-vehicles`, `baseline-forward-only`). 2-opt shows initial distance, each accepted reversal with before/after/saved km, final distance, and whether more improvement was found. Explanations are built from these records; nothing is templated after the fact. Timings are measured with the browser clock during the run.

On the sample data **2-opt accepts zero moves** (cheapest insertion is already 2-opt optimal); the UI says so.

## Architecture and data flow

```
Planner inputs ─> validate ─> Dijkstra matrix ─> baseline
                                  └─> cheapest insertion ─> 2-opt ─> optimized plan ─> comparison
                                                                           │
   ETA + deadline risk (src/domain/eta) <───────────────────────────────────┤
   Re-optimization (src/domain/reoptimize) ─ uses the same engine ──────────┤
   Crisis session (scenario.ts)  · What-If (whatif.ts)  · Simulation (trackingSim.ts)
   Telemetry: adapter ─> TelemetryStore.ingest ─> TelemetryService (src/location)
```

| Folder | Contents |
| --- | --- |
| `src/engine` | Routing engine. Pure TypeScript, no UI imports. |
| `src/domain` | ETA, re-optimization, crisis sessions, What-If, fleet rules, simulation timeline, deviation detector |
| `src/location` | "Locate me", telemetry adapter interface, ingestion pipeline, mock adapter |
| `src/state` | Planner state, layout, settings, and stores for tracking, crisis and What-If |
| `src/components`, `src/pages` | UI |

The Crisis Simulator and What-If Lab work on **copies**. The planner's plan and inputs are never modified by them.

## Sample data versus live data

| | Status |
| --- | --- |
| Road network, deliveries, fleet | **Sample** (schematic; locality names are labels) |
| Sample deadlines | **Sample inputs** on 6 deliveries, editable and clearable |
| Distances, plans, ETAs, risk, cost | **Computed** from the inputs |
| Travel time | Road-class speeds (street 26 km/h, arterial 38 km/h) |
| Traffic / weather | **None** |
| Vehicle positions | **Simulated**, or **mock** test data. Never real unless a real adapter is connected |
| Historical data | **None** exists, so none is shown |

## GPS simulation versus real telemetry

**Simulation** (default, needs nothing): `src/domain/trackingSim.ts` turns a planned route into a timeline (drive each road at its class speed, then serve each stop) and computes position, heading, current/next stop, progress and remaining km at any simulated minute. Positions are on the **schematic map in map units**, labelled *Simulated* everywhere, and are never presented as GPS. Play, pause, resume, restart, 1x to 8x, and a time slider. With reduced motion the clock steps once per second.

**Real telemetry** (needs a source): every report passes through `TelemetryStore.ingest`, which accepts or rejects it with a reason. Checks: vehicle must be in the fleet; latitude within +/-90 and longitude within +/-180; `recordedAt` must be ISO 8601 **with** a UTC offset; not in the future (5 s skew); not stale on arrival (60 s); not a duplicate or out-of-order timestamp for that vehicle; optional speed >= 0, heading in [0, 360), accuracy >= 0. Rejected reports never change state. `TelemetryService` manages the subscription: `connect` releases any previous adapter, `disconnect` unsubscribes, stops its watchdog timer and ignores late reports, a source error releases everything, and a connected source that stays silent is reported as *silent*. The UI shows connection status, last report age, accuracy and stale/offline status, and says "Real telemetry connected" only for a non-mock adapter.

The **mock adapter** exercises this pipeline. The Tracking view's demo feed sends synthetic coordinates near 0 N, 0 E (deliberately nowhere real), labelled *MOCK*, with buttons that inject invalid, stale and unknown-vehicle reports. A geographic coordinate plot (local equirectangular projection, scale bar, **no basemap**) shows reported positions. Latitude/longitude are **never** drawn on the schematic map.

### Implementing a telemetry adapter

```ts
import type { TelemetryAdapter, VehiclePositionReport } from './src/location/vehicleTelemetry'

class MyProviderAdapter implements TelemetryAdapter {
  readonly id = 'my-provider'            // anything other than "mock" counts as a real source
  readonly label = 'My provider'
  subscribe(onReport: (r: VehiclePositionReport) => void, onError: (e: Error) => void) {
    const socket = openProviderStream(/* credentials from your own server, never the bundle */)
    socket.onmessage = (m) => onReport({ vehicleId: m.id, latitude: m.lat, longitude: m.lon,
      recordedAt: m.timeIso, source: 'telematics-api', speedKph: m.speed })
    socket.onerror = () => onError(new Error('stream failed'))
    return () => socket.close()          // must release everything
  }
}
// telemetryService.connect(new MyProviderAdapter())   (see src/state/trackingStore.ts)
```

No real provider integration is included: that needs credentials, provider documentation and a real data source. Keep secrets on a server you control.

### Route deviation from GPS

`assessDeviation` (`src/domain/deviation.ts`) compares reports with a planned path only when both are geographic. Rule: a deviation is **sustained** after N (default 3) consecutive valid, fresh reports farther than a threshold (default 150 m) from the path; one stray report is "monitoring"; stale or invalid reports are ignored. Because the sample routes are schematic, the UI reports it as **unavailable** and explains why. The Crisis Simulator offers a deterministic *simulated* deviation instead.

## Re-optimization

`reoptimize(state, disruption, atMin)` in `src/domain/reoptimize.ts`.

**Preserved:** deliveries completed at that minute (stay completed, stamped with their simulated completion time); each vehicle's last reached graph node (planning restarts there, not at the depot); capacities and availability; the road network except a closed road.
**Replanned:** every other open delivery, from scratch, by the same engine (cheapest insertion, then 2-opt).
**Events:** breakdown, temporary unavailability, capacity reduction, urgent delivery, cancellation, demand increase, simulated deviation, road closure.
**Before/after:** "before" is the original remaining work scored by `evaluateAssignments` under the new conditions (a broken vehicle's stops are unserved, an over-loaded vehicle is flagged infeasible); "after" is the new plan. Percentages are shown only when both serve the same deliveries.
**Safety:** `verifyPlan` checks capacity, availability, that completed deliveries are not re-planned, no duplicate stops, and that every road used exists. Any violation forces status `failed`. Statuses: `handled` (everything previously served is still served), `partial` (some cannot be), `failed` (no vehicle, or a rule violated).

**Limitations (stated in the UI too):** a vehicle between nodes restarts from the last node it reached; parcels on a broken vehicle are assumed transferable and the transfer is not modelled; capacity applies to parcels still to be delivered; it re-plans from scratch, so unaffected deliveries can also change vehicle (the explanation counts them); the event time is a simulated minute.

## Crisis Simulator workflow

1. **Start from current plan** (needs a plan matching the current inputs). A frozen copy is taken.
2. Choose an event, the affected vehicle / delivery / road / capacity, and the minute it happens.
3. Read **What will change**, computed from the current plan and simulated positions.
4. **Run simulation.** The real engine re-plans.
5. Read the before/after table, affected deliveries, deadline-risk changes, constraint violations and the explanation (inspector).
6. Apply more events (they build on each other), **Return to Original Plan** (view the untouched original, events kept), or **Reset Scenario** (remove all events).

Events are deterministic and cannot be applied twice (the same effect on the same target is refused; the picker also stops offering broken vehicles). Everything is labelled simulated.

## What-If Decision Lab workflow

1. **Start from current inputs.** Each scenario is a private copy of the planner inputs.
2. Edit a scenario: add, duplicate, remove vehicles, choose each type and capacity (positive finite; ids unique), demand multiplier, per-delivery weight / priority / removal, depot, departure time, cost assumptions.
3. Every change re-runs the engine for that scenario. Up to six scenarios compare side by side against a chosen **reference**, with deltas. A percentage appears only for like-for-like pairs.
4. **Decision insights** (inspector) are generated from the metrics, each with a "Based on" list of the numbers used. Scenarios that leave deliveries unserved are never ranked or called best, and cost savings that come from serving fewer deliveries are flagged.

## ETA and deadline-risk estimation

This is **arithmetic over the route the engine built**, not a trained model and not a probability.

```
departure(-1)  = assumed start time (shown in the UI, editable)
arrival(k)     = departure(k-1) + travel(leg k) + buffer
departure(k)   = arrival(k) + service(stop k)
travel(leg)    = sum over roads of distance / road-class speed      (street 26, arterial 38 km/h)
service(stop)  = the delivery's serviceMinutes if set, else 6 min
slack(k)       = deadline(k) - arrival(k)          minutes; negative means late
lateness(k)    = max(0, -slack(k))
risk           = late if slack < 0
                 at-risk if slack < 15 min
                 watch if slack < 30 min
                 on-time otherwise          (thresholds configurable; defaults 15 and 30)
```

Deadlines are ISO 8601 **with a UTC offset** (`...+05:30` or `...Z`); a time without an offset, an impossible date or an out-of-range value is rejected and shown as *invalid deadline*, never guessed. A completed delivery is judged late only when both its deadline and a real `completedAt` prove it. After a route change ETAs are recomputed and each delivery is marked safer / riskier. The start time is an explicit assumption, stated wherever an ETA appears, and an ETA is always "calculated from the planned route, not a vehicle position."

## Operating-cost formula

```
cost = sum over dispatched vehicles of ( fixedPerVehicle
                                       + perKm[vehicle type] x route km
                                       + hourly x route hours (driving + service) )
     + perLateDelivery x estimated-late deliveries
```

Only the components you enter are used. With none configured, cost is **"not configured"** (never a made-up number); if some per-km rates are set but a used vehicle type is missing, it says **"incomplete: missing per-km for Truck"**. Orbit supplies no prices. Results are **estimates from your assumptions**, not invoices.

## Known limitations

- Schematic sample map; no real geography, roads, traffic, weather or vehicle GPS.
- Cheapest insertion and 2-opt are heuristics; re-planning is from scratch, not minimal-change.
- No delivery time windows (only deadlines), no pickup/transfer modelling, single weight dimension (kg).
- Telemetry store keeps the latest report per vehicle only (no history), so the deviation detector is implemented and tested but not driven from the UI.
- The engine runs on the main thread (milliseconds on the sample data; use a Web Worker for very large inputs).
- Scenarios and What-If scenarios live in memory for the page session.
- The optional `serviceMinutes` / `completedAt` fields are supported by the engine and ETA code but only the deadline has a UI field.

## Current verification status

Run where these changes were made, **without network access** (no `npm install`, so no real Vitest, Vite or Tailwind):

| Check | Result |
| --- | --- |
| Unit tests, 318 tests in 11 files, run with a **stand-in harness**, not Vitest | 318 passed, 0 failed |
| Strict TypeScript on engine, domain, location, state and all tests | no errors |
| UI type-check against stand-in React typings (not real `@types/react`) | no errors |
| `check:engine` | all checks PASS |
| Browser end-to-end in Chromium (app bundled with esbuild; framer-motion, lucide-react, d3 mocked; approximate stylesheet, **not** compiled Tailwind) | 84 feature + 58 regression + 38 layout + 58 per-view overflow checks, all passed |
| `npm run build`, `npm test` with real Vitest, real visual styling | **not run** |

Please run `npm install && npm test && npm run build` first. Test files use the Vitest API; the stand-in only implements the matchers they use.
