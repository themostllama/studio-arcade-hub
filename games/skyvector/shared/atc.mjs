// SkyVector — deterministic TRACON simulation (isomorphic: Node server + browser via /shared/atc.mjs)
// Units: nautical miles, feet, knots, headings in degrees magnetic (0 = north, clockwise).
// World: x = east NM, y = north NM, airport reference near (0,0). One tick = 1 sim second; TIME_SCALE compresses real time.

export const TIME_SCALE = 12; // horizontal motion multiplier
export const TURN_SCALE = 5;   // turn-rate multiplier (arcade-paced but readable)
export const VERT_SCALE = 4;   // climb/descent & speed-change multiplier
export const GS_RATE = 260;    // ft per sim second on glide slope (keeps 3° path at arcade speed) // sim seconds per real second of aircraft motion (arcade-paced TRACON)
export const SEP_NM = 3.0;
export const SEP_FT = 1000;
export const WARN_NM = 4.5;
export const SCOPE_NM = 22; // airspace radius
export const DT = 1;

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export const norm360 = (h) => ((h % 360) + 360) % 360;
export function angDiff(a, b) {
  let d = norm360(a - b);
  if (d > 180) d -= 360;
  return d;
}
const RAD = Math.PI / 180;
export const hdgVec = (h) => ({ x: Math.sin(h * RAD), y: Math.cos(h * RAD) });
export function bearingTo(from, to) {
  return norm360(Math.atan2(to.x - from.x, to.y - from.y) / RAD);
}
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------------------------------------------------------- Airports
// Runway: id label, heading (landing direction), threshold position.
export const AIRPORTS = [
  {
    id: 1, key: "single", name: "Single Strip", icao: "KMLR", facility: "MILLER TRACON",
    brief: "One runway, one localizer. Sequence jets and props onto the 27 final with 3 NM / 1,000 ft separation.",
    runways: [{ id: "27", hdg: 270, x: 1.2, y: 0, len: 2.2 }],
    wind: { dir: 280, kt: 8 }, goal: 6, duration: 260, sepLossLimit: 2, spawnEvery: [26, 36],
    types: { jet: 0.55, prop: 0.35, priority: 0.1 }, storm: null, unlock: 0
  },
  {
    id: 2, key: "crosswind", name: "Crosswind", icao: "KBVR", facility: "BEAVER CROSSING TRACON",
    brief: "Crossing runways 27 and 36. Arrivals on crossing finals conflict over the field — stagger them by altitude or time.",
    runways: [{ id: "27", hdg: 270, x: 1.4, y: -0.6, len: 2.2 }, { id: "36", hdg: 360, x: -0.8, y: -1.6, len: 2.0 }],
    wind: { dir: 320, kt: 16 }, goal: 7, duration: 280, sepLossLimit: 2, spawnEvery: [24, 32],
    types: { jet: 0.5, prop: 0.35, priority: 0.15 }, storm: null, unlock: 1
  },
  {
    id: 3, key: "parallel", name: "Parallel ILS", icao: "KRDG", facility: "RIDGEWAY APPROACH",
    brief: "Parallel 26L / 26R. Feed each runway its own downwind-to-base flow; aircraft established on different parallels are separated.",
    runways: [{ id: "26L", hdg: 260, x: 1.4, y: 0.9, len: 2.4 }, { id: "26R", hdg: 260, x: 1.4, y: -0.9, len: 2.4 }],
    wind: { dir: 250, kt: 11 }, goal: 8, duration: 290, sepLossLimit: 2, spawnEvery: [20, 28],
    types: { jet: 0.65, prop: 0.25, priority: 0.1 }, storm: null, unlock: 2
  },
  {
    id: 4, key: "storm", name: "Storm Cell", icao: "KHZL", facility: "HAZELMERE APPROACH",
    brief: "A convective cell sits across the north arrival gate. Vector around the red weather returns; flying into the core risks the airframe.",
    runways: [{ id: "18", hdg: 180, x: 0.4, y: -1.4, len: 2.3 }],
    wind: { dir: 200, kt: 19 }, goal: 7, duration: 290, sepLossLimit: 2, spawnEvery: [22, 30],
    types: { jet: 0.55, prop: 0.3, priority: 0.15 }, storm: { x: 11.5, y: 7.0, r: 3.8, drift: { x: -0.006, y: -0.004 } }, unlock: 3
  },
  {
    id: 5, key: "lowfuel", name: "Low-Fuel Rush", icao: "KFLS", facility: "FALLS APPROACH",
    brief: "Multiple MAYDAY-fuel arrivals. Get priority flights down first without losing separation on the rest.",
    runways: [{ id: "09", hdg: 90, x: -1.3, y: 0.2, len: 2.3 }],
    wind: { dir: 80, kt: 9 }, goal: 8, duration: 300, sepLossLimit: 2, spawnEvery: [22, 30],
    types: { jet: 0.35, prop: 0.25, priority: 0.4 }, storm: null, unlock: 4
  },
  {
    id: 6, key: "hub", name: "Hub Peak", icao: "KHUB", facility: "METRO HUB TRACON",
    brief: "Peak bank at the hub: parallel 28L/28R plus a storm drifting in from the east. Heavy, mixed, relentless.",
    runways: [{ id: "28L", hdg: 280, x: 1.5, y: 1.0, len: 2.5 }, { id: "28R", hdg: 280, x: 1.5, y: -1.0, len: 2.5 }],
    wind: { dir: 290, kt: 14 }, goal: 11, duration: 320, sepLossLimit: 3, spawnEvery: [14, 20],
    types: { jet: 0.6, prop: 0.2, priority: 0.2 }, storm: { x: 15, y: -8, r: 3.6, drift: { x: -0.012, y: 0.004 } }, unlock: 5
  }
];

export function getAirport(id) {
  return AIRPORTS.find((a) => a.id === Number(id)) || null;
}

const AIRLINES = [
  ["AAL", "jet"], ["DAL", "jet"], ["UAL", "jet"], ["SWA", "jet"], ["JBU", "jet"], ["ASA", "jet"],
  ["SKW", "prop"], ["ENY", "prop"], ["RPA", "prop"], ["QXE", "prop"], ["PDT", "prop"],
  ["N", "priority"], ["MED", "priority"]
];

function pickType(rng, mix) {
  const r = rng();
  if (r < mix.jet) return "jet";
  if (r < mix.jet + mix.prop) return "prop";
  return "priority";
}

function callsignFor(rng, type, used) {
  for (let tries = 0; tries < 50; tries++) {
    const pool = AIRLINES.filter((a) => a[1] === type);
    const [pre] = pool[Math.floor(rng() * pool.length)];
    const num = pre === "N" ? Math.floor(rng() * 800 + 100) + "LF" : String(Math.floor(rng() * 3800 + 100));
    const cs = pre + num;
    if (!used.has(cs)) { used.add(cs); return cs; }
  }
  return "XX" + Math.floor(rng() * 9999);
}

export const PERF = {
  jet: { cruise: 250, min: 160, max: 280, app: 150, turn: 3.0 },
  prop: { cruise: 190, min: 120, max: 220, app: 120, turn: 3.0 },
  priority: { cruise: 210, min: 130, max: 240, app: 130, turn: 3.0 }
};

// Build a deterministic scenario.
// mode: campaign | daily | endless
export function buildScenario({ mode = "campaign", airportId = 1, date = utcDateKey(), wave = 1, seed = "" } = {}) {
  let airport;
  let rngSeed;
  let label;
  if (mode === "daily") {
    const h = hashString("skyvector-daily-" + date);
    airport = AIRPORTS[h % AIRPORTS.length];
    rngSeed = h;
    label = "DAILY APPROACH " + date;
  } else if (mode === "endless") {
    const w = Math.max(1, Math.min(60, Math.floor(Number(wave) || 1)));
    airport = AIRPORTS[(w - 1) % AIRPORTS.length];
    rngSeed = hashString("skyvector-endless-" + (seed || "tracon") + "-" + w);
    label = "ENDLESS TRAFFIC · WAVE " + w;
  } else {
    airport = getAirport(airportId) || AIRPORTS[0];
    rngSeed = hashString("skyvector-campaign-" + airport.id);
    label = airport.name.toUpperCase();
  }
  const rng = mulberry32(rngSeed);
  const waveN = mode === "endless" ? Math.max(1, Math.floor(Number(wave) || 1)) : 1;
  const duration = mode === "endless" ? 200 + Math.min(80, waveN * 6) : airport.duration;
  const goal = mode === "endless" ? 4 + Math.min(8, Math.floor(waveN * 0.8)) : airport.goal;
  const [lo, hi] = airport.spawnEvery;
  const pace = mode === "endless" ? Math.max(0.55, 1 - waveN * 0.035) : 1;

  const spawns = [];
  const used = new Set();
  let t = 0;
  let idx = 0;
  // First two arrivals immediately so the scope is alive within 5 seconds.
  while (t < duration - 70) {
    const type = idx < 2 && airport.key !== "lowfuel" ? (idx === 0 ? "jet" : "prop") : pickType(rng, airport.types);
    const perf = PERF[type];
    const bearing = Math.floor(rng() * 360);
    const radius = SCOPE_NM - 0.6;
    const v = hdgVec(bearing);
    const x = v.x * radius;
    const y = v.y * radius;
    // initial heading roughly toward the field, +/- 25 deg
    const toField = bearingTo({ x, y }, { x: 0, y: 0 });
    const hdg = Math.round(norm360(toField + (rng() - 0.5) * 50));
    const alt = type === "prop" ? 1000 * (5 + Math.floor(rng() * 3)) : 1000 * (7 + Math.floor(rng() * 4));
    const spd = perf.cruise - Math.floor(rng() * 3) * 10;
    const runway = airport.runways[Math.floor(rng() * airport.runways.length)].id;
    let fuel = type === "priority" ? 150 + Math.floor(rng() * 60) : 420 + Math.floor(rng() * 200);
    if (airport.key === "lowfuel" && type !== "priority") fuel -= 80;
    spawns.push({
      id: "AC" + (idx + 1),
      callsign: callsignFor(rng, type, used),
      type,
      t: Math.round(t),
      x: round3(x), y: round3(y),
      hdg, alt, spd,
      fuel,
      runway
    });
    idx++;
    const gap = idx < 2 ? 3 : (lo + rng() * (hi - lo)) * pace;
    t += gap;
  }

  return {
    mode, label, date: mode === "daily" ? date : null, wave: mode === "endless" ? waveN : null,
    airport: {
      id: airport.id, key: airport.key, name: airport.name, icao: airport.icao, facility: airport.facility,
      brief: airport.brief, runways: airport.runways.map((r) => ({ ...r })), wind: { ...airport.wind },
      storm: airport.storm ? JSON.parse(JSON.stringify(airport.storm)) : null
    },
    goal, duration, sepLossLimit: airport.sepLossLimit,
    spawns,
    seed: rngSeed
  };
}

const round3 = (n) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------- Simulation
export function createSim(scenario) {
  const sim = {
    scenario,
    tick: 0,
    aircraft: [],
    pending: scenario.spawns.map((s) => ({ ...s })),
    score: 0,
    landed: 0,
    landedPriority: 0,
    goArounds: 0,
    sepLosses: 0,
    exits: 0,
    fuelOuts: 0,
    stormHits: 0,
    commands: 0,
    status: "running", // running | won | lost
    events: [],
    pairs: {}, // pair key -> currently in loss
    storm: scenario.airport.storm ? { ...scenario.airport.storm } : null,
    log: []
  };
  spawnDue(sim);
  return sim;
}

function pushEvent(sim, type, text, id = null) {
  sim.events.push({ tick: sim.tick, type, text, id });
  if (sim.events.length > 60) sim.events.shift();
}

function spawnDue(sim) {
  while (sim.pending.length && sim.pending[0].t <= sim.tick) {
    const s = sim.pending.shift();
    sim.aircraft.push({
      id: s.id, callsign: s.callsign, type: s.type,
      x: s.x, y: s.y, hdg: s.hdg, targetHdg: s.hdg, turnDir: 0,
      alt: s.alt, targetAlt: s.alt, spd: s.spd, targetSpd: s.spd,
      fuel: s.fuel, fuelMax: s.fuel, runway: s.runway,
      phase: "inbound", trail: [], conflict: false, warn: false, storm: false,
      spawnedAt: sim.tick, trailTick: 0
    });
    pushEvent(sim, "handoff", s.callsign + " radar contact, " + Math.round(s.alt / 100) + " hundred", s.id);
  }
}

export function findAircraft(sim, id) {
  return sim.aircraft.find((a) => a.id === id) || null;
}

export function runwayById(sim, rid) {
  return sim.scenario.airport.runways.find((r) => r.id === rid) || sim.scenario.airport.runways[0];
}

// Apply a controller command. Returns { ok, message }.
export function applyCommand(sim, cmd) {
  if (!cmd || typeof cmd !== "object") return { ok: false, message: "Bad command" };
  const a = findAircraft(sim, String(cmd.id || ""));
  if (!a) return { ok: false, message: "Unknown aircraft" };
  if (a.phase !== "inbound" && a.phase !== "final") return { ok: false, message: a.callsign + " is no longer on frequency" };
  const v = Number(cmd.value);
  if (cmd.type === "heading") {
    if (!Number.isFinite(v)) return { ok: false, message: "Heading required" };
    if (a.phase === "final") a.phase = "inbound"; // break off approach
    a.targetHdg = Math.round(norm360(v)) % 360;
    if (cmd.dir === "L" || cmd.dir === "R") a.turnDir = cmd.dir; else a.turnDir = 0;
    sim.commands++;
    return { ok: true, message: a.callsign + " fly heading " + String(a.targetHdg).padStart(3, "0") };
  }
  if (cmd.type === "altitude") {
    if (!Number.isFinite(v)) return { ok: false, message: "Altitude required" };
    const alt = Math.max(2000, Math.min(12000, Math.round(v / 1000) * 1000));
    if (a.phase === "final" && alt > a.alt) a.phase = "inbound";
    a.targetAlt = alt;
    sim.commands++;
    return { ok: true, message: a.callsign + (alt < a.alt ? " descend and maintain " : " climb and maintain ") + alt.toLocaleString("en-US") };
  }
  if (cmd.type === "speed") {
    if (!Number.isFinite(v)) return { ok: false, message: "Speed required" };
    const perf = PERF[a.type];
    const spd = Math.max(perf.min, Math.min(perf.max, Math.round(v / 10) * 10));
    a.targetSpd = spd;
    sim.commands++;
    return { ok: true, message: a.callsign + " speed " + spd };
  }
  if (cmd.type === "runway") {
    const rwy = sim.scenario.airport.runways.find((r) => r.id === String(cmd.value));
    if (!rwy) return { ok: false, message: "Unknown runway" };
    a.runway = rwy.id;
    sim.commands++;
    return { ok: true, message: a.callsign + " expect runway " + rwy.id };
  }
  if (cmd.type === "approach") {
    const chk = approachFeasible(sim, a);
    if (!chk.ok) return { ok: false, message: chk.message };
    a.phase = "final";
    sim.commands++;
    return { ok: true, message: a.callsign + " cleared ILS runway " + a.runway + " approach" };
  }
  return { ok: false, message: "Unknown command" };
}

// Localizer geometry for an aircraft relative to its assigned runway.
export function localizerGeometry(rwy, a) {
  const fwd = hdgVec(rwy.hdg); // landing direction
  const dx = a.x - rwy.x;
  const dy = a.y - rwy.y;
  const along = -(dx * fwd.x + dy * fwd.y); // NM before threshold (positive = on approach side)
  const cross = dx * fwd.y - dy * fwd.x; // signed lateral NM
  return { along, cross };
}

// Automatic ILS capture: established inbound on the localizer course inside the gate.
export function captureCheck(sim, a) {
  if (a.phase !== "inbound") return false;
  const rwy = runwayById(sim, a.runway);
  const g = localizerGeometry(rwy, a);
  if (g.along < 2.2 || g.along > 16) return false;
  if (Math.abs(g.cross) > 1.0) return false;
  if (Math.abs(angDiff(a.hdg, rwy.hdg)) > 30) return false;
  if (a.alt > 1500 + g.along * 420) return false;
  if (a.spd > 230) return false;
  // In-trail spacing on the same localizer: do not capture inside 3 NM / 1,000 ft of traffic ahead.
  for (const b of sim.aircraft) {
    if (b === a || b.phase !== "final" || b.runway !== a.runway) continue;
    const gb = localizerGeometry(rwy, b);
    if (gb.along < g.along && g.along - gb.along < SEP_NM + 0.6) return false;
    if (dist(a, b) < SEP_NM + 0.4) return false;
  }
  return true;
}

export function approachFeasible(sim, a) {
  const rwy = runwayById(sim, a.runway);
  const g = localizerGeometry(rwy, a);
  if (g.along < 2.5) return { ok: false, message: a.callsign + " too close / past the threshold for runway " + rwy.id };
  if (g.along > 16) return { ok: false, message: a.callsign + " too far out to intercept" };
  const halfWidth = Math.max(0.8, g.along * Math.tan(35 * RAD));
  if (Math.abs(g.cross) > halfWidth) return { ok: false, message: a.callsign + " not in position for runway " + rwy.id + " localizer" };
  const hdgErr = Math.abs(angDiff(a.hdg, rwy.hdg));
  if (hdgErr > 50) return { ok: false, message: a.callsign + " intercept angle too steep" };
  const maxAlt = 1500 + g.along * 420;
  if (a.alt > maxAlt) return { ok: false, message: a.callsign + " too high for the glide slope (" + a.alt + " ft)" };
  return { ok: true, message: "ok", geometry: g };
}

function turnToward(a, dt) {
  const perf = PERF[a.type];
  const rate = perf.turn * TURN_SCALE * dt; // deg per sim second (standard rate)
  let diff = angDiff(a.targetHdg, a.hdg);
  if (a.turnDir === "L" && diff > 0) diff -= 360;
  if (a.turnDir === "R" && diff < 0) diff += 360;
  if (Math.abs(diff) <= rate) {
    a.hdg = a.targetHdg;
    a.turnDir = 0;
  } else {
    a.hdg = norm360(a.hdg + Math.sign(diff) * rate);
  }
}

function moveAircraft(sim, a, dt) {
  const perf = PERF[a.type];
  // speed change ~ 4 kt/s
  const ds = a.targetSpd - a.spd;
  a.spd += Math.sign(ds) * Math.min(Math.abs(ds), 3 * VERT_SCALE * dt);
  // altitude change 1800 fpm = 30 ft/s
  const da = a.targetAlt - a.alt;
  a.alt += Math.sign(da) * Math.min(Math.abs(da), 30 * VERT_SCALE * dt);

  if (a.phase === "final") {
    const rwy = runwayById(sim, a.runway);
    const g = localizerGeometry(rwy, a);
    // track the localizer: intercept correction proportional to cross-track
    const corr = Math.max(-30, Math.min(30, -g.cross * 22));
    a.targetHdg = norm360(rwy.hdg + corr);
    a.hdg = norm360(a.hdg + Math.max(-3 * TURN_SCALE * dt, Math.min(3 * TURN_SCALE * dt, angDiff(a.targetHdg, a.hdg))));
    const gsAlt = Math.max(0, g.along * 318);
    a.targetAlt = Math.max(0, gsAlt);
    a.alt += Math.sign(a.targetAlt - a.alt) * Math.min(Math.abs(a.targetAlt - a.alt), GS_RATE * dt);
    a.targetSpd = perf.app;
    if (g.along <= 0.25) {
      // threshold
      if (Math.abs(g.cross) < 0.35 && a.alt < 700) {
        a.phase = "landed";
        sim.landed++;
        const bonus = a.type === "priority" ? 150 + Math.round(a.fuel) : 0;
        if (a.type === "priority") sim.landedPriority++;
        sim.score += 250 + bonus + (sim.sepLosses === 0 ? 25 : 0);
        pushEvent(sim, "landed", a.callsign + " runway " + rwy.id + " touchdown" + (a.type === "priority" ? " · PRIORITY" : ""), a.id);
      } else {
        a.phase = "inbound";
        a.targetAlt = 3000;
        a.targetHdg = rwy.hdg;
        sim.goArounds++;
        sim.score = Math.max(0, sim.score - 60);
        pushEvent(sim, "goaround", a.callsign + " going around", a.id);
      }
      return;
    }
  } else {
    turnToward(a, dt);
    const cap = captureCheck(sim, a);
    if (cap) {
      a.phase = "final";
      pushEvent(sim, "capture", a.callsign + " localizer runway " + a.runway + " captured", a.id);
    }
  }

  const v = hdgVec(a.hdg);
  const nm = (a.spd / 3600) * dt * TIME_SCALE;
  a.x += v.x * nm;
  a.y += v.y * nm;

  a.fuel -= dt;
  if (a.fuel <= 0 && a.phase !== "landed") {
    a.phase = "fuelout";
    sim.fuelOuts++;
    sim.sepLosses++; // counts as a strike
    sim.score = Math.max(0, sim.score - 300);
    pushEvent(sim, "fuel", a.callsign + " fuel exhausted", a.id);
  }
  if (Math.hypot(a.x, a.y) > SCOPE_NM + 1.5 && a.phase !== "landed") {
    a.phase = "exited";
    sim.exits++;
    sim.score = Math.max(0, sim.score - 80);
    pushEvent(sim, "exit", a.callsign + " left the airspace", a.id);
  }
  if (sim.storm && a.phase !== "landed") {
    const d = Math.hypot(a.x - sim.storm.x, a.y - sim.storm.y);
    a.storm = d < sim.storm.r;
    if (d < sim.storm.r * 0.55 && !a.stormCore) {
      a.stormCore = true;
      sim.stormHits++;
      sim.score = Math.max(0, sim.score - 120);
      pushEvent(sim, "storm", a.callsign + " in storm core — severe turbulence", a.id);
    }
    if (d >= sim.storm.r * 0.7) a.stormCore = false;
  }

  a.trailTick += dt;
  if (a.trailTick >= 4) {
    a.trailTick = 0;
    a.trail.push([round3(a.x), round3(a.y)]);
    if (a.trail.length > 6) a.trail.shift();
  }
}

export const isActive = (a) => a.phase === "inbound" || a.phase === "final";

function parallelsExempt(sim, a, b) {
  if (a.phase !== "final" || b.phase !== "final") return false;
  if (a.runway === b.runway) return false;
  const ra = runwayById(sim, a.runway);
  const rb = runwayById(sim, b.runway);
  return ra.hdg === rb.hdg; // parallel runways
}

export function separationPairs(sim) {
  const act = sim.aircraft.filter(isActive);
  const out = [];
  for (let i = 0; i < act.length; i++) {
    for (let j = i + 1; j < act.length; j++) {
      const a = act[i], b = act[j];
      const d = dist(a, b);
      const vsep = Math.abs(a.alt - b.alt);
      if (vsep >= SEP_FT) continue;
      if (parallelsExempt(sim, a, b)) continue;
      if (d < SEP_NM) out.push({ a: a.id, b: b.id, d, level: "loss" });
      else if (d < WARN_NM) out.push({ a: a.id, b: b.id, d, level: "warn" });
    }
  }
  return out;
}

export function stepSim(sim, ticks = 1) {
  for (let n = 0; n < ticks; n++) {
    if (sim.status !== "running") break;
    sim.tick += DT;
    spawnDue(sim);
    if (sim.storm) {
      sim.storm.x += sim.storm.drift.x * DT;
      sim.storm.y += sim.storm.drift.y * DT;
    }
    for (const a of sim.aircraft) {
      if (isActive(a)) moveAircraft(sim, a, DT);
    }
    for (const a of sim.aircraft) { a.conflict = false; a.warn = false; }
    const pairs = separationPairs(sim);
    const nowLoss = new Set();
    for (const p of pairs) {
      const A = findAircraft(sim, p.a), B = findAircraft(sim, p.b);
      const key = p.a < p.b ? p.a + "|" + p.b : p.b + "|" + p.a;
      if (p.level === "loss") {
        A.conflict = B.conflict = true;
        nowLoss.add(key);
        if (!sim.pairs[key]) {
          sim.pairs[key] = true;
          sim.sepLosses++;
          sim.score = Math.max(0, sim.score - 350);
          pushEvent(sim, "conflict", "CONFLICT " + A.callsign + " / " + B.callsign + " " + p.d.toFixed(1) + " NM", A.id);
        }
      } else {
        if (!A.conflict) A.warn = true;
        if (!B.conflict) B.warn = true;
      }
    }
    for (const k of Object.keys(sim.pairs)) if (!nowLoss.has(k)) delete sim.pairs[k];

    // remove finished aircraft after a short linger
    for (const a of sim.aircraft) {
      if (!isActive(a) && a.doneAt == null) a.doneAt = sim.tick;
    }

    if (sim.sepLosses >= sim.scenario.sepLossLimit + 1) {
      sim.status = "lost";
      pushEvent(sim, "end", "SECTOR SATURATED — too many separation losses");
    } else if (sim.landed >= sim.scenario.goal && sim.scenario.mode !== "endless") {
      sim.status = "won";
      const timeBonus = Math.max(0, Math.round((sim.scenario.duration - sim.tick) * 2));
      sim.score += 500 + timeBonus - sim.commands * 2;
      sim.score = Math.max(0, sim.score);
      pushEvent(sim, "end", "SHIFT COMPLETE — " + sim.landed + " arrivals landed");
    } else if (sim.tick >= sim.scenario.duration || (sim.pending.length === 0 && !sim.aircraft.some(isActive))) {
      if (sim.scenario.mode === "endless" && sim.landed >= sim.scenario.goal) {
        sim.status = "won";
        sim.score += 300;
      } else {
        sim.status = sim.landed >= sim.scenario.goal ? "won" : "lost";
      }
      pushEvent(sim, "end", sim.status === "won" ? "SHIFT COMPLETE" : "SHIFT OVER — " + sim.landed + "/" + sim.scenario.goal + " landed");
    }
  }
  return sim;
}

export function starsFor(sim) {
  if (sim.status !== "won") return sim.landed >= Math.ceil(sim.scenario.goal / 2) ? 1 : 0;
  if (sim.sepLosses === 0 && sim.goArounds <= 1) return 3;
  if (sim.sepLosses <= 1) return 2;
  return 1;
}

// Replay a command log authoritatively. commands: [{ tick, type, id, value, dir }]
export function replaySession(scenario, commands, untilTick) {
  const sim = createSim(scenario);
  const cmds = (Array.isArray(commands) ? commands : [])
    .filter((c) => c && typeof c === "object" && Number.isFinite(Number(c.tick)))
    .map((c) => ({ tick: Math.max(0, Math.floor(Number(c.tick))), type: String(c.type), id: String(c.id), value: c.value, dir: c.dir }))
    .sort((a, b) => a.tick - b.tick)
    .slice(0, 4000);
  const end = Math.max(0, Math.min(scenario.duration + 5, Math.floor(Number(untilTick) || scenario.duration)));
  let ci = 0;
  while (ci < cmds.length && cmds[ci].tick <= 0) { applyCommand(sim, cmds[ci]); ci++; }
  while (sim.tick < end && sim.status === "running") {
    stepSim(sim, 1);
    while (ci < cmds.length && cmds[ci].tick <= sim.tick) { applyCommand(sim, cmds[ci]); ci++; }
  }
  // if client ended early (e.g. quit), keep status as-is
  return sim;
}

export function summarize(sim) {
  return {
    status: sim.status,
    tick: sim.tick,
    score: Math.round(sim.score),
    stars: starsFor(sim),
    landed: sim.landed,
    goal: sim.scenario.goal,
    landedPriority: sim.landedPriority,
    sepLosses: sim.sepLosses,
    goArounds: sim.goArounds,
    exits: sim.exits,
    fuelOuts: sim.fuelOuts,
    stormHits: sim.stormHits,
    commands: sim.commands
  };
}

export function buildShareCard(date, summary, streak = 0) {
  const stars = "★".repeat(summary.stars) + "☆".repeat(3 - summary.stars);
  const cells = [];
  for (let i = 0; i < summary.goal; i++) cells.push(i < summary.landed ? "🟩" : "⬛");
  const loss = summary.sepLosses > 0 ? " " + "🟥".repeat(Math.min(3, summary.sepLosses)) : " 🟢";
  const lines = [
    "SKYVECTOR DAILY APPROACH " + date,
    stars + " | SCORE " + summary.score + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    cells.join("") + loss,
    "LANDED " + summary.landed + "/" + summary.goal + " · LOSSES " + summary.sepLosses + " · GO-AROUNDS " + summary.goArounds
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------- Autopilot (tests / hint / demo)
// Pattern-based state machine per aircraft: downwind -> base -> intercept, with altitude stacking.
const toLocal = (rwy, along, cross) => {
  const fwd = hdgVec(rwy.hdg);
  return { x: rwy.x - fwd.x * along + fwd.y * cross, y: rwy.y - fwd.y * along - fwd.x * cross };
};

function stormAvoid(sim, a, hdg) {
  if (!sim.storm) return hdg;
  const v = hdgVec(hdg);
  let hit = false;
  for (let k = 1; k <= 6; k++) {
    if (Math.hypot(a.x + v.x * k - sim.storm.x, a.y + v.y * k - sim.storm.y) < sim.storm.r + 1.2) hit = true;
  }
  const dNow = Math.hypot(a.x - sim.storm.x, a.y - sim.storm.y);
  if (hit || dNow < sim.storm.r + 1.5) {
    const away = bearingTo({ x: sim.storm.x, y: sim.storm.y }, a);
    const rel = angDiff(hdg, away);
    return norm360(away + (rel >= 0 ? 80 : -80));
  }
  return hdg;
}

export function autopilotCommands(sim) {
  const cmds = [];
  const act = sim.aircraft.filter(isActive);
  const order = [...act].sort((a, b) => (a.type === "priority" ? 0 : 1) - (b.type === "priority" ? 0 : 1) || a.spawnedAt - b.spawnedAt);
  for (const a of act) {
    if (a.phase === "final") { a.apLeg = "final"; continue; }
    const rwy = runwayById(sim, a.runway);
    const g = localizerGeometry(rwy, a);
    if (!a.apSide) {
      a.apSide = g.cross >= 0 ? 1 : -1;
      if (sim.storm) {
        const p1 = toLocal(rwy, 12, 5), p2 = toLocal(rwy, 12, -5);
        const d1 = Math.hypot(p1.x - sim.storm.x, p1.y - sim.storm.y);
        const d2 = Math.hypot(p2.x - sim.storm.x, p2.y - sim.storm.y);
        if (Math.min(d1, d2) < sim.storm.r + 2.5) a.apSide = d1 >= d2 ? 1 : -1;
      }
    }
    const side = a.apSide;
    if (!a.apLeg) a.apLeg = "downwind";
    const aligned = Math.abs(angDiff(a.hdg, rwy.hdg)) < 35;

    // Leg transitions (hysteresis via stored leg)
    if (a.apLeg === "downwind") {
      if (g.along > 4 && Math.abs(g.cross) < 1.8 && aligned) a.apLeg = "intercept";
      else if (g.along >= 9.5 && Math.abs(g.cross) >= 1.8) a.apLeg = "base";
      else if (g.along >= 9.5 && Math.abs(g.cross) < 1.8) a.apLeg = "intercept";
    } else if (a.apLeg === "base") {
      if (Math.abs(g.cross) < 2.6 && g.along > 4.5) a.apLeg = "intercept";
      else if (g.along < 5.5) a.apLeg = "downwind"; // base overshot toward the field: go around the pattern
      else if (g.along < 3) a.apLeg = "downwind";
    } else if (a.apLeg === "intercept") {
      if (Math.abs(g.cross) > 3 || g.along < 2.5) a.apLeg = "downwind";
    }

    let target, wantAlt;
    if (a.apLeg === "intercept") {
      target = toLocal(rwy, Math.max(3, g.along - 4), 0);
      wantAlt = 3000;
      // point straight down the localizer once close to centerline
      if (Math.abs(g.cross) < 1.0) target = toLocal(rwy, 0, 0);
    } else if (a.apLeg === "base") {
      target = toLocal(rwy, Math.max(8, g.along - 1.5), 0);
      wantAlt = 3000;
    } else {
      target = toLocal(rwy, 12, side * 5);
      wantAlt = 4000;
    }
    const hdg = stormAvoid(sim, a, bearingTo(a, target));
    if (Math.abs(angDiff(hdg, a.targetHdg)) > 5) cmds.push({ type: "heading", id: a.id, value: Math.round(hdg) });

    // Vertical stacking against nearby non-final traffic
    
    const near = act.filter((b) => b !== a && b.phase !== "final" && dist(a, b) < 7.5);
    const conflictAlt = (alt) => near.some((b) => Math.abs(b.alt - alt) < SEP_FT || Math.abs(b.targetAlt - alt) < SEP_FT);
    if (conflictAlt(wantAlt)) {
      const rank = order.indexOf(a);
      const options = rank % 2 === 0 ? [wantAlt + 1000, wantAlt + 2000, wantAlt - 1000, wantAlt + 3000] : [wantAlt + 2000, wantAlt + 1000, wantAlt + 3000, wantAlt - 1000];
      const pick = options.find((o) => o >= 3000 && o <= 10000 && !conflictAlt(o));
      if (pick) wantAlt = pick;
    }
    if (wantAlt !== a.targetAlt) cmds.push({ type: "altitude", id: a.id, value: wantAlt });
    const perf = PERF[a.type];
    const rank = order.indexOf(a);
    const wantSpd = a.type === "priority" ? perf.cruise : rank >= 2 ? perf.min + 10 : perf.cruise - 30;
    if (Math.abs(a.targetSpd - wantSpd) >= 10) cmds.push({ type: "speed", id: a.id, value: wantSpd });
  }
  return cmds;
}

export function runAutopilot(scenario, { decideEvery = 3 } = {}) {
  const sim = createSim(scenario);
  const log = [];
  while (sim.status === "running" && sim.tick <= scenario.duration + 2) {
    if (sim.tick % decideEvery === 0) {
      for (const c of autopilotCommands(sim)) {
        const r = applyCommand(sim, c);
        if (r.ok) log.push({ tick: sim.tick, ...c });
      }
    }
    stepSim(sim, 1);
  }
  return { sim, log };
}
