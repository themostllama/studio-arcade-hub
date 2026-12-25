// PyroShift isomorphic wildfire engine (pure ESM, no dependencies).
// Runs on the server (authoritative) and in the browser (static PublishKit build).

export const COLS = 30;
export const ROWS = 18;

export const TERRAIN = {
  PINE: "pine",
  BRUSH: "brush",
  RIDGE: "ridge",
  RIVER: "river",
  TOWN: "town"
};

// fuel: burn ticks a cell holds; spread: base ignition chance; heat: flame intensity
export const FUEL_PROPS = {
  pine: { fuel: 14, spread: 0.085, heat: 1.0, forest: true },
  brush: { fuel: 9, spread: 0.11, heat: 0.62, forest: true },
  ridge: { fuel: 7, spread: 0.035, heat: 0.42, forest: true },
  river: { fuel: 0, spread: 0, heat: 0, forest: false },
  town: { fuel: 10, spread: 0.1, heat: 0.8, forest: false }
};

export const TOOLS = {
  dozer: { cost: 1, label: "Dozer Firebreak" },
  retardant: { cost: 3, label: "Airtanker Retardant" },
  backburn: { cost: 2, label: "Controlled Backburn" }
};

export const CP_MAX = 10;
export const CP_REGEN_TICKS = 2;
export const RETARDANT_TICKS = 16;
export const JUMP_INTENSITY = 0.72; // crown fire can spot across a single firebreak

export const DIRS = [
  { dx: 1, dy: 0, name: "E" },
  { dx: 1, dy: 1, name: "SE" },
  { dx: 0, dy: 1, name: "S" },
  { dx: -1, dy: 1, name: "SW" },
  { dx: -1, dy: 0, name: "W" },
  { dx: -1, dy: -1, name: "NW" },
  { dx: 0, dy: -1, name: "N" },
  { dx: 1, dy: -1, name: "NE" }
];

// Deterministic PRNG + hashing come from ForgeKit core (vendored copy in src/core.mjs).
import { hashString, mulberry32, dailySeed, stateChecksum, formatShareCard } from "./core.mjs";
export { hashString, mulberry32, dailySeed, stateChecksum };

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

const CHAR_TERRAIN = { p: "pine", b: "brush", r: "ridge", "~": "river", t: "town" };

// Handcrafted sectors. Rows are 30 chars. '*' marks an ignition (terrain underneath from igniteOn).
export const SECTORS = [
  {
    id: "ridge-pass",
    name: "Ridge Pass",
    codename: "SECTOR 01",
    brief: "A west wind drives brush fire up the pass toward the saddle town. Cut the pass before it crests.",
    igniteOn: "brush",
    rows: [
      "rrrrrrrrrrbbbbbbbbbbbbbbbbbbbb",
      "rrrrrrrrbbbbbbbbbpppppppbbbbbb",
      "rrrbbbbbbbbbbbbbpppppppppbbbbb",
      "bbbbbbbbbbbbbbbppppppppppbbbbb",
      "bbbbbbbbbbbbbbbppppppppttpbbbb",
      "bbbbb*bbbbbbbbbpppppppttttppbb",
      "bbbbbbbbbbbbbbbbpppppppttpppbb",
      "bbbbbbbbbbbbbbbbbppppppppppbbb",
      "bbbbbbbbbbbbbbbbbbbpppppppbbbb",
      "rrrbbbbbbbbbbbbbbbbbbpppppbbbb",
      "rrrrrbbbbbbbbbbbbbbbbbbbbbbbbb",
      "rrrrrrrbbbbbbbbbbbbbbbbbbbbbbb",
      "rrrrrrrrrbbbbbbbbb~~~~~~~~~~bb",
      "rrrrrrrrrrrbbbbbbb~~~~~~~~~~bb",
      "rrrrrrrrrrrrrbbbbbbbbbbbbbbbbb",
      "rrrrrrrrrrrrrrbbbbbbbbbppbbbbb",
      "rrrrrrrrrrrrrrrrbbbbbpppppbbbb",
      "rrrrrrrrrrrrrrrrrbbbbbpppbbbbb"
    ],
    wind: [
      { at: 0, deg: 0, speed: 0.55 },
      { at: 26, deg: 45, speed: 0.7 },
      { at: 52, deg: 10, speed: 0.6 },
      { at: 80, deg: 330, speed: 0.5 }
    ]
  },
  {
    id: "twin-creeks",
    name: "Twin Creeks",
    codename: "SECTOR 02",
    brief: "Two creeks split the valley. Hold the fire west of the forks; the mill town sits between them.",
    igniteOn: "pine",
    rows: [
      "pppppppbbbbbb~~bbbbbbbbbbbbbbb",
      "ppppppppbbbbb~~bbbbbpppppbbbbb",
      "pppppppppbbbb~~bbbbbppppppbbbb",
      "pppp*ppppbbbbb~~bbbbbppppbbbbb",
      "pppppppppbbbbb~~bbbbbbbbbbbbbb",
      "ppppppppbbbbbb~~bbbbbbbbbb~~bb",
      "pppppppbbbbbbb~~~bbbbbbbbb~~bb",
      "pppppbbbbbbbbbb~~bbbbbbbb~~bbb",
      "bbbbbbbbbbbbbbb~~bbbbbtttt~~bb",
      "bbbbbbbbbbbbbbbb~~bbbbtttt~bbb",
      "bbbbbbbbbbbbbbbb~~bbbbbtt~~bbb",
      "bbbbbbpppppbbbbbb~~bbbbbb~~bbb",
      "bbbbbpppppppbbbbb~~bbbbbb~~bbb",
      "bbbbbpppppppbbbbbb~~bbbbb~~bbb",
      "bbbbbbpppppbbbbbbb~~bbbb~~bbbb",
      "rrbbbbbbbbbbbbbbbbb~~bb~~bbbbb",
      "rrrbbbbbbbbbbbbbbbbb~~~~bbbbbb",
      "rrrrbbbbbbbbbbbbbbbbbbbbbbbbbb"
    ],
    wind: [
      { at: 0, deg: 20, speed: 0.5 },
      { at: 22, deg: 70, speed: 0.65 },
      { at: 48, deg: 0, speed: 0.75 },
      { at: 76, deg: 315, speed: 0.45 }
    ]
  },
  {
    id: "canyon-gust",
    name: "Canyon Gust",
    codename: "SECTOR 03",
    brief: "Gusts funnel down the canyon and reverse without warning. The rim town is exposed on the north wall.",
    igniteOn: "brush",
    rows: [
      "rrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
      "rrrbbbbbbbbbbbbbbbbbbbbbtttrrr",
      "rrbbbbbbbbbbbbbbbbbbbbbtttttrr",
      "rbbbbbbbbbbbbbbbbbbbbbbbtttrrr",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbrrrr",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbrrrr",
      "bbbbbbbb*bbbbbbbbbbbbbbbbbrrrr",
      "bbbbbbbbbbbbbbbbbbbbbbbbbrrrrr",
      "rrbbbbbbbbbbbbbbbbbbbbbbrrrrrr",
      "rrrbbbbbbbbbbbbbbbbbbbbrrrrrrr",
      "rrrrbbbbbbbbbbbbbbbbbbrrrrrrrr",
      "rrrrrbbbbbbbbbbbbbbbbbrrrrrrrr",
      "rrrrrrbbbbbbbbbbbbbbbrrrrrrrrr",
      "rrrrrrrbbbbbbbbbbbbbrrrrrrrrrr",
      "rrrrrrrrbbbbbbbbbbbrrrrrrrrrrr",
      "rrrrrrrrrbbbbbbbbbrrrrrrrrrrrr",
      "rrrrrrrrrrbbbbbbbrrrrrrrrrrrrr",
      "rrrrrrrrrrrbbbbbrrrrrrrrrrrrrr"
    ],
    wind: [
      { at: 0, deg: 300, speed: 0.8 },
      { at: 16, deg: 340, speed: 0.9 },
      { at: 34, deg: 200, speed: 0.6 },
      { at: 50, deg: 20, speed: 0.85 },
      { at: 70, deg: 300, speed: 0.7 }
    ]
  },
  {
    id: "timber-camp",
    name: "Timber Camp",
    codename: "SECTOR 04",
    brief: "Dense pine surrounds the logging camp on three sides. A backburn along the camp road buys time.",
    igniteOn: "pine",
    rows: [
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppbbbbbbbpppppppppp",
      "pppppppppppbbttttttbbppppppppp",
      "ppppppppppbbttttttttbbpppppppp",
      "ppppppppppbbttttttttbbpppppppp",
      "pppppppppppbbttttttbbppppppppp",
      "pppppppppppppbbbbbbbpppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "pppppppppppppppppppppppppppppp",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    ],
    ignitions: [[3, 2], [26, 15]],
    wind: [
      { at: 0, deg: 90, speed: 0.45 },
      { at: 24, deg: 60, speed: 0.6 },
      { at: 46, deg: 120, speed: 0.55 },
      { at: 70, deg: 90, speed: 0.7 }
    ]
  },
  {
    id: "lake-narrows",
    name: "Lake Narrows",
    codename: "SECTOR 05",
    brief: "The lake pins the fire into a narrow neck. Anchor your line on the shore and the ridge.",
    igniteOn: "brush",
    rows: [
      "bbbbbbbbbbbbbbb~~~~~~~~~~~~~bb",
      "bbbbbbbbbbbbbb~~~~~~~~~~~~~~~b",
      "bbbb*bbbbbbbb~~~~~~~~~~~~~~~~~",
      "bbbbbbbbbbbb~~~~~~~~~~~~~~~~~~",
      "bbbbbbbbbbb~~~~~~~~~~~~~~~~~~~",
      "bbbbbbbbbb~~~~~~~~~~~~~~~~~~~~",
      "bbbbbbbbbb~~~~~~~~~~~~~~~~~~~~",
      "rrbbbbbbbbb~~~~~~~~~~~~~~~~~~~",
      "rrrrbbbbbbbb~~~~~~~~~~~~~~~bbb",
      "rrrrrbbbbbbbbb~~~~~~~~~~~bbbbb",
      "rrrrrrbbbbbbbbbbbbbbbbbbbbbbbb",
      "rrrrrrrbbbbbbbbbbbbbbbbbbttbbb",
      "rrrrrrrrbbbbbbbbbbbbbbbbttttbb",
      "rrrrrrrrrbbbbbpppppbbbbbbttbbb",
      "rrrrrrrrrrbbbbpppppppbbbbbbbbb",
      "rrrrrrrrrrrbbbpppppppbbbbbbbbb",
      "rrrrrrrrrrrrbbbpppppbbbbbbbbbb",
      "rrrrrrrrrrrrrbbbbbbbbbbbbbbbbb"
    ],
    wind: [
      { at: 0, deg: 110, speed: 0.6 },
      { at: 20, deg: 135, speed: 0.7 },
      { at: 44, deg: 90, speed: 0.5 },
      { at: 68, deg: 45, speed: 0.65 }
    ]
  },
  {
    id: "dry-lightning-divide",
    name: "Dry Lightning Divide",
    codename: "SECTOR 06",
    brief: "Three strikes on the divide, two towns downslope, and a wind that swings east to south.",
    igniteOn: "pine",
    rows: [
      "rrrrrrrrrrrrrrrrrrrrrrrrrrrrrr",
      "rrrrrrpppppprrrrrrrpppppprrrrr",
      "rrrrrpppppppprrrrrpppppppprrrr",
      "rrrrpppppppppprrppppppppppprrr",
      "rrrppppppppppppppppppppppppprr",
      "rrppppppppppppppppppppppppppbb",
      "rppppppppppppppppppppppppbbbbb",
      "bpppppppppppppppppppppppbbbbbb",
      "bbbpppppppppppppppppppbbbbbbbb",
      "bbbbbbpppppppppppppbbbbbbbbbbb",
      "bbbbbbbbbpppppppbbbbbbbbbbbbbb",
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "bbtttbbbbbbbbbbbbbbbbbbbbbbbbb",
      "btttttbbbbbbbbbbbbbbbbbbtttbbb",
      "bbtttbbbbbbbbbbbbbbbbbbtttttbb",
      "bbbbbbbbbbbbbbbbbbbbbbbbtttbbb",
      "bbbbbbbbbbbbb~~~~~bbbbbbbbbbbb",
      "bbbbbbbbbbbb~~~~~~~bbbbbbbbbbb"
    ],
    ignitions: [[6, 3], [22, 3], [14, 6]],
    wind: [
      { at: 0, deg: 90, speed: 0.5 },
      { at: 18, deg: 110, speed: 0.7 },
      { at: 40, deg: 70, speed: 0.6 },
      { at: 64, deg: 90, speed: 0.8 }
    ]
  }
];

function idx(x, y) {
  return y * COLS + x;
}
export function inBounds(x, y) {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < COLS && y < ROWS;
}

function elevationField(terrain, rng) {
  const elev = new Array(COLS * ROWS).fill(0);
  const phase = rng() * Math.PI * 2;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const t = terrain[idx(x, y)];
      let base = 3;
      if (t === "ridge") base = 6.2;
      else if (t === "pine") base = 4.2;
      else if (t === "brush") base = 2.6;
      else if (t === "town") base = 2.2;
      else if (t === "river") base = 0.6;
      const wave = Math.sin(x * 0.33 + phase) * 0.7 + Math.cos(y * 0.41 - phase) * 0.6 + Math.sin((x + y) * 0.19) * 0.4;
      elev[idx(x, y)] = base + wave;
    }
  }
  // smooth once
  const out = elev.slice();
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (inBounds(nx, ny)) { s += elev[idx(nx, ny)]; n++; }
      }
      out[idx(x, y)] = Math.round((s / n) * 10) / 10;
    }
  }
  return out;
}

function windFromSchedule(schedule, tick) {
  let cur = schedule[0];
  let next = null;
  for (let i = 0; i < schedule.length; i++) {
    if (schedule[i].at <= tick) cur = schedule[i];
    else { next = schedule[i]; break; }
  }
  return { cur, next };
}

function windVector(w) {
  const rad = (w.deg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad), speed: w.speed };
}

function makeCells(terrain) {
  return terrain.map((t) => ({
    t,
    fuel: FUEL_PROPS[t].fuel,
    fire: 0, // 0 none, 1 burning, 2 burned
    inten: 0,
    brk: 0,
    ret: 0,
    bb: 0
  }));
}

function ignite(cell, backburn = false) {
  cell.fire = 1;
  cell.inten = backburn ? 0.42 : Math.min(1, 0.55 + FUEL_PROPS[cell.t].heat * 0.3);
  cell.bb = backburn ? 1 : 0;
}

function buildFromTerrain(terrain, ignitions, wind, seed, meta) {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const cells = makeCells(terrain);
  for (const [x, y] of ignitions) {
    const c = cells[idx(x, y)];
    if (c.t !== "river") ignite(c, false);
  }
  const elev = elevationField(terrain, rng);
  const game = {
    ...meta,
    seed,
    cols: COLS,
    rows: ROWS,
    tick: 0,
    rngState: seed >>> 0,
    cells,
    elev,
    windSchedule: wind,
    cp: 8,
    cpMax: CP_MAX,
    paused: false,
    status: "active",
    stars: 0,
    score: 0,
    actions: 0,
    strikes: 0,
    initialForest: 0,
    initialTowns: 0,
    log: []
  };
  const s = summarize(game);
  game.initialForest = s.forestTotal;
  game.initialTowns = s.townsTotal;
  return game;
}

function parseSector(sector) {
  const terrain = [];
  const ignitions = [];
  sector.rows.forEach((row, y) => {
    if (row.length !== COLS) throw new Error("BAD_MAP_ROW " + sector.id + " " + y);
    for (let x = 0; x < COLS; x++) {
      const ch = row[x];
      if (ch === "*") {
        terrain.push(sector.igniteOn || "brush");
        ignitions.push([x, y]);
      } else {
        const t = CHAR_TERRAIN[ch];
        if (!t) throw new Error("BAD_MAP_CHAR " + ch);
        terrain.push(t);
      }
    }
  });
  return { terrain, ignitions: sector.ignitions ? sector.ignitions : ignitions };
}

export function createCampaignGame(sectorId) {
  const sector = SECTORS.find((s) => s.id === sectorId) || SECTORS[0];
  const { terrain, ignitions } = parseSector(sector);
  const seed = hashString("pyroshift:" + sector.id);
  return buildFromTerrain(terrain, ignitions, sector.wind.map((w) => ({ ...w })), seed, {
    mode: "campaign",
    sectorId: sector.id,
    sectorName: sector.name,
    brief: sector.brief,
    dateKey: null
  });
}

function proceduralTerrain(rng, opts = {}) {
  const terrain = new Array(COLS * ROWS);
  const a = rng() * 10, b = rng() * 10;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const n = Math.sin(x * 0.28 + a) + Math.cos(y * 0.33 + b) + Math.sin((x - y) * 0.17 + a * 0.5);
      let t = "brush";
      if (n > 0.9) t = "pine";
      else if (n < -1.1) t = "ridge";
      if (rng() < 0.06) t = t === "pine" ? "brush" : "pine";
      terrain[idx(x, y)] = t;
    }
  }
  // river: meandering vertical or horizontal band
  const vertical = rng() < 0.6;
  if (vertical) {
    let rx = 8 + Math.floor(rng() * 14);
    for (let y = 0; y < ROWS; y++) {
      terrain[idx(rx, y)] = "river";
      if (rx + 1 < COLS && rng() < 0.5) terrain[idx(rx + 1, y)] = "river";
      rx += rng() < 0.35 ? 1 : rng() < 0.5 ? -1 : 0;
      rx = Math.max(4, Math.min(COLS - 5, rx));
    }
  } else {
    let ry = 5 + Math.floor(rng() * 8);
    for (let x = 0; x < COLS; x++) {
      terrain[idx(x, ry)] = "river";
      ry += rng() < 0.3 ? 1 : rng() < 0.45 ? -1 : 0;
      ry = Math.max(3, Math.min(ROWS - 4, ry));
    }
  }
  // towns: 2 clusters of 2x2 on non-river
  const towns = [];
  let guard = 0;
  while (towns.length < (opts.towns || 2) && guard++ < 200) {
    const tx = 2 + Math.floor(rng() * (COLS - 5));
    const ty = 2 + Math.floor(rng() * (ROWS - 5));
    let ok = true;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) if (terrain[idx(tx + dx, ty + dy)] === "river") ok = false;
    for (const [ox, oy] of towns) if (Math.abs(ox - tx) + Math.abs(oy - ty) < 8) ok = false;
    if (!ok) continue;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) terrain[idx(tx + dx, ty + dy)] = "town";
    towns.push([tx, ty]);
  }
  return { terrain, towns };
}

function proceduralWind(rng, length = 6) {
  const wind = [];
  let deg = Math.floor(rng() * 8) * 45;
  let at = 0;
  for (let i = 0; i < length; i++) {
    if (i > 0) at += 14 + Math.floor(rng() * 10);
    wind.push({ at, deg, speed: Math.round((0.4 + rng() * 0.5) * 100) / 100 });
    deg = (deg + (rng() < 0.5 ? -1 : 1) * (45 + Math.floor(rng() * 2) * 45) + 360) % 360;
  }
  return wind;
}

function pickIgnition(terrain, rng, avoid, minDist) {
  for (let tries = 0; tries < 300; tries++) {
    const x = 4 + Math.floor(rng() * (COLS - 8));
    const y = 3 + Math.floor(rng() * (ROWS - 6));
    const t = terrain[idx(x, y)];
    if (t === "river" || t === "town" || t === "ridge") continue;
    let open = 0;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (inBounds(nx, ny) && terrain[idx(nx, ny)] !== "river" && terrain[idx(nx, ny)] !== "ridge") open++;
    }
    if (open < 6) continue;
    if (avoid.some(([ax, ay]) => Math.abs(ax - x) + Math.abs(ay - y) < minDist)) continue;
    return [x, y];
  }
  return [1, 1];
}

export function createDailyGame(dateKey) {
  const key = /^\d{4}-\d{2}-\d{2}$/.test(dateKey || "") ? dateKey : utcDateKey();
  const seed = dailySeed(key, "pyroshift-daily").seed;
  const rng = mulberry32(seed);
  const { terrain, towns } = proceduralTerrain(rng, { towns: 2 });
  const ign = pickIgnition(terrain, rng, towns.map(([x, y]) => [x + 0.5, y + 0.5]), 12);
  const wind = proceduralWind(rng, 5);
  return buildFromTerrain(terrain, [ign], wind, seed, {
    mode: "daily",
    sectorId: "daily-" + key,
    sectorName: "Daily Fireline " + key,
    brief: "One fireline for everyone today. Same map, same wind schedule, UTC-seeded.",
    dateKey: key
  });
}

export function createEndlessGame(seedText) {
  const seed = hashString("pyroshift-endless:" + String(seedText || "season"));
  const rng = mulberry32(seed);
  const { terrain, towns } = proceduralTerrain(rng, { towns: 3 });
  const ign = pickIgnition(terrain, rng, towns, 8);
  const wind = proceduralWind(rng, 14);
  const g = buildFromTerrain(terrain, [ign], wind, seed, {
    mode: "endless",
    sectorId: "endless",
    sectorName: "Endless Fire Season",
    brief: "Dry lightning keeps striking. Hold the towns as long as the season lasts.",
    dateKey: null,
    seedText: String(seedText || "season")
  });
  g.nextStrike = 20;
  return g;
}

export function cloneGame(game) {
  return JSON.parse(JSON.stringify(game));
}

// Deterministic per-tick RNG derived from seed, tick and salt.
function tickRandom(game, salt) {
  const r = mulberry32((game.seed ^ Math.imul(game.tick + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)) >>> 0);
  return r();
}

export function currentWind(game) {
  const { cur, next } = windFromSchedule(game.windSchedule, game.tick);
  return {
    deg: cur.deg,
    speed: cur.speed,
    next: next ? { deg: next.deg, speed: next.speed, inTicks: next.at - game.tick } : null
  };
}

function compassName(deg) {
  const names = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  return names[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
export { compassName };

export function summarize(game) {
  let burning = 0, forestTotal = 0, forestSaved = 0, townsTotal = 0, townsSaved = 0, townsBurned = 0, burned = 0;
  for (const c of game.cells) {
    if (c.fire === 1) burning++;
    if (c.fire === 2) burned++;
    const fp = FUEL_PROPS[c.t];
    if (fp.forest) {
      forestTotal++;
      if (c.fire === 0 && !c.brk) forestSaved++;
    }
    if (c.t === "town") {
      townsTotal++;
      if (c.fire !== 2 && !(c.fire === 1)) townsSaved++;
      if (c.fire === 2 || c.fire === 1) townsBurned++;
    }
  }
  // firebreaks carved into forest count as lost acres
  let breaks = 0;
  for (const c of game.cells) if (c.brk && FUEL_PROPS[c.t].forest && c.fire === 0) breaks++;
  return {
    burning,
    burned,
    forestTotal,
    forestSaved,
    forestPct: forestTotal ? Math.round((forestSaved / forestTotal) * 100) : 100,
    townsTotal,
    townsSaved,
    townsBurned,
    breaks
  };
}

export function computeStars(game) {
  const s = summarize(game);
  if (game.mode === "endless") {
    if (s.townsSaved === s.townsTotal && game.tick >= 90) return 3;
    if (s.townsSaved >= Math.ceil(s.townsTotal * 0.5)) return 2;
    return 1;
  }
  if (game.status !== "contained") return 0;
  const townsOk = s.townsSaved === s.townsTotal;
  if (townsOk && s.forestPct >= 62) return 3;
  if (s.townsSaved >= Math.ceil(s.townsTotal * 0.5) && s.forestPct >= 40) return 2;
  return 1;
}

export function computeScore(game) {
  const s = summarize(game);
  if (game.mode === "endless") {
    return game.tick * 20 + s.townsSaved * 300 + s.forestSaved * 4 + game.strikes * 50;
  }
  const starBonus = game.stars * 250;
  return Math.max(0, s.forestSaved * 6 + s.townsSaved * 220 + starBonus - game.tick * 2 - s.breaks * 2);
}

function finishIfDone(game) {
  const s = summarize(game);
  if (game.mode === "endless") {
    if (s.townsSaved === 0 && game.status === "active") {
      game.status = "lost";
      game.stars = computeStars(game);
      game.score = computeScore(game);
    }
    return;
  }
  if (s.burning === 0 && game.status === "active") {
    game.status = "contained";
    game.stars = computeStars(game);
    game.score = computeScore(game);
  }
}

function spreadStep(game) {
  const cells = game.cells;
  const w = currentWind(game);
  const wv = windVector(w);
  const ignitions = []; // [index, backburnFlag, salt]
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const i = idx(x, y);
      const src = cells[i];
      if (src.fire !== 1) continue;
      for (let d = 0; d < 8; d++) {
        const dir = DIRS[d];
        const nx = x + dir.dx, ny = y + dir.dy;
        if (!inBounds(nx, ny)) continue;
        const j = idx(nx, ny);
        const dst = cells[j];
        if (dst.fire !== 0) continue;
        if (dst.t === "river") continue;
        const diag = dir.dx !== 0 && dir.dy !== 0;
        const len = diag ? Math.SQRT2 : 1;
        const align = ((dir.dx / len) * wv.x + (dir.dy / len) * wv.y); // -1..1
        let p = FUEL_PROPS[dst.t].spread * (0.45 + 0.55 * src.inten);
        // wind bias: downwind boosted, upwind suppressed
        const windMul = align >= 0
          ? 1 + align * wv.speed * 1.9
          : Math.max(0.12, 1 + align * wv.speed * 0.95);
        p *= windMul;
        if (diag) p *= 0.72;
        // slope: fire runs uphill faster
        const slope = game.elev[j] - game.elev[i];
        p *= Math.max(0.55, Math.min(1.6, 1 + slope * 0.12));
        if (src.bb) p *= 0.6;
        if (dst.ret > 0) p *= 0.18;
        if (dst.brk) {
          // firebreak blocks low/medium flame; crown fire may spot across when driven by wind
          if (src.inten >= JUMP_INTENSITY && align > 0.3 && !diag) {
            const jx = nx + dir.dx, jy = ny + dir.dy;
            if (inBounds(jx, jy)) {
              const k = idx(jx, jy);
              const beyond = cells[k];
              if (beyond.fire === 0 && beyond.t !== "river" && !beyond.brk) {
                let pj = 0.05 * wv.speed * align * (beyond.ret > 0 ? 0.2 : 1) * FUEL_PROPS[beyond.t].spread * 2;
                if (tickRandom(game, i * 8 + d + 1000) < pj) ignitions.push([k, src.bb]);
              }
            }
          }
          continue;
        }
        if (tickRandom(game, i * 8 + d) < p) ignitions.push([j, src.bb]);
      }
    }
  }
  for (const [j, bb] of ignitions) {
    const c = cells[j];
    if (c.fire === 0 && c.t !== "river") ignite(c, !!bb);
  }
  // burn down
  for (const c of cells) {
    if (c.fire !== 1) continue;
    const slow = c.ret > 0 ? 0.5 : 1;
    c.fuel -= slow;
    const fp = FUEL_PROPS[c.t];
    const base = Math.min(1, 0.35 + fp.heat * 0.55 + (c.bb ? -0.15 : 0.1));
    c.inten = Math.max(0.2, Math.min(1, base * (c.ret > 0 ? 0.6 : 1)));
    if (c.fuel <= 0) {
      c.fire = 2;
      c.inten = 0;
      c.fuel = 0;
    }
  }
  for (const c of cells) if (c.ret > 0) c.ret--;
}

function maybeLightning(game) {
  if (game.mode !== "endless") return;
  if (game.tick < game.nextStrike) return;
  const rng = mulberry32((game.seed ^ Math.imul(game.tick + 7, 0x27d4eb2d)) >>> 0);
  const candidates = [];
  for (let i = 0; i < game.cells.length; i++) {
    const c = game.cells[i];
    if (c.fire === 0 && !c.brk && c.t !== "river" && c.t !== "town") candidates.push(i);
  }
  if (candidates.length) {
    const k = candidates[Math.floor(rng() * candidates.length)];
    ignite(game.cells[k], false);
    game.strikes++;
    game.log.push({ tick: game.tick, text: "DRY LIGHTNING STRIKE" });
  }
  game.nextStrike = game.tick + Math.max(9, 20 - Math.floor(game.tick / 30) * 2);
}

export function stepGame(game, steps = 1) {
  const n = Math.max(1, Math.min(20, Math.floor(steps)));
  for (let s = 0; s < n; s++) {
    if (game.status !== "active") break;
    if (game.paused) break;
    game.tick++;
    spreadStep(game);
    maybeLightning(game);
    if (game.tick % CP_REGEN_TICKS === 0 && game.cp < game.cpMax) game.cp++;
    finishIfDone(game);
  }
  return game;
}

export function setPaused(game, paused) {
  if (game.status !== "active") return { ok: false, error: "GAME_OVER" };
  game.paused = !!paused;
  return { ok: true };
}

function stripCells(x, y, dir) {
  const d = DIRS[((dir % 8) + 8) % 8];
  return [
    [x - d.dx, y - d.dy],
    [x, y],
    [x + d.dx, y + d.dy]
  ];
}
export { stripCells };

export function applyTool(game, tool, x, y, dir = 0) {
  if (game.status !== "active") return { ok: false, error: "GAME_OVER" };
  if (!TOOLS[tool]) return { ok: false, error: "UNKNOWN_TOOL" };
  if (!inBounds(x, y)) return { ok: false, error: "OUT_OF_BOUNDS" };
  const cost = TOOLS[tool].cost;
  if (game.cp < cost) return { ok: false, error: "NOT_ENOUGH_CP" };
  const cells = game.cells;
  const c = cells[idx(x, y)];
  let changed = 0;

  if (tool === "dozer") {
    if (c.t === "river") return { ok: false, error: "CANNOT_DOZE_RIVER" };
    if (c.t === "town") return { ok: false, error: "CANNOT_DOZE_TOWN" };
    if (c.fire === 1) return { ok: false, error: "CELL_BURNING" };
    if (c.fire === 2) return { ok: false, error: "CELL_BURNED" };
    if (c.brk) return { ok: false, error: "ALREADY_FIREBREAK" };
    c.brk = 1;
    c.fuel = 0;
    changed = 1;
  } else if (tool === "retardant") {
    if (!Number.isInteger(dir) || dir < 0 || dir > 7) return { ok: false, error: "BAD_DIRECTION" };
    for (const [sx, sy] of stripCells(x, y, dir)) {
      if (!inBounds(sx, sy)) continue;
      const s = cells[idx(sx, sy)];
      if (s.t === "river") continue;
      s.ret = RETARDANT_TICKS;
      if (s.fire === 1) s.inten = Math.max(0.2, s.inten * 0.55);
      changed++;
    }
    if (!changed) return { ok: false, error: "NO_TARGET" };
  } else if (tool === "backburn") {
    if (c.t === "river") return { ok: false, error: "CANNOT_BURN_RIVER" };
    if (c.brk) return { ok: false, error: "CELL_IS_FIREBREAK" };
    if (c.fire !== 0) return { ok: false, error: "CELL_NOT_FUEL" };
    ignite(c, true);
    changed = 1;
  }
  game.cp -= cost;
  game.actions++;
  game.log.push({ tick: game.tick, text: TOOLS[tool].label.toUpperCase() + " @ " + x + "," + y });
  if (game.log.length > 40) game.log.shift();
  return { ok: true, changed };
}

export function buildShareCard(game) {
  const s = summarize(game);
  const stars = "★".repeat(game.stars) + "☆".repeat(Math.max(0, 3 - game.stars));
  const label = game.mode === "daily" ? "Daily Fireline " + game.dateKey : game.sectorName;
  const blocks = Math.round(s.forestPct / 10);
  const bar = "▰".repeat(blocks) + "▱".repeat(10 - blocks);
  const outcome = game.status === "contained" ? "CONTAINED" : game.status === "lost" ? "OVERRUN" : "ACTIVE";
  const head = formatShareCard({
    title: "PYROSHIFT",
    dateStr: game.mode === "daily" ? game.dateKey : "",
    mode: game.mode === "daily" ? "DAILY FIRELINE" : label.toUpperCase(),
    score: game.score,
    stars: game.stars,
    streak: game.streak || 0
  });
  return [
    head,
    outcome,
    "Towns saved " + s.townsSaved + "/" + s.townsTotal,
    "Forest standing " + bar + " " + s.forestPct + "%",
    "Ticks " + game.tick + " · Orders " + game.actions
  ].join("\n");
}

// Client-safe view (full state is fine; no hidden info in this game)
export function publicGame(game) {
  if (!game) return null;
  const s = summarize(game);
  return {
    ...game,
    wind: currentWind(game),
    stats: s,
    shareCard: game.status !== "active" ? buildShareCard(game) : null
  };
}
