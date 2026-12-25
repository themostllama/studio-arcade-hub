// Airlock9 — isomorphic deterministic crisis simulation (no DOM, no Node APIs).
// Runs authoritatively on the server (node:sqlite sessions) and locally in the
// static PublishKit build. Fixed-step integration keeps results deterministic.

export const VERSION = "1.0.0";
export const DT = 0.1; // seconds per fixed step
export const NOMINAL = 101.3; // kPa
export const COLS = 3;
export const ROWS = 3;
export const BAY_COUNT = 9;

export const BAY_DEFS = [
  { id: 0, code: "A1", name: "COMMAND", short: "CMD" },
  { id: 1, code: "A2", name: "LAB", short: "LAB" },
  { id: 2, code: "A3", name: "MEDBAY", short: "MED" },
  { id: 3, code: "B1", name: "HAB RING", short: "HAB" },
  { id: 4, code: "B2", name: "REACTOR", short: "RXR" },
  { id: 5, code: "B3", name: "HYDROPONICS", short: "HYD" },
  { id: 6, code: "C1", name: "CARGO", short: "CGO" },
  { id: 7, code: "C2", name: "ENGINEERING", short: "ENG" },
  { id: 8, code: "C3", name: "DOCK", short: "DCK" },
];

// Internal bulkhead doors between orthogonal neighbours.
export const DOOR_DEFS = (() => {
  const doors = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const id = r * COLS + c;
      if (c < COLS - 1) doors.push({ id: doors.length, a: id, b: id + 1, axis: "v" });
      if (r < ROWS - 1) doors.push({ id: doors.length, a: id, b: id + COLS, axis: "h" });
    }
  }
  return doors;
})();

// Exterior airlock vents: every perimeter bay has one on each outward face.
export const VENT_DEFS = (() => {
  const vents = [];
  for (let id = 0; id < BAY_COUNT; id++) {
    const r = Math.floor(id / COLS), c = id % COLS;
    if (r === 0) vents.push({ id: vents.length, bay: id, side: "N" });
    if (r === ROWS - 1) vents.push({ id: vents.length, bay: id, side: "S" });
    if (c === 0) vents.push({ id: vents.length, bay: id, side: "W" });
    if (c === COLS - 1) vents.push({ id: vents.length, bay: id, side: "E" });
  }
  // The central reactor module vents through a dorsal hull port.
  vents.push({ id: vents.length, bay: 4, side: "D" });
  return vents;
})();

export const K = {
  doorFlow: 0.55,        // fraction-per-second equalisation coefficient
  ventFlow: 0.75,        // vent dump rate
  breachFlow: 0.5,      // per breach size unit
  scrubPressure: 5.0,    // kPa/s added by a scrubber into a sealed-ish bay
  scrubO2: 0.035,        // O2 fraction/s restored toward 0.21
  fireGrow: 0.055,
  fireBurnO2: 0.012,     // O2 fraction/s consumed per fire intensity
  fireHull: 1.1,         // hull/s per fire intensity
  breachHull: 0.55,      // hull/s per breach size
  coolantHull: 0.35,
  weldRate: 0.16,        // breach size/s per drone
  coolantFixRate: 0.22,
  droneSpeed: 1.35,      // bays per second
  crewSpeed: 0.9,
  hypoxiaGain: 7.5,      // %/s at zero breathable atmosphere (scaled)
  hypoxiaRecover: 3.0,
  fireSnuffPressure: 14, // kPa below which fire starves
  fireSnuffO2: 0.1,
  safePressure: 62,
  safeO2: 0.16,
  collapseHull: 0,
};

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

export function neighbors(bay) {
  const out = [];
  for (const d of DOOR_DEFS) {
    if (d.a === bay) out.push({ bay: d.b, door: d.id });
    else if (d.b === bay) out.push({ bay: d.a, door: d.id });
  }
  return out;
}

// ---------------------------------------------------------------- scenarios

export const MISSIONS = [
  {
    id: "m1", index: 1, name: "Micrometeor Shower",
    brief: "A debris stream punches three pinholes in the outer ring. Seal bulkheads, weld, keep the crew breathing.",
    duration: 150, crew: [3, 1, 2, 3, 0, 2, 1, 1, 2], drones: 2, scrubbers: 2, reserve: 100,
    events: [
      { t: 4, type: "breach", bay: 0, size: 0.7 },
      { t: 14, type: "breach", bay: 5, size: 0.8 },
      { t: 30, type: "breach", bay: 8, size: 0.6 },
      { t: 52, type: "breach", bay: 2, size: 0.9 },
      { t: 78, type: "breach", bay: 6, size: 0.7 },
    ],
    stars: { crew: [0.6, 0.85, 1.0], hull: [30, 50, 68] },
  },
  {
    id: "m2", index: 2, name: "Reactor Fire",
    brief: "An electrical arc ignites the reactor bay. Vent it to vacuum to snuff the fire, then seal and re-pressurize.",
    duration: 140, crew: [2, 2, 1, 2, 2, 1, 1, 2, 1], drones: 2, scrubbers: 2, reserve: 100,
    events: [
      { t: 3, type: "fire", bay: 4, intensity: 0.55 },
      { t: 40, type: "coolant", bay: 7, size: 0.6 },
      { t: 70, type: "fire", bay: 1, intensity: 0.45 },
    ],
    stars: { crew: [0.6, 0.85, 1.0], hull: [30, 50, 68] },
  },
  {
    id: "m3", index: 3, name: "Cascade Depressurization",
    brief: "A ruptured seal in the dock is bleeding the whole station through open bulkheads. Isolate fast.",
    duration: 150, crew: [2, 1, 2, 2, 1, 2, 2, 1, 3], drones: 2, scrubbers: 2, reserve: 90,
    events: [
      { t: 2, type: "breach", bay: 8, size: 1.4 },
      { t: 6, type: "breach", bay: 5, size: 0.6 },
      { t: 45, type: "breach", bay: 6, size: 1.0 },
      { t: 80, type: "breach", bay: 0, size: 0.8 },
    ],
    stars: { crew: [0.55, 0.8, 1.0], hull: [28, 48, 65] },
  },
  {
    id: "m4", index: 4, name: "Coolant Cascade",
    brief: "Coolant lines rupture in engineering and spread corrosive vapor. Patch leaks before hull integrity gives way.",
    duration: 150, crew: [2, 2, 2, 1, 1, 2, 2, 3, 1], drones: 2, scrubbers: 2, reserve: 100,
    events: [
      { t: 3, type: "coolant", bay: 7, size: 0.8 },
      { t: 20, type: "coolant", bay: 6, size: 0.7 },
      { t: 38, type: "fire", bay: 7, intensity: 0.4 },
      { t: 60, type: "coolant", bay: 4, size: 0.9 },
      { t: 90, type: "breach", bay: 3, size: 0.7 },
    ],
    stars: { crew: [0.6, 0.85, 1.0], hull: [30, 50, 68] },
  },
  {
    id: "m5", index: 5, name: "Solar Flare Blackout",
    brief: "A flare trips the grid. Fires spark in the dark while a micrometeor slips through the shield gap.",
    duration: 165, crew: [3, 2, 2, 3, 1, 2, 2, 2, 2], drones: 2, scrubbers: 1, reserve: 80,
    events: [
      { t: 3, type: "fire", bay: 1, intensity: 0.5 },
      { t: 12, type: "fire", bay: 6, intensity: 0.45 },
      { t: 26, type: "breach", bay: 2, size: 0.9 },
      { t: 55, type: "fire", bay: 4, intensity: 0.6 },
      { t: 75, type: "breach", bay: 8, size: 0.8 },
      { t: 100, type: "coolant", bay: 3, size: 0.7 },
    ],
    stars: { crew: [0.55, 0.8, 1.0], hull: [26, 46, 64] },
  },
  {
    id: "m6", index: 6, name: "Kessler Night",
    brief: "The station drifts through a Kessler debris field. Breaches, fires and coolant leaks arrive together.",
    duration: 180, crew: [3, 2, 3, 3, 2, 3, 2, 3, 3], drones: 3, scrubbers: 2, reserve: 110,
    events: [
      { t: 3, type: "breach", bay: 0, size: 0.9 },
      { t: 10, type: "breach", bay: 8, size: 1.0 },
      { t: 22, type: "fire", bay: 4, intensity: 0.55 },
      { t: 36, type: "coolant", bay: 5, size: 0.8 },
      { t: 50, type: "breach", bay: 3, size: 1.1 },
      { t: 66, type: "fire", bay: 7, intensity: 0.5 },
      { t: 84, type: "breach", bay: 2, size: 0.9 },
      { t: 104, type: "breach", bay: 6, size: 1.0 },
      { t: 124, type: "fire", bay: 1, intensity: 0.6 },
      { t: 140, type: "coolant", bay: 7, size: 0.8 },
    ],
    stars: { crew: [0.5, 0.75, 0.95], hull: [24, 42, 60] },
  },
];

export function getMission(id) {
  return MISSIONS.find((m) => m.id === id) || null;
}

const DAILY_NAMES = ["Perseid Breach", "Nightside Leak", "Terminator Fire", "Graveyard Drift", "Apogee Alarm", "Limb Crossing", "Eclipse Vent"];

export function generateDaily(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey))) throw new Error("invalid_date");
  const seed = hashString("airlock9-daily-" + dateKey);
  const rng = mulberry32(seed);
  const duration = 160;
  const events = [];
  const count = 6 + Math.floor(rng() * 3);
  let t = 3;
  const types = ["breach", "breach", "fire", "coolant", "breach", "fire"];
  for (let i = 0; i < count; i++) {
    const type = types[Math.floor(rng() * types.length)];
    const bay = Math.floor(rng() * BAY_COUNT);
    const ev = { t: Math.round(t), type, bay };
    if (type === "fire") ev.intensity = Math.round((0.4 + rng() * 0.3) * 100) / 100;
    else ev.size = Math.round((0.6 + rng() * 0.6) * 100) / 100;
    events.push(ev);
    t += 12 + rng() * 14;
    if (t > duration - 20) break;
  }
  const crew = [];
  for (let i = 0; i < BAY_COUNT; i++) crew.push(1 + Math.floor(rng() * 3));
  return {
    id: "daily-" + dateKey, mode: "daily", dateKey, seed,
    name: "Daily Breach · " + DAILY_NAMES[seed % DAILY_NAMES.length],
    brief: "UTC " + dateKey + " crisis shift. Same station, same storm for every flight director today.",
    duration, crew, events, drones: 2, scrubbers: 2, reserve: 100,
    stars: { crew: [0.55, 0.8, 1.0], hull: [28, 48, 66] },
  };
}

export function generateWave(seed, wave) {
  const rng = mulberry32(hashString("airlock9-wave-" + seed + "-" + wave));
  const duration = 70 + Math.min(30, wave * 4);
  const count = Math.min(9, 2 + wave);
  const events = [];
  let t = 3;
  for (let i = 0; i < count; i++) {
    const roll = rng();
    const type = roll < 0.5 ? "breach" : roll < 0.78 ? "fire" : "coolant";
    const bay = Math.floor(rng() * BAY_COUNT);
    const ev = { t: Math.round(t), type, bay };
    const scale = 1 + Math.min(0.6, wave * 0.06);
    if (type === "fire") ev.intensity = Math.round(Math.min(0.9, (0.4 + rng() * 0.25) * scale) * 100) / 100;
    else ev.size = Math.round(Math.min(1.6, (0.55 + rng() * 0.5) * scale) * 100) / 100;
    events.push(ev);
    t += Math.max(5, (duration - 16) / count) * (0.7 + rng() * 0.6);
  }
  return { wave, duration, events };
}

export const UPGRADES = [
  { id: "plating", name: "Ablative Plating", desc: "Hull damage from breaches, fire and coolant −25%." },
  { id: "drone", name: "Extra Repair Drone", desc: "+1 drone in the hangar (max 5)." },
  { id: "scrubber", name: "Auxiliary Scrubber", desc: "+1 O2 scrubber to route (max 4)." },
  { id: "reserve", name: "Reserve O2 Tanks", desc: "+40 reserve oxygen for re-pressurization." },
  { id: "welders", name: "Arc Welders Mk II", desc: "Drone weld & patch speed +35%." },
  { id: "seals", name: "Rapid Door Seals", desc: "Bulkhead doors leak 60% less when shut." },
  { id: "medkits", name: "Crew Medkits", desc: "Hypoxia recovery doubled; hypoxia gain −20%." },
  { id: "pumps", name: "High-Flow Scrubbers", desc: "Scrubber re-pressurization +40%." },
];

export function upgradeChoices(seed, wave) {
  const rng = mulberry32(hashString("airlock9-upgrades-" + seed + "-" + wave));
  const pool = UPGRADES.slice();
  const picks = [];
  while (picks.length < 3 && pool.length) {
    picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  return picks;
}

// ---------------------------------------------------------------- state

function makeBay(i, crew) {
  return {
    id: i,
    p: NOMINAL,
    o2: 0.2095,
    hull: 100,
    breach: 0,
    fire: 0,
    coolant: 0,
    scrubber: false,
    collapsed: false,
    crewStart: crew,
  };
}

export function createGame(scenario, opts = {}) {
  const crew = scenario.crew || [2, 2, 2, 2, 2, 2, 2, 2, 2];
  const g = {
    v: VERSION,
    mode: opts.mode || scenario.mode || "mission",
    scenarioId: scenario.id,
    name: scenario.name,
    seed: scenario.seed ?? null,
    dateKey: scenario.dateKey ?? null,
    wave: opts.wave || 1,
    duration: scenario.duration,
    starsSpec: scenario.stars || { crew: [0.6, 0.85, 1], hull: [30, 50, 68] },
    t: 0,
    step: 0,
    status: "running", // running | won | lost
    lossReason: null,
    bays: [],
    doors: DOOR_DEFS.map((d) => ({ id: d.id, a: d.a, b: d.b, open: true })),
    vents: VENT_DEFS.map((v) => ({ id: v.id, bay: v.bay, side: v.side, open: false })),
    crew: [],
    drones: [],
    scrubberCount: scenario.scrubbers ?? 2,
    reserve: scenario.reserve ?? 100,
    reserveMax: scenario.reserve ?? 100,
    events: (scenario.events || []).map((e, i) => ({ ...e, i, fired: false })),
    upgrades: { ...(opts.upgrades || {}) },
    crewTotal: 0,
    crewLost: 0,
    stats: { doorsSlammed: 0, ventsOpened: 0, welds: 0, firesSnuffed: 0, escorts: 0, repressurized: 0 },
    log: [],
    nextCrewId: 1,
    score: 0,
  };
  for (let i = 0; i < BAY_COUNT; i++) g.bays.push(makeBay(i, crew[i] || 0));
  for (let i = 0; i < BAY_COUNT; i++) {
    for (let k = 0; k < (crew[i] || 0); k++) {
      g.crew.push({ id: g.nextCrewId++, bay: i, hypoxia: 0, alive: true, safe: false, escort: null, path: [], prog: 0 });
    }
  }
  g.crewTotal = g.crew.length;
  const dn = scenario.drones ?? 2;
  for (let i = 0; i < dn; i++) {
    g.drones.push({ id: i + 1, bay: 4, task: null, target: null, crewId: null, path: [], prog: 0, state: "idle" });
  }
  // initial scrubber placement: spread
  const spots = [1, 7, 3, 5];
  for (let i = 0; i < g.scrubberCount; i++) g.bays[spots[i % spots.length]].scrubber = true;
  applyUpgradeCounts(g);
  pushLog(g, "SHIFT START · " + scenario.name.toUpperCase());
  return g;
}

function applyUpgradeCounts(g) {
  const u = g.upgrades;
  const wantDrones = Math.min(5, (g.drones.length) + 0);
  void wantDrones;
  if (u.reserve) {
    const bonus = 40 * u.reserve;
    g.reserveMax = (g.reserveMax || 100);
    void bonus;
  }
}

export function pushLog(g, text) {
  g.log.push({ t: Math.round(g.t * 10) / 10, text });
  if (g.log.length > 60) g.log.shift();
}

export function bayLabel(i) {
  const b = BAY_DEFS[i];
  return b ? b.code + " " + b.name : "?";
}

export function isBreathable(bay) {
  return !bay.collapsed && bay.p >= K.safePressure && bay.o2 >= K.safeO2 && bay.fire < 0.35;
}

export function bayStatus(bay) {
  if (bay.collapsed) return "COLLAPSED";
  if (bay.breach > 0.01 && bay.p < 20) return "VACUUM";
  if (bay.fire > 0.05) return "FIRE";
  if (bay.p < 20) return "VACUUM";
  if (bay.breach > 0.01) return "BREACH";
  if (bay.coolant > 0.01) return "COOLANT";
  if (bay.p < K.safePressure || bay.o2 < K.safeO2) return "LOW O2";
  return "NOMINAL";
}

// Path through doors. closedOk=false requires open doors (crew), true allows any (drones fly ducts? no: drones use doors too but can pass closed doors slowly)
export function findPath(g, from, to, { throughClosed = true } = {}) {
  if (from === to) return [];
  const prev = new Array(BAY_COUNT).fill(-1);
  const prevDoor = new Array(BAY_COUNT).fill(-1);
  const seen = new Array(BAY_COUNT).fill(false);
  const q = [from];
  seen[from] = true;
  while (q.length) {
    const cur = q.shift();
    for (const n of neighbors(cur)) {
      if (seen[n.bay]) continue;
      const door = g.doors[n.door];
      if (!throughClosed && !door.open) continue;
      if (g.bays[n.bay].collapsed && n.bay !== to) continue;
      seen[n.bay] = true;
      prev[n.bay] = cur;
      prevDoor[n.bay] = n.door;
      if (n.bay === to) {
        const path = [];
        let c = to;
        while (c !== from) {
          path.unshift({ bay: c, door: prevDoor[c] });
          c = prev[c];
        }
        return path;
      }
      q.push(n.bay);
    }
  }
  return null;
}

// ---------------------------------------------------------------- actions

export function applyAction(g, action) {
  if (!action || typeof action !== "object") return { ok: false, error: "invalid_action" };
  if (g.status !== "running") return { ok: false, error: "shift_over" };
  const type = action.type;
  if (type === "door") {
    const d = g.doors[action.door];
    if (!d || !Number.isInteger(action.door)) return { ok: false, error: "invalid_door" };
    d.open = typeof action.open === "boolean" ? action.open : !d.open;
    if (!d.open) g.stats.doorsSlammed++;
    pushLog(g, (d.open ? "DOOR OPEN · " : "DOOR SLAM · ") + BAY_DEFS[d.a].code + "↔" + BAY_DEFS[d.b].code);
    return { ok: true, sound: d.open ? "doorOpen" : "doorSlam" };
  }
  if (type === "vent") {
    const v = g.vents[action.vent];
    if (!v || !Number.isInteger(action.vent)) return { ok: false, error: "invalid_vent" };
    v.open = typeof action.open === "boolean" ? action.open : !v.open;
    if (v.open) g.stats.ventsOpened++;
    pushLog(g, (v.open ? "VENT OPEN · " : "VENT SEALED · ") + BAY_DEFS[v.bay].code + " " + v.side);
    return { ok: true, sound: v.open ? "vent" : "doorSlam" };
  }
  if (type === "scrubber") {
    const bay = action.bay;
    if (!Number.isInteger(bay) || bay < 0 || bay >= BAY_COUNT) return { ok: false, error: "invalid_bay" };
    const target = g.bays[bay];
    if (target.scrubber) {
      target.scrubber = false;
      pushLog(g, "SCRUBBER RECALLED · " + BAY_DEFS[bay].code);
      return { ok: true, sound: "click" };
    }
    const active = g.bays.filter((b) => b.scrubber).length;
    if (active >= g.scrubberCount) {
      // reroute: move the scrubber from the healthiest bay
      let best = null;
      for (const b of g.bays) {
        if (!b.scrubber) continue;
        const health = b.p + b.o2 * 100 - b.fire * 50;
        if (!best || health > best.health) best = { b, health };
      }
      if (best) best.b.scrubber = false;
    }
    target.scrubber = true;
    pushLog(g, "SCRUBBER ROUTED · " + BAY_DEFS[bay].code);
    return { ok: true, sound: "click" };
  }
  if (type === "drone") {
    const bay = action.bay;
    if (!Number.isInteger(bay) || bay < 0 || bay >= BAY_COUNT) return { ok: false, error: "invalid_bay" };
    if (g.bays[bay].collapsed) return { ok: false, error: "bay_collapsed" };
    let drone = Number.isInteger(action.drone) ? g.drones.find((d) => d.id === action.drone) : null;
    if (!drone) {
      drone = g.drones.find((d) => d.state === "idle") || null;
    }
    if (!drone) {
      // reassign the drone closest to finishing? pick nearest
      let bestD = Infinity;
      for (const d of g.drones) {
        const dist = Math.abs(d.bay - bay);
        if (dist < bestD) { bestD = dist; drone = d; }
      }
    }
    if (!drone) return { ok: false, error: "no_drone" };
    const path = findPath(g, drone.bay, bay, { throughClosed: true });
    if (path === null) return { ok: false, error: "no_path" };
    drone.task = "repair";
    drone.target = bay;
    drone.crewId = null;
    drone.path = path;
    drone.prog = 0;
    drone.state = path.length ? "moving" : "working";
    pushLog(g, "DRONE " + drone.id + " DISPATCHED · " + BAY_DEFS[bay].code);
    return { ok: true, sound: "drone", drone: drone.id };
  }
  if (type === "escort") {
    const crewId = action.crew;
    const bay = action.bay;
    const pod = g.crew.find((c) => c.id === crewId);
    if (!pod || !pod.alive) return { ok: false, error: "invalid_crew" };
    if (!Number.isInteger(bay) || bay < 0 || bay >= BAY_COUNT) return { ok: false, error: "invalid_bay" };
    if (pod.bay === bay) return { ok: false, error: "already_there" };
    const path = findPath(g, pod.bay, bay, { throughClosed: false });
    if (path === null) return { ok: false, error: "no_open_route" };
    let drone = g.drones.find((d) => d.state === "idle") || g.drones.find((d) => d.task !== "escort") || g.drones[0];
    if (!drone) return { ok: false, error: "no_drone" };
    // drone goes to pod first, then accompanies along path
    const toPod = findPath(g, drone.bay, pod.bay, { throughClosed: true }) || [];
    drone.task = "escort";
    drone.crewId = pod.id;
    drone.target = bay;
    drone.path = toPod;
    drone.prog = 0;
    drone.state = toPod.length ? "moving" : "working";
    pod.escort = { drone: drone.id, target: bay, path, active: toPod.length === 0 };
    if (toPod.length === 0) { pod.path = path.slice(); pod.prog = 0; }
    pushLog(g, "ESCORT POD " + pod.id + " → " + BAY_DEFS[bay].code);
    return { ok: true, sound: "drone", drone: drone.id };
  }
  if (type === "recall") {
    const drone = g.drones.find((d) => d.id === action.drone);
    if (!drone) return { ok: false, error: "invalid_drone" };
    if (drone.crewId) {
      const pod = g.crew.find((c) => c.id === drone.crewId);
      if (pod) { pod.escort = null; pod.path = []; }
    }
    drone.task = null; drone.target = null; drone.crewId = null; drone.path = []; drone.state = "idle";
    return { ok: true, sound: "click" };
  }
  return { ok: false, error: "unknown_action" };
}

// ---------------------------------------------------------------- stepping

function transferGas(a, b, frac) {
  // frac: portion of difference moved from higher to lower, applied symmetrically
  const dp = a.p - b.p;
  if (Math.abs(dp) < 1e-9) {
    // diffuse oxygen
    const dO = (a.o2 - b.o2) * frac * 0.5;
    a.o2 -= dO; b.o2 += dO;
    return;
  }
  const move = dp * frac; // pressure amount leaving a (positive if a higher)
  const src = move > 0 ? a : b;
  const dst = move > 0 ? b : a;
  const amt = Math.abs(move);
  const totalDst = dst.p + amt;
  dst.o2 = totalDst > 1e-9 ? (dst.o2 * dst.p + src.o2 * amt) / totalDst : src.o2;
  dst.p = totalDst;
  src.p -= amt;
  if (src.p < 0) src.p = 0;
}

function ventGas(bay, rate, dt) {
  const loss = bay.p * (1 - Math.exp(-rate * dt));
  bay.p -= loss;
  if (bay.p < 0.05) bay.p = 0;
  return loss;
}

export function stepOnce(g) {
  if (g.status !== "running") return;
  const dt = DT;
  const u = g.upgrades || {};
  const dmgMul = u.plating ? Math.pow(0.75, u.plating) : 1;
  g.step++;
  g.t = Math.round(g.step * dt * 1000) / 1000;

  // scripted events
  for (const ev of g.events) {
    if (!ev.fired && g.t >= ev.t) {
      ev.fired = true;
      const bay = g.bays[ev.bay];
      if (bay.collapsed) continue;
      if (ev.type === "breach") {
        bay.breach = Math.min(2.5, bay.breach + (ev.size || 0.7));
        pushLog(g, "⚠ HULL BREACH · " + bayLabel(ev.bay));
      } else if (ev.type === "fire") {
        bay.fire = Math.min(1, bay.fire + (ev.intensity || 0.5));
        pushLog(g, "⚠ ELECTRICAL FIRE · " + bayLabel(ev.bay));
      } else if (ev.type === "coolant") {
        bay.coolant = Math.min(2, bay.coolant + (ev.size || 0.7));
        pushLog(g, "⚠ COOLANT LEAK · " + bayLabel(ev.bay));
      }
    }
  }

  // door equalization
  const leakClosed = u.seals ? 0.012 * Math.pow(0.4, u.seals) : 0.012;
  for (const d of g.doors) {
    const a = g.bays[d.a], b = g.bays[d.b];
    const k = d.open ? K.doorFlow : leakClosed;
    const frac = 1 - Math.exp(-k * dt);
    transferGas(a, b, Math.min(0.5, frac) * (d.open ? 1 : 1));
  }

  for (const bay of g.bays) {
    if (bay.collapsed) { bay.p = 0; continue; }
    // breaches & vents to space
    if (bay.breach > 0) ventGas(bay, K.breachFlow * bay.breach, dt);
    let venting = false;
    for (const v of g.vents) if (v.bay === bay.id && v.open) venting = true;
    if (venting) ventGas(bay, K.ventFlow, dt);

    // scrubbers re-pressurize from reserve and restore O2
    if (bay.scrubber && !venting && g.reserve > 0) {
      const rate = K.scrubPressure * (u.pumps ? Math.pow(1.4, u.pumps) : 1);
      if (bay.p < NOMINAL) {
        const add = Math.min(NOMINAL - bay.p, rate * dt, g.reserve * 1.2);
        if (add > 0) {
          const total = bay.p + add;
          bay.o2 = total > 1e-9 ? (bay.o2 * bay.p + 0.2095 * add) / total : 0.2095;
          bay.p = total;
          g.reserve = Math.max(0, g.reserve - add / 6);
        }
      }
    }
    if (bay.scrubber && bay.p > 30 && bay.o2 < 0.2095) {
      bay.o2 = Math.min(0.2095, bay.o2 + K.scrubO2 * dt);
    }

    // fire dynamics
    if (bay.fire > 0) {
      const starved = bay.p < K.fireSnuffPressure || bay.o2 < K.fireSnuffO2;
      if (starved) {
        bay.fire -= 0.32 * dt;
        if (bay.fire <= 0) {
          bay.fire = 0;
          g.stats.firesSnuffed++;
          pushLog(g, "FIRE SNUFFED · " + bayLabel(bay.id));
        }
      } else {
        bay.fire = Math.min(1, bay.fire + K.fireGrow * dt * (0.5 + bay.o2 * 2));
        bay.o2 = Math.max(0, bay.o2 - K.fireBurnO2 * bay.fire * dt);
        bay.hull -= K.fireHull * bay.fire * dt * dmgMul;
      }
    }
    if (bay.breach > 0) bay.hull -= K.breachHull * bay.breach * dt * dmgMul;
    if (bay.coolant > 0) {
      bay.hull -= K.coolantHull * bay.coolant * dt * dmgMul;
      bay.o2 = Math.max(0, bay.o2 - 0.002 * bay.coolant * dt);
    }
    if (bay.hull <= K.collapseHull) {
      bay.hull = 0;
      bay.collapsed = true;
      bay.p = 0;
      bay.fire = 0;
      pushLog(g, "✖ HULL COLLAPSE · " + bayLabel(bay.id));
    }
  }

  stepDrones(g, dt);
  stepCrew(g, dt);
  checkEnd(g);
}

function moveAlong(entity, g, dt, speed, onArriveDoor) {
  // returns true if arrived at end of path
  if (!entity.path.length) return true;
  const next = entity.path[0];
  const door = g.doors[next.door];
  entity.prog += speed * dt;
  if (onArriveDoor && door && !door.open && entity.prog > 0.5 && !entity.waitingDoor) {
    // drones pause briefly to cycle a closed bulkhead
  }
  if (entity.prog >= 1) {
    entity.prog = 0;
    entity.bay = next.bay;
    entity.path.shift();
  }
  return entity.path.length === 0;
}

function stepDrones(g, dt) {
  const u = g.upgrades || {};
  const weldMul = u.welders ? Math.pow(1.35, u.welders) : 1;
  for (const d of g.drones) {
    if (d.state === "idle") continue;
    if (d.state === "moving") {
      const arrived = moveAlong(d, g, dt, K.droneSpeed);
      if (arrived) d.state = "working";
      continue;
    }
    if (d.state !== "working") continue;
    if (d.task === "repair") {
      const bay = g.bays[d.bay];
      if (bay.collapsed) { d.state = "idle"; d.task = null; continue; }
      if (bay.breach > 0) {
        bay.breach = Math.max(0, bay.breach - K.weldRate * weldMul * dt);
        if (bay.breach === 0) { g.stats.welds++; pushLog(g, "BREACH WELDED · " + bayLabel(bay.id)); }
      } else if (bay.coolant > 0) {
        bay.coolant = Math.max(0, bay.coolant - K.coolantFixRate * weldMul * dt);
        if (bay.coolant === 0) { g.stats.welds++; pushLog(g, "COOLANT PATCHED · " + bayLabel(bay.id)); }
      } else if (bay.hull < 100) {
        bay.hull = Math.min(100, bay.hull + 1.6 * weldMul * dt);
      } else {
        d.state = "idle"; d.task = null; d.target = null;
      }
    } else if (d.task === "escort") {
      const pod = g.crew.find((c) => c.id === d.crewId);
      if (!pod || !pod.alive) { d.state = "idle"; d.task = null; d.crewId = null; continue; }
      if (pod.escort && !pod.escort.active) {
        pod.escort.active = true;
        pod.path = pod.escort.path.slice();
        pod.prog = 0;
      }
      // follow pod
      d.bay = pod.bay;
      if (!pod.escort || pod.bay === pod.escort.target || (!pod.path.length && pod.escort.active)) {
        if (pod.bay === d.target) {
          g.stats.escorts++;
          pod.escort = null;
          d.state = "idle"; d.task = null; d.crewId = null; d.target = null;
        }
      }
    }
  }
}

function stepCrew(g, dt) {
  const u = g.upgrades || {};
  const gainMul = u.medkits ? Math.pow(0.8, u.medkits) : 1;
  const recMul = u.medkits ? Math.pow(2, u.medkits) : 1;
  for (const pod of g.crew) {
    if (!pod.alive) continue;
    // escorted movement through open doors only
    if (pod.escort && pod.escort.active && pod.path.length) {
      const next = pod.path[0];
      const door = g.doors[next.door];
      if (!door.open) {
        // route blocked: wait
      } else {
        pod.prog += K.crewSpeed * dt;
        if (pod.prog >= 1) {
          pod.prog = 0;
          pod.bay = next.bay;
          pod.path.shift();
        }
      }
    }
    const bay = g.bays[pod.bay];
    const partial = bay.p * bay.o2; // kPa O2
    const safePartial = K.safePressure * K.safeO2;
    if (bay.collapsed) {
      pod.hypoxia += 25 * dt;
    } else if (partial < safePartial || bay.fire >= 0.6) {
      const deficit = Math.min(1, Math.max(0, 1 - partial / safePartial));
      const fireExtra = bay.fire >= 0.6 ? 0.5 : 0;
      pod.hypoxia += K.hypoxiaGain * Math.min(1.5, deficit + fireExtra) * gainMul * dt;
    } else {
      pod.hypoxia = Math.max(0, pod.hypoxia - K.hypoxiaRecover * recMul * dt);
    }
    if (pod.hypoxia >= 100) {
      pod.hypoxia = 100;
      pod.alive = false;
      pod.escort = null;
      g.crewLost++;
      pushLog(g, "✖ CREW POD " + pod.id + " LOST · " + bayLabel(pod.bay));
    }
  }
}

export function crewAlive(g) {
  return g.crew.filter((c) => c.alive).length;
}

export function stationHull(g) {
  let s = 0;
  for (const b of g.bays) s += b.hull;
  return s / BAY_COUNT;
}

export function hazardsActive(g) {
  let n = 0;
  for (const b of g.bays) {
    if (b.breach > 0.01) n++;
    if (b.fire > 0.05) n++;
    if (b.coolant > 0.01) n++;
  }
  for (const e of g.events) if (!e.fired) n++;
  return n;
}

function checkEnd(g) {
  if (g.status !== "running") return;
  const collapsed = g.bays.filter((b) => b.collapsed).length;
  if (collapsed >= 3) {
    g.status = "lost";
    g.lossReason = "Station structural collapse";
  } else if (g.crewTotal > 0 && crewAlive(g) <= Math.floor(g.crewTotal * 0.34)) {
    g.status = "lost";
    g.lossReason = "Crew losses exceeded survival threshold";
  } else if (g.t >= g.duration) {
    if (hazardsActive(g) === 0 || g.t >= g.duration + 45) {
      g.status = "won";
      pushLog(g, "SHIFT COMPLETE");
    }
  }
  if (g.status !== "running") g.score = computeScore(g);
}

export function computeScore(g) {
  const alive = crewAlive(g);
  const hull = stationHull(g);
  const base = alive * 120 + Math.round(hull * 6) + Math.round(g.t) * 2;
  const bonus = g.stats.welds * 40 + g.stats.firesSnuffed * 60 + g.stats.escorts * 30;
  const waveBonus = g.mode === "endless" ? (g.wave - 1) * 250 : 0;
  const winBonus = g.status === "won" ? 500 : 0;
  return Math.max(0, Math.round(base + bonus + waveBonus + winBonus));
}

export function rateStars(g) {
  if (g.status !== "won") return 0;
  const frac = g.crewTotal ? crewAlive(g) / g.crewTotal : 1;
  const hull = stationHull(g);
  const s = g.starsSpec;
  let stars = 1;
  if (frac >= s.crew[1] && hull >= s.hull[1]) stars = 2;
  if (frac >= s.crew[2] && hull >= s.hull[2]) stars = 3;
  if (frac < s.crew[0]) stars = 1;
  return stars;
}

export function advance(g, seconds) {
  const steps = Math.max(0, Math.round(seconds / DT));
  for (let i = 0; i < steps && g.status === "running"; i++) stepOnce(g);
  return g;
}

export function publicView(g) {
  return {
    mode: g.mode,
    scenarioId: g.scenarioId,
    name: g.name,
    dateKey: g.dateKey,
    seed: g.seed,
    wave: g.wave,
    t: g.t,
    duration: g.duration,
    status: g.status,
    lossReason: g.lossReason,
    bays: g.bays.map((b) => ({ ...b, status: bayStatus(b), breathable: isBreathable(b) })),
    doors: g.doors.map((d) => ({ ...d })),
    vents: g.vents.map((v) => ({ ...v })),
    crew: g.crew.map((c) => ({ id: c.id, bay: c.bay, hypoxia: Math.round(c.hypoxia * 10) / 10, alive: c.alive, escorted: !!c.escort, moving: !!(c.escort && c.path.length), target: c.escort ? c.escort.target : null })),
    drones: g.drones.map((d) => ({ ...d, path: d.path.map((p) => p.bay) })),
    scrubberCount: g.scrubberCount,
    reserve: Math.round(g.reserve * 10) / 10,
    reserveMax: g.reserveMax,
    crewTotal: g.crewTotal,
    crewAlive: crewAlive(g),
    crewLost: g.crewLost,
    hull: Math.round(stationHull(g) * 10) / 10,
    hazards: hazardsActive(g),
    stats: { ...g.stats },
    log: g.log.slice(-14),
    score: g.status === "running" ? computeScore({ ...g, status: "running" }) : g.score,
    stars: rateStars(g),
    upcoming: g.events.filter((e) => !e.fired).length,
  };
}

export function telemetryCard(g, extra = {}) {
  const stars = rateStars(g);
  const starStr = "★".repeat(stars) + "☆".repeat(3 - stars);
  const lines = [
    "AIRLOCK9 · " + g.name.toUpperCase(),
    g.dateKey ? "UTC " + g.dateKey : "SHIFT " + (g.scenarioId || "").toUpperCase(),
    starStr + "  " + (g.status === "won" ? "SHIFT SURVIVED" : g.status === "lost" ? "SHIFT LOST" : "IN PROGRESS"),
    "CREW " + crewAlive(g) + "/" + g.crewTotal + "  HULL " + Math.round(stationHull(g)) + "%",
    "WELDS " + g.stats.welds + "  FIRES SNUFFED " + g.stats.firesSnuffed + "  DOORS SLAMMED " + g.stats.doorsSlammed,
    "SCORE " + (g.score || computeScore(g)),
  ];
  if (extra.wave) lines.splice(2, 0, "WAVE " + extra.wave);
  return lines.join("\n");
}

// Endless helpers
export function startEndless(seed, wave = 1, carry = null) {
  const w = generateWave(seed, wave);
  const scenario = {
    id: "endless-" + seed + "-" + wave,
    name: "Endless Orbit · Wave " + wave,
    duration: w.duration,
    events: w.events,
    crew: carry ? carry.crew : [2, 2, 2, 2, 1, 2, 2, 2, 2],
    drones: 2,
    scrubbers: 2,
    reserve: 100,
    stars: { crew: [0.5, 0.75, 1], hull: [25, 45, 65] },
    seed,
  };
  const g = createGame(scenario, { mode: "endless", wave, upgrades: carry ? carry.upgrades : {} });
  g.seed = seed;
  if (carry) {
    // carry station damage and crew condition forward
    for (let i = 0; i < BAY_COUNT; i++) {
      g.bays[i].hull = Math.min(100, carry.hull[i] + 12);
      g.bays[i].collapsed = carry.hull[i] <= 0;
    }
    g.crew.forEach((c, i) => { if (carry.hypoxia[i] != null) c.hypoxia = carry.hypoxia[i] * 0.5; });
    const extraD = g.upgrades.drone || 0;
    for (let i = 0; i < extraD && g.drones.length < 5; i++) g.drones.push({ id: g.drones.length + 1, bay: 4, task: null, target: null, crewId: null, path: [], prog: 0, state: "idle" });
    const extraS = g.upgrades.scrubber || 0;
    g.scrubberCount = Math.min(4, 2 + extraS);
    if (g.upgrades.reserve) { g.reserve += 40 * g.upgrades.reserve; g.reserveMax = g.reserve; }
  }
  return g;
}

export function endlessCarry(g) {
  return {
    hull: g.bays.map((b) => (b.collapsed ? 0 : b.hull)),
    hypoxia: g.crew.map((c) => (c.alive ? c.hypoxia : 60)),
    crew: null,
    upgrades: { ...g.upgrades },
    score: g.score,
  };
}

export function applyUpgrade(carry, id) {
  if (!UPGRADES.find((u) => u.id === id)) return false;
  carry.upgrades[id] = (carry.upgrades[id] || 0) + 1;
  return true;
}
