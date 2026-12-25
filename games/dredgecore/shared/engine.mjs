// DredgeCore — isomorphic deterministic engine (runs in Node and the browser, zero deps)
// Grid strata generation, sonar reveal math, drilling / heat / hull-pressure / tether mechanics.

export const TILE = 32;
export const COLS = 24;
export const SURFACE_ROWS = 2;

export const T = Object.freeze({
  EMPTY: 0,
  ROCK: 1,
  HARD: 2,
  BEDROCK: 3,
  COBALT: 4,
  IRIDIUM: 5,
  AMBER: 6,
  METHANE: 7,
  FAULT: 8,
  LOCK: 9,
});

export const ORE_VALUE = Object.freeze({ [T.COBALT]: 10, [T.IRIDIUM]: 25, [T.AMBER]: 60 });
export const ORE_NAME = Object.freeze({ [T.COBALT]: "cobalt", [T.IRIDIUM]: "iridium", [T.AMBER]: "core-amber" });

export const ZONES = Object.freeze([
  { id: 1, name: "Silt Shelf",        sub: "Loose sediment over the first cobalt seams", depth: 34, quota: 60,  par: 150, pressure: 0.55, methane: 0.010, faults: 0.010, hard: 0.05, leviathans: 0, lock: 20, seed: 1101 },
  { id: 2, name: "Cobalt Veins",      sub: "Rich blue seams threaded with gas pockets",  depth: 44, quota: 120, par: 190, pressure: 0.75, methane: 0.022, faults: 0.016, hard: 0.10, leviathans: 1, lock: 24, seed: 2202 },
  { id: 3, name: "Methane Cathedral", sub: "Vaulted caverns of pressurized gas",         depth: 54, quota: 190, par: 240, pressure: 0.95, methane: 0.040, faults: 0.020, hard: 0.14, leviathans: 1, lock: 28, seed: 3303 },
  { id: 4, name: "Fault Labyrinth",   sub: "Fractured bedrock that groans under load",   depth: 64, quota: 270, par: 300, pressure: 1.20, methane: 0.034, faults: 0.045, hard: 0.20, leviathans: 2, lock: 32, seed: 4404 },
  { id: 5, name: "Core-Amber Abyss",  sub: "Where the crust bleeds amber light",         depth: 76, quota: 380, par: 380, pressure: 1.50, methane: 0.040, faults: 0.040, hard: 0.26, leviathans: 3, lock: 36, seed: 5505 },
]);

export const STRATUM_ROWS = 26;

export const UPGRADES = Object.freeze({
  drill:  { name: "Carbide Drill", desc: "Drill 22% faster through rock and ore", max: 4, costs: [30, 60, 100, 150] },
  sonar:  { name: "Sonar Array",   desc: "+1.6 tiles sonar radius, echoes linger longer", max: 4, costs: [25, 50, 90, 140] },
  hull:   { name: "Hull Plating",  desc: "Pressure builds 16% slower, softer blasts", max: 4, costs: [35, 70, 110, 160] },
  cargo:  { name: "Cargo Rack",    desc: "+4 cargo hold capacity", max: 4, costs: [20, 45, 80, 120] },
  cooler: { name: "Coolant Loop",  desc: "Drill heat builds slower, sheds faster", max: 3, costs: [30, 65, 110] },
});

// ---------- deterministic RNG ----------
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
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

export function utcDateString(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function dailySeed(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("INVALID_DATE");
  return hashString("dredgecore-daily-" + dateStr);
}

// ---------- strata generation ----------
export function tileAt(map, c, r) {
  if (c < 0 || c >= map.cols || r < 0) return T.BEDROCK;
  if (r >= map.rows) return T.ROCK;
  return map.tiles[r * map.cols + c];
}
function setTile(map, c, r, v) {
  if (c < 0 || c >= map.cols || r < 0 || r >= map.rows) return;
  map.tiles[r * map.cols + c] = v;
}

function fillRows(map, r0, r1, params) {
  const rng = params.rng;
  const depthSpan = Math.max(1, params.depthScale || 60);
  for (let r = r0; r < r1; r++) {
    const depth = r - SURFACE_ROWS + 1;
    const deep = Math.min(1.4, depth / depthSpan);
    for (let c = 0; c < map.cols; c++) {
      if (r < SURFACE_ROWS) { setTile(map, c, r, T.EMPTY); continue; }
      if (c === 0 || c === map.cols - 1) { setTile(map, c, r, T.BEDROCK); continue; }
      const roll = rng();
      const hardP = params.hard * (0.6 + deep);
      const faultP = params.faults * (0.5 + deep);
      const methP = params.methane * (0.6 + deep);
      let t = T.ROCK;
      if (roll < hardP) t = T.HARD;
      else if (roll < hardP + faultP) t = T.FAULT;
      else if (roll < hardP + faultP + methP) t = T.METHANE;
      setTile(map, c, r, t);
    }
  }
}

function placeVeins(map, r0, r1, params) {
  const rng = params.rng;
  const rowsAvail = Math.max(1, r1 - r0);
  const veinCount = Math.round(rowsAvail * 0.7);
  for (let i = 0; i < veinCount; i++) {
    const r = r0 + Math.floor(rng() * rowsAvail);
    const c = 2 + Math.floor(rng() * (map.cols - 4));
    const depth = r - SURFACE_ROWS + 1;
    const deepFrac = depth / Math.max(1, params.depthScale || 60);
    const kindRoll = rng();
    let kind = T.COBALT;
    if (kindRoll > 0.86 - deepFrac * 0.25 && deepFrac > 0.45) kind = T.AMBER;
    else if (kindRoll > 0.62 - deepFrac * 0.15 && deepFrac > 0.18) kind = T.IRIDIUM;
    const len = 2 + Math.floor(rng() * 4);
    let cc = c, rr = r;
    for (let k = 0; k < len; k++) {
      const cur = tileAt(map, cc, rr);
      if (cur === T.ROCK || cur === T.HARD) setTile(map, cc, rr, kind);
      if (rng() < 0.5) cc += rng() < 0.5 ? -1 : 1; else rr += rng() < 0.7 ? 1 : -1;
      cc = Math.max(1, Math.min(map.cols - 2, cc));
      rr = Math.max(r0, Math.min(r1 - 1, rr));
    }
  }
  const clusters = Math.round(rowsAvail * params.methane * 2.2);
  for (let i = 0; i < clusters; i++) {
    const r = r0 + Math.floor(rng() * rowsAvail);
    const c = 2 + Math.floor(rng() * (map.cols - 4));
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [-1, 0]]) {
      if (rng() < 0.6 && tileAt(map, c + dc, r + dr) === T.ROCK) setTile(map, c + dc, r + dr, T.METHANE);
    }
  }
}

function carveLock(map, r, locks) {
  const left = locks.length % 2 === 0;
  const c0 = left ? 1 : map.cols - 4;
  for (let rr = r; rr < r + 3; rr++) {
    for (let cc = c0; cc < c0 + 3; cc++) setTile(map, cc, rr, T.EMPTY);
  }
  setTile(map, c0 + 1, r + 1, T.LOCK);
  locks.push({ c: c0 + 1, r: r + 1, side: left ? "port" : "starboard" });
}

function placeLeviathans(map, r0, r1, count, rng) {
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 30; tries++) {
      const r = r0 + Math.floor(rng() * Math.max(1, r1 - r0));
      const c = 3 + Math.floor(rng() * (map.cols - 6));
      const t = tileAt(map, c, r);
      if (t === T.LOCK || t === T.EMPTY) continue;
      if (map.leviathans.some((l) => Math.abs(l.r - r) < 6 && Math.abs(l.c - c) < 6)) continue;
      map.leviathans.push({ c, r });
      break;
    }
  }
}

function carveShaft(map) {
  const mid = Math.floor(map.cols / 2);
  for (let r = 0; r < SURFACE_ROWS + 2; r++) {
    for (let c = mid - 1; c <= mid + 1; c++) setTile(map, c, r, T.EMPTY);
  }
}

export function generateStrata({ mode = "campaign", zone = 1, date = null, seed = null } = {}) {
  let params;
  let resolvedSeed;
  let rows;
  if (mode === "campaign") {
    const z = ZONES[Math.max(0, Math.min(ZONES.length - 1, zone - 1))];
    params = { ...z, depthScale: z.depth };
    resolvedSeed = seed ?? z.seed;
    rows = SURFACE_ROWS + z.depth + 3;
  } else if (mode === "daily") {
    const d = date || utcDateString();
    params = { name: "Daily Borehole", depth: 60, quota: 200, par: 300, pressure: 1.0, methane: 0.03, faults: 0.028, hard: 0.16, leviathans: 2, lock: 26, depthScale: 60 };
    resolvedSeed = seed ?? dailySeed(d);
    rows = SURFACE_ROWS + 60 + 3;
  } else {
    mode = "endless";
    params = { name: "Abyssal Endless", depth: STRATUM_ROWS, quota: 0, par: 0, pressure: 0.7, methane: 0.026, faults: 0.024, hard: 0.14, leviathans: 1, lock: 0, depthScale: 70 };
    resolvedSeed = seed ?? ((Date.now() ^ 0x9e3779b9) >>> 0);
    rows = SURFACE_ROWS + STRATUM_ROWS;
  }
  const rng = mulberry32(resolvedSeed);
  params.rng = rng;
  const map = { cols: COLS, rows, tiles: new Uint8Array(COLS * rows), locks: [], leviathans: [], seed: resolvedSeed >>> 0, mode, params };
  fillRows(map, 0, rows, params);
  placeVeins(map, SURFACE_ROWS + 2, rows - 1, params);
  if (mode !== "endless") {
    for (let r = SURFACE_ROWS + params.lock; r < rows - 5; r += params.lock) carveLock(map, r, map.locks);
    placeLeviathans(map, SURFACE_ROWS + 10, rows - 3, params.leviathans, rng);
  } else {
    map.strataCount = 1;
    appendStratum(map);
  }
  carveShaft(map);
  if (mode !== "endless") for (let c = 0; c < map.cols; c++) setTile(map, c, rows - 1, T.BEDROCK);
  return map;
}

export function appendStratum(map) {
  const rng = map.params.rng;
  const oldRows = map.rows;
  const newRows = oldRows + STRATUM_ROWS;
  const next = new Uint8Array(map.cols * newRows);
  next.set(map.tiles);
  map.tiles = next;
  map.rows = newRows;
  const stratumIndex = Math.floor((oldRows - SURFACE_ROWS) / STRATUM_ROWS) + 1;
  const params = {
    ...map.params,
    rng,
    hard: Math.min(0.4, map.params.hard + stratumIndex * 0.03),
    methane: Math.min(0.06, map.params.methane + stratumIndex * 0.004),
    depthScale: 30 + stratumIndex * 18,
  };
  fillRows(map, oldRows, newRows, params);
  placeVeins(map, oldRows, newRows - 1, params);
  carveLock(map, oldRows + 1, map.locks);
  placeLeviathans(map, oldRows + 4, newRows - 2, Math.min(3, 1 + Math.floor(stratumIndex / 2)), rng);
  map.strataCount = stratumIndex + 1;
  return map;
}

export function mapFingerprint(map) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < map.tiles.length; i++) {
    h ^= map.tiles[i] + 1;
    h = Math.imul(h, 16777619) >>> 0;
  }
  for (const l of map.leviathans) h = Math.imul(h ^ ((l.c << 8) | l.r), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function countTiles(map) {
  const counts = {};
  for (let i = 0; i < map.tiles.length; i++) counts[map.tiles[i]] = (counts[map.tiles[i]] || 0) + 1;
  return counts;
}

// ---------- sonar reveal math ----------
export const SONAR = Object.freeze({ speed: 11, baseRadius: 6.5, life: 3.4, cooldown: 1.1 });

export function sonarRadiusFor(level) { return SONAR.baseRadius + level * 1.6; }
export function sonarLifeFor(level) { return SONAR.life + level * 0.5; }

/**
 * Reveal intensity (0..1) for a tile at distance d (tiles) from the ping origin,
 * when the wavefront has radius "front" and the echo age is "age" seconds.
 * Tiles ahead of the wavefront stay dark; echoes decay with age and fade at the radius edge.
 */
export function sonarIntensity(d, front, age, maxRadius, life) {
  if (d > maxRadius + 0.5) return 0;
  if (d > front + 0.35) return 0;
  const lifeLeft = Math.max(0, 1 - age / life);
  if (lifeLeft <= 0) return 0;
  const edgeFade = Math.max(0, Math.min(1, 1 - Math.max(0, d - maxRadius + 1.5) / 2));
  const ringBoost = Math.max(0, 1 - Math.abs(front - d) / 1.2) * 0.6;
  return Math.max(0, Math.min(1, (0.35 + 0.65 * lifeLeft) * edgeFade + ringBoost * lifeLeft));
}

export function tilesRevealedByPing(originC, originR, maxRadius) {
  const out = [];
  const r = Math.ceil(maxRadius + 0.5);
  for (let rr = originR - r; rr <= originR + r; rr++) {
    for (let cc = originC - r; cc <= originC + r; cc++) {
      const d = Math.hypot(cc - originC, rr - originR);
      if (d <= maxRadius + 0.5) out.push({ c: cc, r: rr, d });
    }
  }
  return out;
}

// ---------- run state ----------
function illuminate(run, x, y, radius, level) {
  ensureRevealSize(run);
  const r = Math.ceil(radius);
  const c0 = Math.floor(x), r0 = Math.floor(y);
  for (let rr = r0 - r; rr <= r0 + r; rr++) {
    for (let cc = c0 - r; cc <= c0 + r; cc++) {
      if (cc < 0 || rr < 0 || cc >= run.map.cols || rr >= run.map.rows) continue;
      const d = Math.hypot(cc + 0.5 - x, rr + 0.5 - y);
      if (d <= radius) {
        const i = rr * run.map.cols + cc;
        run.revealed[i] = Math.max(run.revealed[i], level * (1 - d / (radius * 1.6)));
      }
    }
  }
}

function ensureRevealSize(run) {
  const need = run.map.cols * run.map.rows;
  if (run.revealed.length < need) {
    const next = new Float32Array(need);
    next.set(run.revealed);
    run.revealed = next;
  }
}

function makeLevi(l, i) {
  return { id: i, x: l.c + 0.5, y: l.r + 0.5, homeX: l.c + 0.5, homeY: l.r + 0.5, awake: 0, seen: -99, biteCd: 0, phase: i * 1.7 };
}

export function createRun({ mode = "campaign", zone = 1, date = null, seed = null } = {}) {
  if (!["campaign", "daily", "endless"].includes(mode)) mode = "campaign";
  const map = generateStrata({ mode, zone, date, seed });
  const mid = Math.floor(map.cols / 2);
  const run = {
    mode, zone: mode === "campaign" ? Math.max(1, Math.min(5, zone)) : null,
    date: mode === "daily" ? (date || utcDateString()) : null,
    map,
    rig: { x: mid + 0.5, y: SURFACE_ROWS + 0.4, vx: 0, vy: 0, facing: Math.PI / 2, drillTarget: null, drillProgress: 0, drilling: false },
    upgrades: { drill: 0, sonar: 0, hull: 0, cargo: 0, cooler: 0 },
    hull: 0, heat: 0, overheated: false,
    cargo: [], cargoValue: 0, credit: 0,
    banked: 0, bankedCount: { cobalt: 0, iridium: 0, amber: 0 },
    tension: 0, tetherBroken: false, tetherSnapTimer: 0,
    time: 0, depth: 0, maxDepth: 0,
    pings: [], pingCooldown: 0, aggression: 0, lastPingAt: -99,
    leviathans: map.leviathans.map(makeLevi),
    revealed: new Float32Array(map.cols * map.rows),
    status: "playing",
    loseReason: null,
    stats: { pings: 0, drilled: 0, methaneBursts: 0, bites: 0, oreMined: 0, upgradesBought: 0, deposits: 0 },
    events: [],
    stratumReached: 1,
    pendingPick: null,
    picksTaken: 0,
    winchEngaged: false,
    dockedLock: null,
    quota: map.params.quota,
    par: map.params.par,
    stars: 0,
    score: 0,
  };
  illuminate(run, run.rig.x, run.rig.y, 3.2, 0.7);
  return run;
}

export function cargoCapacity(run) { return 8 + run.upgrades.cargo * 4; }
export function cargoLoad(run) { return run.cargo.length; }
export function spendableValue(run) { return run.cargoValue + run.credit; }

export function emitPing(run, { power = 1 } = {}) {
  if (run.status !== "playing") return { ok: false, reason: "not_playing" };
  if (run.pingCooldown > 0) return { ok: false, reason: "cooldown" };
  const maxRadius = sonarRadiusFor(run.upgrades.sonar) * (power > 1 ? 1.25 : 1);
  run.pings.push({ x: run.rig.x, y: run.rig.y, age: 0, front: 0, maxRadius, life: sonarLifeFor(run.upgrades.sonar), power });
  run.pingCooldown = SONAR.cooldown;
  run.stats.pings++;
  const aggressive = run.time - run.lastPingAt < 2.6;
  run.aggression += aggressive ? 0.6 : 0.24;
  run.lastPingAt = run.time;
  run.events.push({ type: "ping", power, aggressive });
  return { ok: true, maxRadius, aggressive };
}

function wakeLeviathans(run) {
  if (run.aggression < 1.6) return;
  let best = null, bestD = Infinity;
  for (const l of run.leviathans) {
    if (l.awake > 0) continue;
    const d = Math.hypot(l.x - run.rig.x, l.y - run.rig.y);
    if (d < bestD && d < 24) { bestD = d; best = l; }
  }
  if (best) {
    best.awake = 14;
    best.seen = run.time;
    run.aggression = 0.3;
    run.events.push({ type: "leviathan_wake", id: best.id });
  } else if (run.aggression > 2.4) {
    run.aggression = 1.2;
  }
}

function solid(t) { return t !== T.EMPTY && t !== T.LOCK; }

function hardness(t) {
  switch (t) {
    case T.ROCK: return 1;
    case T.HARD: return 2.1;
    case T.BEDROCK: return Infinity;
    case T.COBALT: return 1.25;
    case T.IRIDIUM: return 1.6;
    case T.AMBER: return 2.0;
    case T.METHANE: return 0.8;
    case T.FAULT: return 0.9;
    default: return 1;
  }
}

function drillRate(run) {
  let rate = 1.7 * (1 + 0.22 * run.upgrades.drill);
  if (run.heat > 80) rate *= 0.7;
  if (run.tension > 85) rate *= 0.75;
  return rate;
}

function platingFactor(run) { return 1 / (1 + 0.18 * run.upgrades.hull); }

function burstMethane(run, c, r) {
  const map = run.map;
  setTile(map, c, r, T.EMPTY);
  run.stats.methaneBursts++;
  const dmg = 16 * platingFactor(run);
  run.hull = Math.min(100, run.hull + dmg);
  for (let rr = r - 1; rr <= r + 1; rr++) {
    for (let cc = c - 1; cc <= c + 1; cc++) {
      if (cc === c && rr === r) continue;
      if (cc <= 0 || cc >= map.cols - 1) continue;
      if (tileAt(map, cc, rr) === T.METHANE) {
        setTile(map, cc, rr, T.EMPTY);
        run.hull = Math.min(100, run.hull + dmg * 0.5);
        run.stats.methaneBursts++;
      }
    }
  }
  run.heat = Math.min(100, run.heat + 12);
  run.events.push({ type: "methane", c, r });
}

function finishDrill(run, c, r) {
  const map = run.map;
  const t = tileAt(map, c, r);
  run.stats.drilled++;
  if (t === T.METHANE) { burstMethane(run, c, r); return; }
  if (t === T.FAULT) {
    setTile(map, c, r, T.EMPTY);
    run.hull = Math.min(100, run.hull + 6 * platingFactor(run));
    run.events.push({ type: "fault", c, r });
    return;
  }
  if (ORE_VALUE[t]) {
    setTile(map, c, r, T.EMPTY);
    if (cargoLoad(run) < cargoCapacity(run)) {
      run.cargo.push(t);
      run.cargoValue += ORE_VALUE[t];
      run.stats.oreMined++;
      run.events.push({ type: "ore", c, r, ore: ORE_NAME[t], value: ORE_VALUE[t] });
    } else {
      run.events.push({ type: "cargo_full", c, r, ore: ORE_NAME[t] });
    }
    return;
  }
  setTile(map, c, r, T.EMPTY);
  run.events.push({ type: "dug", c, r });
}

export function rigOverlapsLock(run) {
  for (const l of run.map.locks) {
    if (Math.abs(l.c + 0.5 - run.rig.x) < 1.4 && Math.abs(l.r + 0.5 - run.rig.y) < 1.4) return l;
  }
  return null;
}

export function atSurface(run) { return run.rig.y < SURFACE_ROWS + 0.9; }

export function depositCargo(run) {
  if (!run.cargo.length && !run.credit) return 0;
  const v = run.cargoValue + run.credit;
  for (const t of run.cargo) {
    const n = ORE_NAME[t];
    run.bankedCount[n === "core-amber" ? "amber" : n]++;
  }
  run.banked += v;
  run.cargo = [];
  run.cargoValue = 0;
  run.credit = 0;
  run.stats.deposits++;
  run.events.push({ type: "deposit", value: v, banked: run.banked });
  return v;
}

export function buyUpgrade(run, key) {
  const u = UPGRADES[key];
  if (!u) return { ok: false, reason: "unknown_upgrade" };
  if (run.status !== "playing") return { ok: false, reason: "not_playing" };
  if (!rigOverlapsLock(run)) return { ok: false, reason: "not_docked" };
  const lvl = run.upgrades[key];
  if (lvl >= u.max) return { ok: false, reason: "maxed" };
  const cost = u.costs[lvl];
  if (spendableValue(run) < cost) return { ok: false, reason: "insufficient_ore", cost, have: spendableValue(run) };
  let remaining = cost;
  // spend credit first
  const fromCredit = Math.min(run.credit, remaining);
  run.credit -= fromCredit;
  remaining -= fromCredit;
  run.cargo.sort((a, b) => ORE_VALUE[a] - ORE_VALUE[b]);
  let paid = 0;
  while (paid < remaining && run.cargo.length) paid += ORE_VALUE[run.cargo.shift()];
  run.credit += Math.max(0, paid - remaining);
  run.cargoValue = run.cargo.reduce((s, t) => s + ORE_VALUE[t], 0);
  run.upgrades[key] = lvl + 1;
  run.stats.upgradesBought++;
  run.events.push({ type: "upgrade", key, level: lvl + 1 });
  return { ok: true, level: lvl + 1, cost };
}

export function choosePick(run, key) {
  if (!run.pendingPick) return { ok: false, reason: "no_pick" };
  if (!run.pendingPick.includes(key)) return { ok: false, reason: "not_offered" };
  const u = UPGRADES[key];
  if (run.upgrades[key] < u.max) run.upgrades[key]++;
  run.pendingPick = null;
  run.picksTaken++;
  run.events.push({ type: "upgrade", key, level: run.upgrades[key] });
  return { ok: true };
}

function offerPick(run) {
  const keys = Object.keys(UPGRADES).filter((k) => run.upgrades[k] < UPGRADES[k].max);
  if (!keys.length) return;
  const rng = mulberry32((run.map.seed ^ Math.imul(run.stratumReached, 2654435761)) >>> 0);
  const pool = keys.slice();
  const pick = [];
  while (pick.length < 3 && pool.length) pick.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  run.pendingPick = pick;
  run.events.push({ type: "pick", options: pick });
}

export function computeStars(run) {
  if (run.banked + (atSurface(run) ? spendableValue(run) : 0) < run.quota) return 0;
  let s = 1;
  if (run.hull <= 60) s++;
  if (run.time <= run.par) s++;
  return s;
}

export function computeScore(run) {
  const depthBonus = Math.floor(run.maxDepth) * 3;
  const hullBonus = Math.round((100 - run.hull) * 2);
  const timeBonus = run.par ? Math.max(0, Math.round((run.par - run.time) * 2)) : 0;
  const total = run.banked + (run.status !== "lost" ? spendableValue(run) : 0);
  return Math.max(0, Math.round(total * 10 + depthBonus + hullBonus + timeBonus + run.picksTaken * 50 + run.stars * 150));
}

function lose(run, reason) {
  run.status = "lost";
  run.loseReason = reason;
  run.stars = 0;
  run.score = computeScore(run);
  run.events.push({ type: "lost", reason });
}

/**
 * Advance the simulation by dt seconds.
 * input: { up, down, left, right, winch, targetX, targetY }
 * targetX/targetY are world tile coordinates for click/tap-to-steer.
 */
export function stepRun(run, input = {}, dt = 1 / 60) {
  if (run.status !== "playing") return run;
  if (run.pendingPick) return run;
  dt = Math.max(0, Math.min(0.05, dt));
  run.time += dt;
  const map = run.map;
  const rig = run.rig;
  ensureRevealSize(run);

  if (run.mode === "endless" && rig.y > map.rows - STRATUM_ROWS * 0.75) {
    appendStratum(map);
    ensureRevealSize(run);
    while (run.leviathans.length < map.leviathans.length) {
      run.leviathans.push(makeLevi(map.leviathans[run.leviathans.length], run.leviathans.length));
    }
  }

  let ax = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let ay = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (!ax && !ay && Number.isFinite(input.targetX) && Number.isFinite(input.targetY)) {
    const dx = input.targetX - rig.x, dy = input.targetY - rig.y;
    if (Math.hypot(dx, dy) > 0.3) {
      if (Math.abs(dx) > Math.abs(dy)) ax = Math.sign(dx); else ay = Math.sign(dy);
    }
  }
  const surface = atSurface(run);
  if (input.winch && !surface) { ay = -1; ax = 0; run.winchEngaged = true; } else run.winchEngaged = false;

  const speed = (run.winchEngaged ? 4.8 : 3.8) * (run.tension > 90 ? 0.7 : 1);
  let drilling = false;
  rig.drilling = false;

  if ((ax || ay) && !run.overheated) {
    rig.facing = Math.atan2(ay, ax);
    if (ax) {
      const laneY = Math.floor(rig.y) + 0.5;
      rig.y += Math.max(-speed * dt, Math.min(speed * dt, laneY - rig.y));
    } else {
      const laneX = Math.floor(rig.x) + 0.5;
      rig.x += Math.max(-speed * dt, Math.min(speed * dt, laneX - rig.x));
    }
    const nx = rig.x + ax * speed * dt;
    const ny = rig.y + ay * speed * dt;
    const leadC = Math.floor(ax ? nx + ax * 0.42 : rig.x);
    const leadR = Math.floor(ay ? ny + ay * 0.42 : rig.y);
    const t = tileAt(map, leadC, leadR);
    if (!solid(t) || leadR < SURFACE_ROWS) {
      rig.x = nx; rig.y = ny;
      rig.drillTarget = null; rig.drillProgress = 0;
    } else if (t === T.BEDROCK) {
      rig.drillTarget = null;
      if (rig.bedrockBump === undefined || run.time - rig.bedrockBump > 0.8) { rig.bedrockBump = run.time; run.events.push({ type: "bedrock" }); }
    } else {
      drilling = true;
      rig.drilling = true;
      rig.drillTile = t;
      const key = leadC + "," + leadR;
      if (rig.drillTarget !== key) { rig.drillTarget = key; rig.drillProgress = 0; }
      rig.drillProgress += (drillRate(run) * dt) / hardness(t);
      run.heat += (t === T.HARD ? 16 : 10.5) * dt / (1 + 0.25 * run.upgrades.cooler);
      if (rig.drillProgress >= 1) {
        finishDrill(run, leadC, leadR);
        rig.drillTarget = null; rig.drillProgress = 0;
      }
    }
  }
  rig.x = Math.max(1.45, Math.min(map.cols - 1.45, rig.x));
  rig.y = Math.max(0.6, rig.y);

  if (!drilling) run.heat -= (15 + 7 * run.upgrades.cooler) * dt;
  run.heat = Math.max(0, Math.min(100, run.heat));
  if (!run.overheated && run.heat >= 100) { run.overheated = true; run.events.push({ type: "overheat" }); }
  if (run.overheated && run.heat <= 55) { run.overheated = false; run.events.push({ type: "cooled" }); }

  run.depth = Math.max(0, rig.y - SURFACE_ROWS);
  run.maxDepth = Math.max(run.maxDepth, run.depth);
  const depthFactor = run.depth / 40;
  let pressureRate = (0.08 + 0.36 * depthFactor) * map.params.pressure * platingFactor(run);
  if (run.mode === "endless") pressureRate *= 1 + run.stratumReached * 0.08;
  if (atSurface(run)) pressureRate = -7;
  run.hull = Math.max(0, Math.min(100, run.hull + pressureRate * dt));

  const lateral = Math.abs(rig.x - (Math.floor(map.cols / 2) + 0.5));
  const target = Math.min(100, run.depth * 0.5 + lateral * 1.6 + (run.winchEngaged ? 8 : 0));
  run.tension += (target - run.tension) * Math.min(1, dt * 2.5);
  if (run.tension >= 99.5 && run.depth > 60) {
    run.tetherSnapTimer += dt;
    if (run.tetherSnapTimer > 6) { run.tetherBroken = true; lose(run, "tether_snap"); return run; }
  } else run.tetherSnapTimer = 0;

  run.pingCooldown = Math.max(0, run.pingCooldown - dt);
  run.aggression = Math.max(0, run.aggression - dt * 0.12);
  for (const p of run.pings) {
    p.age += dt;
    p.front = Math.min(p.maxRadius + 1, p.front + SONAR.speed * dt);
    const r = Math.ceil(p.maxRadius + 1);
    const c0 = Math.floor(p.x), r0 = Math.floor(p.y);
    for (let rr = r0 - r; rr <= r0 + r; rr++) {
      for (let cc = c0 - r; cc <= c0 + r; cc++) {
        if (cc < 0 || rr < 0 || cc >= map.cols || rr >= map.rows) continue;
        const d = Math.hypot(cc + 0.5 - p.x, rr + 0.5 - p.y);
        const inten = sonarIntensity(d, p.front, Math.max(0, p.age - d / SONAR.speed), p.maxRadius, p.life);
        if (inten > 0) {
          const i = rr * map.cols + cc;
          run.revealed[i] = Math.max(run.revealed[i], inten * 0.95);
        }
      }
    }
    for (const l of run.leviathans) {
      const d = Math.hypot(l.x - p.x, l.y - p.y);
      if (d <= p.front + 0.5 && d <= p.maxRadius + 0.5) l.seen = run.time;
    }
  }
  run.pings = run.pings.filter((p) => p.age < p.life + p.maxRadius / SONAR.speed);
  wakeLeviathans(run);
  illuminate(run, rig.x, rig.y, 2.6, 1);
  const fade = Math.pow(0.972, dt * 60);
  for (let i = 0; i < run.revealed.length; i++) {
    if (run.revealed[i] > 0.2) run.revealed[i] = Math.max(0.2, run.revealed[i] * fade);
    else run.revealed[i] *= fade;
  }

  for (const l of run.leviathans) {
    l.biteCd = Math.max(0, l.biteCd - dt);
    if (l.awake > 0) {
      l.awake -= dt;
      const dx = rig.x - l.x, dy = rig.y - l.y;
      const d = Math.hypot(dx, dy) || 1;
      const sp = 1.35;
      l.x += (dx / d) * sp * dt;
      l.y += (dy / d) * sp * dt;
      if (d < 0.95 && l.biteCd <= 0) {
        l.biteCd = 1.6;
        run.hull = Math.min(100, run.hull + 14 * platingFactor(run));
        run.stats.bites++;
        run.events.push({ type: "bite", id: l.id });
      }
      if (l.awake <= 0) run.events.push({ type: "leviathan_sleep", id: l.id });
    } else {
      l.phase += dt;
      l.x += (l.homeX + Math.sin(l.phase * 0.4) * 1.5 - l.x) * dt * 0.5;
      l.y += (l.homeY + Math.cos(l.phase * 0.3) * 0.8 - l.y) * dt * 0.5;
    }
  }

  run.dockedLock = rigOverlapsLock(run);

  if (atSurface(run) && rig.y < SURFACE_ROWS + 0.6) {
    if (run.cargo.length || run.credit) depositCargo(run);
    if ((run.mode === "campaign" || run.mode === "daily") && run.banked >= run.quota && !run.quotaAnnounced) {
      run.quotaAnnounced = true;
      run.events.push({ type: "quota_met" });
    }
  }

  if (run.mode === "endless") {
    const stratum = Math.floor(run.depth / STRATUM_ROWS) + 1;
    if (stratum > run.stratumReached) {
      run.stratumReached = stratum;
      offerPick(run);
    }
  }

  if (run.hull >= 100) { lose(run, "hull_breach"); return run; }
  return run;
}

export function extractRun(run) {
  if (run.status !== "playing") return { ok: false, reason: "not_playing" };
  if (!atSurface(run)) return { ok: false, reason: "not_at_surface" };
  if (run.cargo.length || run.credit) depositCargo(run);
  if ((run.mode === "campaign" || run.mode === "daily") && run.banked < run.quota) {
    return { ok: false, reason: "quota_not_met", banked: run.banked, quota: run.quota };
  }
  run.status = run.mode === "endless" ? "extracted" : "won";
  run.stars = run.mode === "endless" ? 0 : computeStars(run);
  run.score = computeScore(run);
  run.events.push({ type: "extracted", stars: run.stars, score: run.score });
  return { ok: true, stars: run.stars, score: run.score };
}

export function endEndless(run) {
  if (run.mode !== "endless" || run.status !== "playing") return { ok: false, reason: "not_endless" };
  if ((run.cargo.length || run.credit) && atSurface(run)) depositCargo(run);
  run.status = "extracted";
  run.score = computeScore(run);
  return { ok: true, score: run.score };
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

export function buildShareCard(run) {
  const date = run.date || utcDateString();
  const stars = run.stars || computeStars(run);
  const starStr = "\u2605".repeat(stars) + "\u2606".repeat(Math.max(0, 3 - stars));
  const depth = Math.round(run.maxDepth * 10);
  const hull = Math.round(100 - run.hull);
  const outcome = run.status === "won" ? "SURFACED" : run.status === "lost" ? "LOST" : "IN PROGRESS";
  return [
    "DREDGECORE \u259a DAILY BOREHOLE " + date,
    "\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a\u259a",
    "DEPTH  " + String(depth).padStart(4, " ") + "m   " + outcome,
    "ORE    " + String(Math.round(run.banked)).padStart(4, " ") + "cr  " + starStr,
    "HULL   " + String(hull).padStart(4, " ") + "%   PINGS " + run.stats.pings,
    "TIME   " + formatTime(run.time) + "  SCORE " + (run.score || computeScore(run)),
  ].join("\n");
}

/** Theoretical maximum banked ore value for a map (validation bound). */
export function maxOreValue(map) {
  let v = 0;
  for (let i = 0; i < map.tiles.length; i++) v += ORE_VALUE[map.tiles[i]] || 0;
  return v;
}
