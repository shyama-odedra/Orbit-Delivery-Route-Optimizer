// Smoke test for the Orbit backend GPS endpoints. Start the server first (npm run dev),
// then run:  npm run smoke   (from the server folder)
// Optional: BASE=http://localhost:3001 node smoke.mjs
const BASE = process.env.BASE ?? "http://localhost:3001";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

async function call(method, path, body, raw) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON response */
  }
  return { status: res.status, json };
}

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`);
  if (!ok) failed++;
}

const id = "SMOKE-" + Math.floor(Math.random() * 1e6);
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const good = { vehicleId: id, latitude: 22.3072, longitude: 73.1812, recordedAt: iso(now - 2000), source: "gps-device", accuracyM: 12 };

let r = await call("GET", "/health");
check("health responds ok", r.status === 200 && r.json?.status === "ok");

r = await call("POST", "/api/vehicles/location", good);
check("valid report is accepted (202)", r.status === 202 && r.json?.status === "accepted", JSON.stringify(r));

r = await call("POST", "/api/vehicles/location", good);
check("same timestamp again is rejected (409)", r.status === 409, JSON.stringify(r));

r = await call("POST", "/api/vehicles/location", { ...good, recordedAt: iso(now - 1000) });
check("second report within 1 s is throttled (429)", r.status === 429, JSON.stringify(r));

await sleep(1100);
r = await call("POST", "/api/vehicles/location", { ...good, recordedAt: iso(Date.now() - 500) });
check("newer report after 1 s is accepted (202)", r.status === 202, JSON.stringify(r));

const bad = [
  ["latitude out of range", { ...good, vehicleId: id + "a", latitude: 123 }],
  ["longitude out of range", { ...good, vehicleId: id + "a", longitude: -181 }],
  ["latitude as a string", { ...good, vehicleId: id + "a", latitude: "22.3" }],
  ["empty vehicle id", { ...good, vehicleId: "  " }],
  ["vehicle id with illegal characters", { ...good, vehicleId: "V 1/../x" }],
  ["timestamp not a date", { ...good, vehicleId: id + "a", recordedAt: "yesterday-ish" }],
  ["timestamp in the future", { ...good, vehicleId: id + "a", recordedAt: iso(Date.now() + 120_000) }],
  ["timestamp too old", { ...good, vehicleId: id + "a", recordedAt: iso(Date.now() - 3_600_000) }],
  ["unknown source", { ...good, vehicleId: id + "a", source: "mock" }],
  ["negative accuracy", { ...good, vehicleId: id + "a", accuracyM: -1 }],
];
for (const [name, body] of bad) {
  r = await call("POST", "/api/vehicles/location", body);
  check(`rejects ${name} (400)`, r.status === 400, JSON.stringify(r));
}

r = await call("POST", "/api/vehicles/location", undefined, "{not json");
check("rejects malformed JSON with a JSON 400", r.status === 400 && r.json?.status === "error", JSON.stringify(r));

r = await call("GET", "/api/vehicles/positions");
const mine = r.json?.vehicles?.find((v) => v.vehicleId === id);
check("positions lists the vehicle with its latest report", r.status === 200 && !!mine && !!mine.receivedAt, JSON.stringify(r.json));
check("invalid reports were never stored", !r.json?.vehicles?.some((v) => v.vehicleId === id + "a"));

r = await call("GET", `/api/vehicles/${id}/position`);
check("single position endpoint works", r.status === 200 && r.json?.vehicleId === id);
r = await call("GET", "/api/vehicles/NOPE/position");
check("unknown vehicle gives 404", r.status === 404);

console.log(failed === 0 ? "\nAll smoke checks passed." : `\n${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
