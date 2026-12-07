# ORBIT — Intelligent Delivery Optimization

### Plan smarter. Dispatch faster. Respond better.

Orbit is an intelligent delivery route optimization platform designed to simplify fleet management, improve delivery planning, and respond to unexpected disruptions.

It helps users assign deliveries to vehicles, optimize routes, compare delivery plans, estimate arrival times, and simulate real-world operational challenges.

🌐 **[🚀 Live Demo — Explore Orbit](https://orbit-delivery-route-optimizer.vercel.app/)**

💻 **[GitHub Repository](https://github.com/shyama-odedra/Orbit-Delivery-Route-Optimizer)**

<img width="1917" height="968" alt="Screenshot 2026-12-03 182553" src="https://github.com/user-attachments/assets/dcc947b1-7c9b-4c26-88a5-5bf888b4c7de" />

<img width="1917" height="972" alt="Screenshot 2026-12-03 182659" src="https://github.com/user-attachments/assets/41c2a636-7af3-4bf9-86cc-8550c949ca00" />


## Overview

Orbit brings delivery planning, route optimization, fleet management, and operational analysis into one interactive workspace.

Instead of simply generating routes, Orbit also explains its decisions, tracks optimization results, and allows users to experiment with different delivery scenarios.

## Key Features

| Feature | Description |
|---|---|
| Route Optimization | Generates optimized delivery routes based on distance and vehicle capacity. |
| Smart Dispatch | Assigns deliveries to suitable vehicles and explains assignment decisions. |
| Vehicle Tracking | Simulates vehicle movement along planned routes. |
| Crisis Simulator | Simulates breakdowns, road closures, cancellations, and other disruptions. |
| What-If Lab | Compares different fleet, demand, and cost scenarios. |
| Optimization Lab | Visualizes the routing engine's decisions and optimization process. |
| ETA & Deadline Analysis | Estimates arrival times and identifies potentially late deliveries. |
| Analytics Dashboard | Presents route comparisons, fleet information, and operational insights. |

## How It Works

Orbit uses a combination of graph algorithms and optimization heuristics to generate delivery plans.

1. **Shortest Path Calculation** — Dijkstra's algorithm calculates distances between locations.
2. **Delivery Assignment** — Capacity-aware cheapest insertion assigns deliveries to suitable vehicles.
3. **Route Improvement** — The 2-opt algorithm attempts to reduce unnecessary route distance.
4. **Plan Comparison** — Optimized routes are compared against a first-come, first-served baseline.
5. **Disruption Handling** — The system can recalculate delivery plans when operational conditions change.

The optimizer uses heuristics to find efficient solutions; it does not guarantee a mathematically optimal solution.

## Tech Stack

- React
- TypeScript
- Vite
- Tailwind CSS
- Vitest
- Node.js / TypeScript backend components

## Getting Started

### Prerequisites

- Node.js
- npm

### Installation

Clone the repository:

```bash
git clone https://github.com/shyama-odedra/Orbit-Delivery-Route-Optimizer.git
```

Navigate to the project directory:

```bash
cd Orbit-Delivery-Route-Optimizer
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open the local URL displayed in your terminal, usually:

```text
http://localhost:5173
```

### Available Commands

```bash
npm run dev
npm test
npm run build
npm run check:engine
```

## Important: Simulation & Data

Orbit currently operates using sample delivery data and a schematic road network.

- Vehicle movement is simulated by default.
- Traffic and weather data are not integrated.
- ETAs are calculated estimates, not live predictions.
- Real GPS tracking requires a configured telemetry provider.
- Route optimization is based on heuristics.

The project demonstrates the planning and optimization workflow; it is not currently connected to a live logistics fleet.

## Project Structure

```text
orbit/
├── public/
├── scripts/
├── server/
├── src/
│   ├── components/
│   ├── data/
│   ├── domain/
│   ├── engine/
│   ├── hooks/
│   ├── location/
│   ├── pages/
│   ├── state/
│   └── utils/
├── package.json
├── README.md
└── vite.config.ts
```

## Future Improvements

- Integration with real mapping and routing services.
- Live GPS and fleet telemetry integration.
- Real-time traffic-aware route optimization.
- More advanced vehicle routing algorithms.
- Persistent storage and operational history.

## Author

**Shyama Odedra**

B.Tech — Computer Science Engineering (AI & Data Science)

---

If you find this project interesting, feel free to explore the repository!
