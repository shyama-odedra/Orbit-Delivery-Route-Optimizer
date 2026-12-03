import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import "dotenv/config";

const app = express();
const PORT = Number(process.env.PORT) || 3001;

// ---------------------------------------------------------------------------
// Orbit backend: receives GPS reports and keeps the LATEST position per vehicle
// in memory. Nothing is written to disk, so positions are lost on restart.
// Coordinates are never written to the logs.
// ---------------------------------------------------------------------------

/** Bump when the API contract changes. /health reports it so a stale server is easy to spot. */
const API_VERSION = 2;
const MAX_VEHICLES = 500;
const MAX_REPORT_AGE_MS = 5 * 60_000; // older reports are useless for live tracking
const MAX_FUTURE_MS = 30_000; // tolerated clock skew
const MIN_INTERVAL_MS = 1_000; // per vehicle, measured on the server clock
const VEHICLE_ID = /^[A-Za-z0-9_-]{1,32}$/;
const SOURCES = ["gps-device"] as const;

// Same-origin requests through the Vite proxy need no CORS. Direct browser calls
// are allowed only from the origins listed here (comma-separated in CORS_ORIGIN).
const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.disable("x-powered-by");
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: "4kb" }));

type StoredPosition = {
  vehicleId: string;
  latitude: number;
  longitude: number;
  /** When the device recorded the fix. */
  recordedAt: string;
  /** When this server accepted it. */
  receivedAt: string;
  source: (typeof SOURCES)[number];
  accuracyM?: number;
  speedKph?: number;
  headingDeg?: number;
};

const latestPositions = new Map<string, StoredPosition>();
const lastAcceptedAtMs = new Map<string, number>();

type Parsed =
  | { ok: true; report: Omit<StoredPosition, "receivedAt"> }
  | { ok: false; message: string };

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Validate an untrusted request body. Returns a message for the caller, never throws. */
function parseReport(body: unknown, now: number): Parsed {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const b = body as Record<string, unknown>;

  if (typeof b.vehicleId !== "string" || !VEHICLE_ID.test(b.vehicleId.trim())) {
    return { ok: false, message: "vehicleId must be 1-32 letters, digits, '-' or '_'." };
  }
  if (!isNum(b.latitude) || !isNum(b.longitude) || Math.abs(b.latitude) > 90 || Math.abs(b.longitude) > 180) {
    return { ok: false, message: "latitude must be within +/-90 and longitude within +/-180." };
  }

  let timestamp = now;
  if (b.recordedAt !== undefined) {
    if (typeof b.recordedAt !== "string") return { ok: false, message: "recordedAt must be an ISO 8601 string." };
    timestamp = Date.parse(b.recordedAt);
    if (!Number.isFinite(timestamp)) return { ok: false, message: "recordedAt is not a valid date." };
    if (timestamp > now + MAX_FUTURE_MS) return { ok: false, message: "recordedAt is in the future. Check the device clock." };
    if (now - timestamp > MAX_REPORT_AGE_MS) return { ok: false, message: "recordedAt is too old for live tracking." };
  }

  const source = b.source === undefined ? "gps-device" : b.source;
  if (!SOURCES.includes(source as (typeof SOURCES)[number])) {
    return { ok: false, message: "source must be 'gps-device'." };
  }
  if (b.accuracyM !== undefined && (!isNum(b.accuracyM) || b.accuracyM < 0)) return { ok: false, message: "accuracyM must be zero or more." };
  if (b.speedKph !== undefined && (!isNum(b.speedKph) || b.speedKph < 0)) return { ok: false, message: "speedKph must be zero or more." };
  if (b.headingDeg !== undefined && (!isNum(b.headingDeg) || b.headingDeg < 0 || b.headingDeg >= 360)) {
    return { ok: false, message: "headingDeg must be at least 0 and below 360." };
  }

  return {
    ok: true,
    report: {
      vehicleId: b.vehicleId.trim(),
      latitude: b.latitude,
      longitude: b.longitude,
      recordedAt: new Date(timestamp).toISOString(),
      source: source as (typeof SOURCES)[number],
      ...(b.accuracyM !== undefined ? { accuracyM: b.accuracyM as number } : {}),
      ...(b.speedKph !== undefined ? { speedKph: b.speedKph as number } : {}),
      ...(b.headingDeg !== undefined ? { headingDeg: b.headingDeg as number } : {}),
    },
  };
}

// Health check
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "Orbit Backend",
    apiVersion: API_VERSION,
    timestamp: new Date().toISOString(),
  });
});

// Receive a GPS report
app.post("/api/vehicles/location", (req, res) => {
  const now = Date.now();
  const parsed = parseReport(req.body, now);
  if (!parsed.ok) {
    res.status(400).json({ status: "error", message: parsed.message });
    return;
  }
  const { report } = parsed;

  // Reject older or duplicate reports (by the device's own timestamp).
  const previous = latestPositions.get(report.vehicleId);
  if (previous && Date.parse(report.recordedAt) <= Date.parse(previous.recordedAt)) {
    res.status(409).json({ status: "error", message: "GPS report is older than or equal to the latest report." });
    return;
  }

  // Throttle each vehicle so one device cannot flood the server.
  const lastAccepted = lastAcceptedAtMs.get(report.vehicleId);
  if (lastAccepted !== undefined && now - lastAccepted < MIN_INTERVAL_MS) {
    res.set("Retry-After", "1");
    res.status(429).json({ status: "error", message: "Too many reports for this vehicle. Send at most one per second." });
    return;
  }

  if (!previous && latestPositions.size >= MAX_VEHICLES) {
    res.status(503).json({ status: "error", message: "The server is tracking the maximum number of vehicles." });
    return;
  }

  const stored: StoredPosition = { ...report, receivedAt: new Date(now).toISOString() };
  latestPositions.set(stored.vehicleId, stored);
  lastAcceptedAtMs.set(stored.vehicleId, now);

  res.status(202).json({ status: "accepted", ...stored });
});

// Get all vehicle positions
app.get("/api/vehicles/positions", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    count: latestPositions.size,
    vehicles: Array.from(latestPositions.values()),
  });
});

// Get one vehicle's position
app.get("/api/vehicles/:vehicleId/position", (req, res) => {
  const vehicle = latestPositions.get(req.params.vehicleId);

  if (!vehicle) {
    res.status(404).json({
      status: "error",
      message: "No GPS position found for this vehicle.",
    });
    return;
  }

  res.set("Cache-Control", "no-store");
  res.json(vehicle);
});

// Unknown API routes get JSON, not an HTML page.
app.use("/api", (_req, res) => {
  res.status(404).json({ status: "error", message: "Unknown API route." });
});

// Malformed JSON, oversized bodies and anything unexpected: a JSON error, no internals.
app.use((err: { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ status: "error", message: "Request body must be valid JSON." });
  } else if (err?.type === "entity.too.large") {
    res.status(413).json({ status: "error", message: "Request body is too large." });
  } else {
    console.error("Unhandled server error");
    res.status(500).json({ status: "error", message: "Internal server error." });
  }
});

// Start the server
const server = app.listen(PORT, () => {
  console.log(`Orbit backend (API v${API_VERSION}) running at http://localhost:${PORT}`);
});

// A second copy cannot start while another process owns the port. Say so instead of failing quietly,
// because the older process would keep answering requests with its old code.
server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Another Orbit server (possibly an old one) is still running. Stop it, then start this one again.`);
  } else {
    console.error(`Server failed to start: ${err.message}`);
  }
  process.exit(1);
});
