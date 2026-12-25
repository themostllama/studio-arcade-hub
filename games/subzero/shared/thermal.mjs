// SubZero thermal simulation — isomorphic (Node server + browser). Zero dependencies.
// Blizzard fronts sweep a polar grid; geothermal conduits carry reactor heat to research domes.

export const FREEZE_C = -40;
export const FLOOR_C = -80;
export const KINDS = ["pipe", "relay", "battery"];

export const PIECE = {
  pipe: { loss: 9, leak: 0.9, label: "Heat Pipe" },
  relay: { loss: 1.6, leak: 0.15, label: "Insulated Relay" },
  battery: { loss: 2.2, leak: 0.3, label: "Thermal Battery" }
};

export const BOILER = {
  1: { name: "ECO", heat: 58, fuel: 3 },
  2: { name: "STD", heat: 74, fuel: 6 },
  3: { name: "SURGE", heat: 92, fuel: 11 }
};

export const BATTERY_CAP = 36;
export const BATTERY_RATE = 0.35;
export const RELEASE_AMBIENT = -52;
export const BROWNOUT_DROP = 4.5;

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function isDateKey(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const key = (c, r) => c + "," + r;

// ---------------------------------------------------------------- levels
// Terrain rows: '.' ice, '#' pressure ridge (unbuildable), 'R' reactor, 'D' dome.
function parseTerrain(rows) {
  const ridges = [];
  const domes = [];
  let reactor = null;
  rows.forEach((row, r) => {
    [...row].forEach((ch, c) => {
      if (ch === "#") ridges.push([c, r]);
      else if (ch === "R") reactor = [c, r];
      else if (ch === "D") domes.push([c, r]);
    });
  });
  return { cols: rows[0].length, rows: rows.length, ridges, domes, reactor };
}

const BASE = {
  startTemp: -26,
  coupling: 0.42,
  domeCool: 0.34,
  domeHeat: 0.1,
  frontWidth: 1.6
};

function level(def) {
  const t = parseTerrain(def.terrain);
  const lv = { ...BASE, ...def, ...t };
  delete lv.terrain;
  lv.terrainRows = def.terrain;
  return lv;
}

export const CAMPAIGN = [
  level({
    id: 1,
    name: "First Light",
    station: "STN-01 VOSTOK SHELF",
    brief: "Lay heat pipes from the reactor to Dome A. Advance the front and hold above -40°C.",
    teaches: "Pipes & fronts",
    terrain: [".........", ".........", ".........", "..R...D..", ".........", "........."],
    ticks: 6,
    baseAmbient: -40,
    stormDrop: 22,
    drift: 4,
    pressure: 70,
    budget: { pipe: 6, relay: 0, battery: 0 },
    par: 4
  }),
  level({
    id: 2,
    name: "Ridge Line",
    station: "STN-02 AMUNDSEN RISE",
    brief: "A pressure ridge splits the shelf. Route around it; bare pipes bleed fuel inside the front.",
    teaches: "Ridges & leaks",
    terrain: [".........", "....#....", "....#....", ".R..#..D.", "....#....", "........."],
    ticks: 7,
    baseAmbient: -32,
    stormDrop: 16,
    drift: 5,
    pressure: 80,
    budget: { pipe: 12, relay: 3, battery: 0 },
    par: 11
  }),
  level({
    id: 3,
    name: "Long Haul",
    station: "STN-03 ROSS BARRIER",
    brief: "Dome B is far out. Plain pipe loses too much heat over distance — splice in insulated relays.",
    teaches: "Insulated relays",
    terrain: [".........", ".......D.", ".........", ".R.......", ".........", "......D.."],
    ticks: 7,
    baseAmbient: -34,
    stormDrop: 24,
    drift: 6,
    pressure: 90,
    budget: { pipe: 12, relay: 5, battery: 0 },
    par: 13
  }),
  level({
    id: 4,
    name: "Polar Night",
    station: "STN-04 ELLESMERE DARK",
    brief: "The deep front drops the shelf toward -80°C. Charge phase-change batteries early and let them release in the trough.",
    teaches: "Thermal batteries",
    terrain: [".........", "..D......", ".........", "....R....", ".........", "......D.."],
    ticks: 8,
    baseAmbient: -38,
    stormDrop: 40,
    drift: 6,
    pressure: 100,
    budget: { pipe: 8, relay: 3, battery: 2 },
    par: 9
  }),
  level({
    id: 5,
    name: "Fuel Discipline",
    station: "STN-05 MCMURDO CUT",
    brief: "Boiler fuel is rationed. SURGE keeps domes warm but drains the tank — feather the boiler between fronts.",
    teaches: "Boiler pressure",
    terrain: [".........", "......#..", ".D....#..", "......#..", "....R....", "..#......", "..#....D."],
    ticks: 8,
    baseAmbient: -34,
    stormDrop: 20,
    drift: 6,
    pressure: 38,
    budget: { pipe: 10, relay: 4, battery: 2 },
    par: 11
  }),
  level({
    id: 6,
    name: "Whiteout Station",
    station: "STN-06 POLE OF COLD",
    brief: "Three domes, a fractured ridge, deep fronts and a thin fuel margin. Use every tool on the sled.",
    teaches: "Everything",
    terrain: [".........", ".D....#..", "......#..", "....R....", "..#......", "..#....D.", "D........"],
    ticks: 9,
    baseAmbient: -36,
    stormDrop: 26,
    drift: 7,
    pressure: 96,
    budget: { pipe: 12, relay: 5, battery: 3 },
    par: 15
  })
];

export function getCampaignLevel(id) {
  const lv = CAMPAIGN.find((l) => l.id === Number(id));
  return lv ? JSON.parse(JSON.stringify(lv)) : null;
}

function generateLevel({ seedKey, id, name, station, difficulty }) {
  const rng = mulberry32(hashSeed(seedKey));
  const cols = 9;
  const rows = 7;
  const grid = Array.from({ length: rows }, () => Array(cols).fill("."));
  const rc = 3 + Math.floor(rng() * 3);
  const rr = 2 + Math.floor(rng() * 3);
  grid[rr][rc] = "R";
  const domeCount = difficulty >= 2 ? 3 : 2;
  const domes = [];
  let guard = 0;
  while (domes.length < domeCount && guard++ < 500) {
    const c = Math.floor(rng() * cols);
    const r = Math.floor(rng() * rows);
    const dist = Math.abs(c - rc) + Math.abs(r - rr);
    if (grid[r][c] !== "." || dist < 3 || dist > 6) continue;
    if (domes.some(([dc, dr]) => Math.abs(dc - c) + Math.abs(dr - r) < 3)) continue;
    grid[r][c] = "D";
    domes.push([c, r]);
  }
  const ridgeCount = 2 + Math.floor(rng() * 4) + difficulty;
  for (let i = 0, g2 = 0; i < ridgeCount && g2 < 500; g2++) {
    const c = Math.floor(rng() * cols);
    const r = Math.floor(rng() * rows);
    if (grid[r][c] !== ".") continue;
    if (Math.abs(c - rc) + Math.abs(r - rr) <= 1) continue;
    if (domes.some(([dc, dr]) => Math.abs(dc - c) + Math.abs(dr - r) <= 1)) continue;
    grid[r][c] = "#";
    i++;
  }
  const stormDrop = 16 + difficulty * 4 + Math.floor(rng() * 5);
  return level({
    id,
    name,
    station,
    brief: "Procedural polar shelf. Keep every dome above -40°C through the fronts.",
    teaches: "Procedural",
    terrain: grid.map((row) => row.join("")),
    ticks: 7 + Math.min(2, difficulty),
    baseAmbient: -32 - difficulty,
    stormDrop,
    drift: 5 + difficulty,
    pressure: 80 + domeCount * 6,
    budget: { pipe: 12, relay: 3 + difficulty, battery: 1 + Math.min(2, difficulty) },
    par: 12 + domeCount,
    seedKey
  });
}

export function getDailyLevel(dateKey) {
  const dk = isDateKey(dateKey) ? dateKey : utcDateKey();
  const dayNum = Math.floor(Date.parse(dk + "T00:00:00Z") / 86400000);
  const difficulty = 1 + (dayNum % 3);
  return generateLevel({ seedKey: "subzero-daily-" + dk, id: "daily-" + dk, name: "Daily Blizzard", station: "WX " + dk, difficulty });
}

export function getEndlessLevel(round, seed = "whiteout") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const s = String(seed || "whiteout").slice(0, 40);
  const difficulty = Math.min(4, 1 + Math.floor((r - 1) / 2));
  return generateLevel({ seedKey: "subzero-endless-" + s + "-" + r, id: "endless-" + r, name: "Whiteout " + r, station: "ENDLESS FRONT " + String(r).padStart(2, "0"), difficulty });
}

// ---------------------------------------------------------------- weather
export function frontCenter(level, tick) {
  const span = level.cols + 3;
  return -1.5 + ((tick + 0.5) / level.ticks) * span;
}

export function frontWeight(level, tick, c) {
  const d = Math.abs(c + 0.5 - frontCenter(level, tick));
  return Math.max(0, 1 - d / (level.frontWidth + 0.9));
}

export function ambientAt(level, tick, c) {
  const t = Math.max(0, Math.min(level.ticks - 1, tick));
  const seasonal = level.drift * (t / Math.max(1, level.ticks - 1));
  return Math.max(FLOOR_C, level.baseAmbient - level.stormDrop * frontWeight(level, t, c) - seasonal);
}

// ---------------------------------------------------------------- state
export function createGame(level) {
  const terrain = {};
  for (const [c, r] of level.ridges) terrain[key(c, r)] = "ridge";
  const temps = {};
  for (let r = 0; r < level.rows; r++) for (let c = 0; c < level.cols; c++) temps[key(c, r)] = level.startTemp;
  return {
    level,
    tick: 0,
    status: "running",
    boiler: 2,
    pressure: level.pressure,
    placements: {},
    temps,
    domes: level.domes.map(([c, r], i) => ({ id: "D" + String.fromCharCode(65 + i), c, r, temp: level.startTemp, min: level.startTemp })),
    batteries: {},
    log: [],
    history: [],
    fuelUsed: 0,
    leaked: 0
  };
}

export function cloneGame(g) {
  return JSON.parse(JSON.stringify(g));
}

export function terrainAt(level, c, r) {
  if (c < 0 || r < 0 || c >= level.cols || r >= level.rows) return "void";
  if (level.reactor[0] === c && level.reactor[1] === r) return "reactor";
  if (level.domes.some(([dc, dr]) => dc === c && dr === r)) return "dome";
  if (level.ridges.some(([xc, xr]) => xc === c && xr === r)) return "ridge";
  return "ice";
}

export function pieceCounts(g) {
  const counts = { pipe: 0, relay: 0, battery: 0 };
  for (const k of Object.values(g.placements)) counts[k]++;
  return counts;
}

export function applyAction(g, a) {
  if (!a || typeof a !== "object") return { ok: false, error: "bad_action" };
  if (g.status !== "running") return { ok: false, error: "game_over" };
  const lv = g.level;
  if (a.t === "place") {
    const c = Math.floor(Number(a.c));
    const r = Math.floor(Number(a.r));
    if (!KINDS.includes(a.k)) return { ok: false, error: "bad_kind" };
    if (terrainAt(lv, c, r) !== "ice") return { ok: false, error: "not_buildable" };
    const k = key(c, r);
    const existing = g.placements[k];
    if (existing === a.k) return { ok: true, noop: true };
    const counts = pieceCounts(g);
    if (existing) counts[existing]--;
    if (counts[a.k] >= (lv.budget[a.k] || 0)) return { ok: false, error: "budget" };
    g.placements[k] = a.k;
    if (a.k === "battery" && g.batteries[k] == null) g.batteries[k] = 0;
    if (existing === "battery") delete g.batteries[k];
    return { ok: true };
  }
  if (a.t === "remove") {
    const k = key(Math.floor(Number(a.c)), Math.floor(Number(a.r)));
    if (!g.placements[k]) return { ok: true, noop: true };
    if (g.placements[k] === "battery") delete g.batteries[k];
    delete g.placements[k];
    return { ok: true };
  }
  if (a.t === "boiler") {
    const v = Math.floor(Number(a.v));
    if (![1, 2, 3].includes(v)) return { ok: false, error: "bad_boiler" };
    g.boiler = v;
    return { ok: true };
  }
  if (a.t === "advance") return advance(g);
  return { ok: false, error: "unknown_action" };
}

// Dijkstra over conduits: returns heat loss (in °C) to reach each conduit cell.
export function heatNetwork(g) {
  const lv = g.level;
  const dist = {};
  const [rc, rr] = lv.reactor;
  const pq = [{ c: rc, r: rr, d: 0 }];
  dist[key(rc, rr)] = 0;
  while (pq.length) {
    pq.sort((a, b) => a.d - b.d);
    const cur = pq.shift();
    if (cur.d > dist[key(cur.c, cur.r)]) continue;
    for (const [dx, dy] of DIRS) {
      const nc = cur.c + dx;
      const nr = cur.r + dy;
      const kind = g.placements[key(nc, nr)];
      if (!kind) continue;
      const nd = cur.d + PIECE[kind].loss;
      if (dist[key(nc, nr)] == null || nd < dist[key(nc, nr)]) {
        dist[key(nc, nr)] = nd;
        pq.push({ c: nc, r: nr, d: nd });
      }
    }
  }
  return dist;
}

export function domeSupply(g, dist = heatNetwork(g)) {
  return g.domes.map((dome) => {
    let best = Infinity;
    if (Math.abs(dome.c - g.level.reactor[0]) + Math.abs(dome.r - g.level.reactor[1]) === 1) best = 0;
    for (const [dx, dy] of DIRS) {
      const k = key(dome.c + dx, dome.r + dy);
      if (dist[k] != null && dist[k] < best) best = dist[k];
    }
    return best;
  });
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

export function advance(g) {
  if (g.status !== "running") return { ok: false, error: "game_over" };
  const lv = g.level;
  const tick = g.tick;
  const boiler = BOILER[g.boiler];
  const fueled = g.pressure > 0;
  const source = fueled ? boiler.heat : 0;
  const dist = heatNetwork(g);
  const supply = domeSupply(g, dist);
  const events = [];

  // Fuel: boiler burn plus blizzard leakage from exposed conduits.
  let leak = 0;
  for (const [k, kind] of Object.entries(g.placements)) {
    const c = Number(k.split(",")[0]);
    leak += PIECE[kind].leak * frontWeight(lv, tick, c);
  }
  const burn = fueled ? boiler.fuel : 0;
  g.pressure = Math.max(0, round1(g.pressure - burn - leak));
  g.fuelUsed = round1(g.fuelUsed + burn);
  g.leaked = round1(g.leaked + leak);

  // Batteries charge from delivered heat.
  const batteryOut = {};
  for (const [k, kind] of Object.entries(g.placements)) {
    if (kind !== "battery") continue;
    const d = dist[k];
    const delivered = d == null ? 0 : Math.max(0, source - d);
    const charge = g.batteries[k] || 0;
    const next = Math.min(BATTERY_CAP, charge + delivered * 0.22);
    // Phase-change wax releases stored heat once the shelf around it drops hard.
    const bc = Number(k.split(",")[0]);
    const cold = ambientAt(lv, tick, bc) <= RELEASE_AMBIENT;
    const release = cold ? next * BATTERY_RATE : 0;
    batteryOut[k] = release * 0.9;
    g.batteries[k] = round1(next - release);
  }

  // Shelf temperatures relax toward local ambient, warmed by conduits.
  for (let r = 0; r < lv.rows; r++) {
    for (let c = 0; c < lv.cols; c++) {
      const k = key(c, r);
      const amb = ambientAt(lv, tick, c);
      let target = amb;
      if (lv.reactor[0] === c && lv.reactor[1] === r) target = amb + source * 0.55;
      else if (g.placements[k] && dist[k] != null) target = amb + Math.max(0, source - dist[k]) * 0.5;
      g.temps[k] = round1(g.temps[k] + (target - g.temps[k]) * 0.5);
    }
  }

  // Domes.
  g.domes.forEach((dome, i) => {
    const amb = ambientAt(lv, tick, dome.c);
    const heat = supply[i] === Infinity ? 0 : Math.max(0, source - supply[i]);
    let boost = 0;
    for (const [dx, dy] of DIRS) {
      const k = key(dome.c + dx, dome.r + dy);
      if (batteryOut[k]) boost += batteryOut[k];
    }
    let t = dome.temp;
    t += (amb - t) * lv.domeCool;
    t += heat * lv.domeHeat;
    t += boost;
    if (!fueled) t -= BROWNOUT_DROP;
    dome.temp = round1(Math.max(FLOOR_C, Math.min(12, t)));
    dome.min = Math.min(dome.min, dome.temp);
    dome.supply = supply[i] === Infinity ? null : round1(supply[i]);
    dome.heat = round1(heat + boost);
    g.temps[key(dome.c, dome.r)] = dome.temp;
    if (dome.temp <= FREEZE_C) events.push({ type: "freeze", dome: dome.id });
  });

  g.history.push({
    tick,
    boiler: g.boiler,
    pressure: g.pressure,
    domes: g.domes.map((d) => d.temp),
    leak: round1(leak)
  });
  g.tick = tick + 1;
  if (events.length) {
    g.status = "lost";
    g.log.push("Front " + g.tick + ": " + events.map((e) => e.dome).join(", ") + " froze at or below -40°C.");
  } else if (g.tick >= lv.ticks) {
    g.status = "won";
    g.log.push("Station held through " + lv.ticks + " fronts.");
  }
  return { ok: true, events };
}

export function replay(level, actions) {
  const g = createGame(level);
  if (!Array.isArray(actions) || actions.length > 600) return { error: "bad_actions" };
  for (const a of actions) {
    const res = applyAction(g, a);
    if (!res.ok) return { error: res.error || "illegal_action", game: g };
  }
  return { game: g };
}

export function scoreGame(g) {
  const coldest = Math.min(...g.domes.map((d) => d.min));
  const margin = Math.min(...g.domes.map((d) => d.temp)) - FREEZE_C;
  const won = g.status === "won";
  const pieces = Object.keys(g.placements).length;
  let stars = 0;
  if (won) {
    stars = 1;
    if (coldest > FREEZE_C + 6) stars = 2;
    if (coldest > FREEZE_C + 6 && g.pressure >= g.level.pressure * 0.2 && pieces <= g.level.par + 3) stars = 3;
  }
  const score = won
    ? Math.round(1000 + margin * 40 + g.pressure * 6 + Math.max(0, g.level.par + 4 - pieces) * 25)
    : Math.round(Math.max(0, g.tick) * 60 + Math.max(0, coldest - FLOOR_C) * 4);
  return { won, stars, score, coldest: round1(coldest), margin: round1(margin), pieces, pressure: g.pressure };
}

export function shareCard(g, dateKey) {
  const s = scoreGame(g);
  const rows = g.domes.map((d) => {
    const cells = g.history.map((h, i) => {
      const t = h.domes[g.domes.indexOf(d)];
      return t <= FREEZE_C ? "🟦" : t <= FREEZE_C + 8 ? "❄️" : "🟧";
    });
    return d.id + " " + cells.join("");
  });
  return [
    "SubZero Daily Blizzard " + dateKey,
    (s.won ? "HELD" : "FROZEN") + " · " + "★".repeat(s.stars) + "☆".repeat(3 - s.stars) + " · " + s.score,
    ...rows,
    "Coldest dome " + s.coldest + "°C · fuel left " + Math.round(g.pressure)
  ].join("\n");
}
