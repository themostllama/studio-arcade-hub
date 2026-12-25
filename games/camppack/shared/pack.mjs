// CampPack core — isomorphic polyomino backpack-packing engine (zero dependencies).
// Grid convention: row 0 is the TOP of the pack = the LID / opening. Row h-1 is the BASE.
import { mulberry32, dailySeed, hashString, formatShareCard } from "./core.mjs";

export const GEAR = {
  tent:    { name: "Tent",           short: "TENT",   cells: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]], grams: 1450, color: "#6b8f71", heavy: true },
  bag:     { name: "Sleeping Bag",   short: "BAG",    cells: [[0, 0], [1, 0], [0, 1], [1, 1]],                 grams: 850,  color: "#b9a77a" },
  power:   { name: "Power Station",  short: "POWER",  cells: [[0, 0], [1, 0], [0, 1], [1, 1]],                 grams: 1800, color: "#4a5546", heavy: true },
  stove:   { name: "Stove",          short: "STOVE",  cells: [[0, 0], [1, 0]],                                 grams: 310,  color: "#a8653a" },
  lamp:    { name: "Headlamp",       short: "LAMP",   cells: [[0, 0]],                                         grams: 90,   color: "#ff6a00", essential: true },
  aid:     { name: "First Aid",      short: "AID",    cells: [[0, 0], [1, 0]],                                 grams: 180,  color: "#e9dfc6", essential: true },
  shell:   { name: "Rain Shell",     short: "SHELL",  cells: [[0, 0], [1, 0], [0, 1]],                         grams: 240,  color: "#7f9aa3", essential: true },
  filter:  { name: "Water Filter",   short: "FILTER", cells: [[0, 0], [0, 1]],                                 grams: 85,   color: "#4f7d8a" },
  pot:     { name: "Cook Pot",       short: "POT",    cells: [[0, 0], [1, 0], [2, 0], [1, 1]],                 grams: 420,  color: "#8f8670" },
  fuel:    { name: "Fuel Can",       short: "FUEL",   cells: [[0, 0]],                                         grams: 230,  color: "#c4522a" },
  rope:    { name: "Cordage",        short: "CORD",   cells: [[0, 0], [1, 0], [2, 0]],                         grams: 160,  color: "#c9b98f" },
  chair:   { name: "Camp Chair",     short: "CHAIR",  cells: [[0, 0], [1, 0], [2, 0], [0, 1]],                 grams: 690,  color: "#7d6b4f", optional: true },
  pillow:  { name: "Camp Pillow",    short: "PILLOW", cells: [[0, 0], [1, 0]],                                 grams: 120,  color: "#d9cbb0", optional: true },
  lantern: { name: "Lantern",        short: "LANTERN",cells: [[0, 0], [0, 1]],                                 grams: 260,  color: "#d8a24a", optional: true }
};

function normalize(cells) {
  const minX = Math.min(...cells.map((c) => c[0]));
  const minY = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

const rotCache = new Map();
export function rotationsOf(gearId) {
  if (rotCache.has(gearId)) return rotCache.get(gearId);
  const out = [];
  const seen = new Set();
  let cur = GEAR[gearId].cells.map((c) => [...c]);
  for (let i = 0; i < 4; i++) {
    const n = normalize(cur);
    const key = JSON.stringify(n);
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ cells: n, w: Math.max(...n.map((c) => c[0])) + 1, h: Math.max(...n.map((c) => c[1])) + 1 });
    }
    cur = cur.map(([x, y]) => [-y, x]);
  }
  rotCache.set(gearId, out);
  return out;
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

export function kg(grams) {
  return (grams / 1000).toFixed(2) + " kg";
}

// ---------------------------------------------------------------- trips
// Each trip: size, accessRows (lid band depth), heavy rule, frame stays (blocked), kit list.
export const TRIPS = [
  { id: 1, name: "Trailhead Shakedown", region: "Lost Pines Loop", w: 6, h: 7, accessRows: 2, heavyRule: false,
    kit: ["tent", "bag", "stove", "lamp", "filter", "pillow"], stays: 1, slack: 0 },
  { id: 2, name: "Creek Crossing", region: "Sabine Bottom", w: 6, h: 7, accessRows: 2, heavyRule: false,
    kit: ["tent", "bag", "stove", "lamp", "aid", "fuel", "pillow"], stays: 2, slack: 0 },
  { id: 3, name: "Ridge Traverse", region: "Ouachita Crest", w: 6, h: 8, accessRows: 2, heavyRule: true,
    kit: ["tent", "bag", "stove", "lamp", "shell", "rope", "pillow"], stays: 1, slack: 150 },
  { id: 4, name: "Alpine Shoulder", region: "Sangre Saddle", w: 7, h: 7, accessRows: 2, heavyRule: true,
    kit: ["tent", "bag", "power", "stove", "lamp", "aid", "filter", "chair"], stays: 2, slack: 150 },
  { id: 5, name: "Desert Overland", region: "Big Bend Rim", w: 7, h: 8, accessRows: 2, heavyRule: true,
    kit: ["tent", "bag", "power", "stove", "lamp", "shell", "fuel", "pot", "lantern"], stays: 2, slack: 300 },
  { id: 6, name: "Timberline Camp", region: "Holy Cross Basin", w: 8, h: 8, accessRows: 3, heavyRule: true,
    kit: ["tent", "bag", "power", "stove", "lamp", "aid", "shell", "filter", "rope", "pillow"], stays: 3, slack: 150 },
  { id: 7, name: "Storm Night", region: "Olympic Rain Shadow", w: 8, h: 8, accessRows: 2, heavyRule: true,
    kit: ["tent", "bag", "power", "stove", "lamp", "aid", "shell", "pot", "fuel", "chair", "lantern"], stays: 3, slack: 300 },
  { id: 8, name: "Summit Push", region: "Wind River High Route", w: 8, h: 8, accessRows: 3, heavyRule: true,
    kit: ["tent", "bag", "power", "stove", "lamp", "aid", "shell", "filter", "pot", "fuel", "rope", "pillow", "lantern"], stays: 2, slack: 400 }
];

function makeItems(kit) {
  const counts = {};
  return kit.map((gear) => {
    counts[gear] = (counts[gear] || 0) + 1;
    const g = GEAR[gear];
    return {
      uid: gear + "-" + counts[gear],
      gear,
      optional: Boolean(g.optional),
      essential: Boolean(g.essential),
      heavy: Boolean(g.heavy),
      grams: g.grams
    };
  });
}

function emptyGrid(board) {
  const grid = Array.from({ length: board.h }, () => Array(board.w).fill(null));
  for (const [x, y] of board.blocked) grid[y][x] = "#";
  return grid;
}

export function cellsFor(item, rot, x, y) {
  const r = rotationsOf(item.gear)[rot % rotationsOf(item.gear).length];
  return r.cells.map(([cx, cy]) => [x + cx, y + cy]);
}

function fits(board, grid, item, rot, x, y) {
  const rots = rotationsOf(item.gear);
  if (!Number.isInteger(rot) || rot < 0 || rot >= rots.length) return false;
  for (const [cx, cy] of cellsFor(item, rot, x, y)) {
    if (cx < 0 || cy < 0 || cx >= board.w || cy >= board.h) return false;
    if (grid[cy][cx] !== null) return false;
  }
  return true;
}

function touchesLid(board, item, rot, y) {
  return cellsFor(item, rot, 0, y).some(([, cy]) => cy < board.accessRows);
}

function heavyLow(board, item, rot, y) {
  if (!board.heavyRule || !item.heavy) return true;
  const cells = cellsFor(item, rot, 0, y);
  const mid = cells.reduce((s, [, cy]) => s + cy + 0.5, 0) / cells.length;
  return mid >= board.h / 2;
}

// Evaluate a set of placements: placements = { uid: { rot, x, y } }
export function evaluate(board, placements) {
  const grid = emptyGrid(board);
  const issues = [];
  const placed = new Set();
  let grams = 0;
  for (const item of board.items) {
    const p = placements[item.uid];
    if (!p) continue;
    if (!fits(board, grid, item, p.rot, p.x, p.y)) {
      issues.push({ uid: item.uid, kind: "overlap", text: GEAR[item.gear].name + " overlaps or hangs outside the pack" });
      continue;
    }
    for (const [cx, cy] of cellsFor(item, p.rot, p.x, p.y)) grid[cy][cx] = item.uid;
    placed.add(item.uid);
    grams += item.grams;
  }
  const missing = board.items.filter((i) => !i.optional && !placed.has(i.uid));
  const buried = [];
  const high = [];
  for (const item of board.items) {
    if (!placed.has(item.uid)) continue;
    const p = placements[item.uid];
    if (item.essential && !touchesLid(board, item, p.rot, p.y)) buried.push(item.uid);
    if (!heavyLow(board, item, p.rot, p.y)) high.push(item.uid);
  }
  const overweight = grams > board.weightLimit;
  const packedOptional = board.items.filter((i) => i.optional && placed.has(i.uid)).length;
  const optionalCount = board.items.filter((i) => i.optional).length;
  const complete = missing.length === 0 && issues.length === 0 && buried.length === 0 && high.length === 0 && !overweight;
  let stars = 0;
  if (complete) {
    stars = 1;
    if (optionalCount === 0) {
      let empty = 0;
      for (let y = 0; y < board.h; y++) for (let x = 0; x < board.w; x++) if (grid[y][x] === null) empty++;
      stars = empty === 0 ? 3 : 2;
    } else {
      stars = packedOptional === 0 ? 1 : packedOptional < optionalCount ? 2 : 3;
      if (optionalCount === 1 && packedOptional === 1) stars = 3;
    }
  }
  let filled = 0, usable = 0;
  for (let y = 0; y < board.h; y++) for (let x = 0; x < board.w; x++) {
    if (grid[y][x] === "#") continue;
    usable++;
    if (grid[y][x] !== null) filled++;
  }
  return { complete, stars, grams, overweight, missing: missing.map((i) => i.uid), buried, high, issues, packedOptional, optionalCount, filled, usable, grid };
}

// Exact solver (backtracking). mode: "any" finds any legal pack of required gear;
// "best" finds a packing that maximises stars.
export function solve(board, { best = false, nodeLimit = 400000 } = {}) {
  const grid = emptyGrid(board);
  const required = board.items.filter((i) => !i.optional).sort((a, b) => GEAR[b.gear].cells.length - GEAR[a.gear].cells.length);
  const optional = board.items.filter((i) => i.optional);
  const requiredGrams = required.reduce((s, i) => s + i.grams, 0);
  let nodes = 0;
  let found = null;
  let bestFound = null;
  const placement = {};

  function candidates(item) {
    const out = [];
    const rots = rotationsOf(item.gear);
    for (let rot = 0; rot < rots.length; rot++) {
      for (let y = 0; y <= board.h - rots[rot].h; y++) {
        if (item.essential && !touchesLid(board, item, rot, y)) continue;
        if (!heavyLow(board, item, rot, y)) continue;
        for (let x = 0; x <= board.w - rots[rot].w; x++) {
          if (fits(board, grid, item, rot, x, y)) out.push({ rot, x, y });
        }
      }
    }
    return out;
  }
  function put(item, c, v) {
    for (const [cx, cy] of cellsFor(item, c.rot, c.x, c.y)) grid[cy][cx] = v;
  }
  function searchOptional(k, grams) {
    nodes++;
    if (nodes > nodeLimit) return;
    const snapshot = { ...placement };
    const ev = evaluate(board, snapshot);
    if (ev.complete && (!bestFound || ev.stars > bestFound.stars)) bestFound = { placements: snapshot, stars: ev.stars };
    if (!best) { found = found || snapshot; return; }
    if (bestFound && bestFound.stars === 3) return;
    if (k >= optional.length) return;
    const item = optional[k];
    if (grams + item.grams <= board.weightLimit) {
      for (const c of candidates(item)) {
        put(item, c, item.uid);
        placement[item.uid] = c;
        searchOptional(k + 1, grams + item.grams);
        delete placement[item.uid];
        put(item, c, null);
        if (bestFound && bestFound.stars === 3) return;
      }
    }
    searchOptional(k + 1, grams);
  }
  function searchRequired(k) {
    nodes++;
    if (nodes > nodeLimit) return;
    if (k >= required.length) { searchOptional(0, requiredGrams); return; }
    const item = required[k];
    for (const c of candidates(item)) {
      put(item, c, item.uid);
      placement[item.uid] = c;
      searchRequired(k + 1);
      delete placement[item.uid];
      put(item, c, null);
      if (found && !best) return;
      if (bestFound && bestFound.stars === 3) return;
    }
  }
  if (requiredGrams <= board.weightLimit) searchRequired(0);
  if (best) return bestFound ? { ...bestFound, nodes } : null;
  return found ? { placements: found, nodes } : null;
}

// ---------------------------------------------------------------- generation
function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Construct a witness packing by random backtracking placement, then turn leftovers into frame stays.
function construct(spec, rng) {
  const board = { ...spec, blocked: [], items: makeItems(spec.kit) };
  const grid = emptyGrid(board);
  const order = board.items.filter((i) => !i.optional).sort((a, b) => GEAR[b.gear].cells.length - GEAR[a.gear].cells.length);
  const witness = {};
  function place(k) {
    if (k >= order.length) return true;
    const item = order[k];
    const rots = rotationsOf(item.gear);
    const opts = [];
    for (let rot = 0; rot < rots.length; rot++) {
      for (let y = 0; y <= board.h - rots[rot].h; y++) {
        if (item.essential && !touchesLid(board, item, rot, y)) continue;
        if (!heavyLow(board, item, rot, y)) continue;
        for (let x = 0; x <= board.w - rots[rot].w; x++) {
          let ok = true;
          for (const [cx, cy] of cellsFor(item, rot, x, y)) if (grid[cy][cx] !== null) ok = false;
          if (ok) opts.push({ rot, x, y });
        }
      }
    }
    for (const c of shuffled(opts, rng)) {
      for (const [cx, cy] of cellsFor(item, c.rot, c.x, c.y)) grid[cy][cx] = item.uid;
      witness[item.uid] = c;
      if (place(k + 1)) return true;
      for (const [cx, cy] of cellsFor(item, c.rot, c.x, c.y)) grid[cy][cx] = null;
      delete witness[item.uid];
    }
    return false;
  }
  if (!place(0)) return null;
  // Optional gear: try to tuck into remaining space within weight slack.
  const requiredGrams = board.items.filter((i) => !i.optional).reduce((s, i) => s + i.grams, 0);
  let grams = requiredGrams;
  const limit = requiredGrams + spec.slack + board.items.filter((i) => i.optional).reduce((s, i) => s + i.grams, 0);
  for (const item of board.items.filter((i) => i.optional)) {
    if (grams + item.grams > limit) continue;
    const rots = rotationsOf(item.gear);
    const opts = [];
    for (let rot = 0; rot < rots.length; rot++)
      for (let y = 0; y <= board.h - rots[rot].h; y++)
        for (let x = 0; x <= board.w - rots[rot].w; x++) {
          let ok = true;
          for (const [cx, cy] of cellsFor(item, rot, x, y)) if (grid[cy][cx] !== null) ok = false;
          if (ok) opts.push({ rot, x, y });
        }
    if (!opts.length) continue;
    const c = opts[Math.floor(rng() * opts.length)];
    for (const [cx, cy] of cellsFor(item, c.rot, c.x, c.y)) grid[cy][cx] = item.uid;
    witness[item.uid] = c;
    grams += item.grams;
  }
  const empties = [];
  for (let y = 0; y < board.h; y++) for (let x = 0; x < board.w; x++) if (grid[y][x] === null) empties.push([x, y]);
  const hasOptional = board.items.some((i) => i.optional);
  // No-comfort-gear trips award 3 stars for a perfect pack, so every leftover cell becomes a frame stay.
  const stayCount = hasOptional ? Math.min(spec.stays, empties.length) : empties.length;
  const blocked = shuffled(empties, rng).slice(0, stayCount).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { blocked, witness };
}

function finalizeBoard(base, spec, seedNum) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const rng = mulberry32((seedNum + attempt * 7919) >>> 0);
    const c = construct(spec, rng);
    if (!c) continue;
    const items = makeItems(spec.kit);
    const requiredGrams = items.filter((i) => !i.optional).reduce((s, i) => s + i.grams, 0);
    const optionalPacked = items.filter((i) => i.optional && c.witness[i.uid]).reduce((s, i) => s + i.grams, 0);
    const board = {
      ...base,
      w: spec.w, h: spec.h, accessRows: spec.accessRows, heavyRule: spec.heavyRule,
      blocked: c.blocked,
      items,
      weightLimit: requiredGrams + optionalPacked + spec.slack
    };
    const any = solve(board);
    if (!any) continue;
    const best = solve(board, { best: true });
    board.maxStars = best ? best.stars : 1;
    board.solution = best ? best.placements : any.placements;
    // Tray order: deterministic shuffle; starting rotation deterministic.
    const trayRng = mulberry32((seedNum ^ 0x9e3779b9) >>> 0);
    board.tray = shuffled(items.map((i) => i.uid), trayRng);
    board.startRot = {};
    for (const i of items) board.startRot[i.uid] = Math.floor(trayRng() * rotationsOf(i.gear).length);
    return board;
  }
  throw new Error("Could not generate board " + base.key);
}

const boardCache = new Map();

export function getTrip(id) {
  const spec = TRIPS.find((t) => t.id === Number(id));
  if (!spec) return null;
  const key = "trip:" + spec.id;
  if (!boardCache.has(key)) {
    boardCache.set(key, finalizeBoard({ key, mode: "campaign", id: spec.id, name: spec.name, region: spec.region }, spec, hashString("camppack-trip-" + spec.id)));
  }
  return boardCache.get(key);
}

export function getDaily(dateStr = utcDateKey()) {
  const key = "daily:" + dateStr;
  if (!boardCache.has(key)) {
    const seed = dailySeed(dateStr, "camppack-daily").seed;
    const rng = mulberry32(seed);
    const tier = Math.floor(rng() * TRIPS.length);
    const base = TRIPS[tier];
    const spec = { ...base, kit: base.kit.slice() };
    boardCache.set(key, finalizeBoard({ key, mode: "daily", date: dateStr, name: "Daily Pack", region: base.region, tier: base.id }, spec, seed));
  }
  return boardCache.get(key);
}

export function getEndless(round = 1, seed = "expedition") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const key = "endless:" + seed + ":" + r;
  if (!boardCache.has(key)) {
    const seedNum = hashString("camppack-endless-" + seed + "-" + r);
    const tier = Math.min(TRIPS.length - 1, Math.floor((r - 1) / 2) + (r > 6 ? 1 : 0));
    const base = TRIPS[Math.min(TRIPS.length - 1, tier)];
    const spec = { ...base, kit: base.kit.slice() };
    boardCache.set(key, finalizeBoard({ key, mode: "endless", round: r, seed, name: "Expedition Leg " + r, region: base.region }, spec, seedNum));
  }
  return boardCache.get(key);
}

export function scoreRun(board, ev, timeMs = 0) {
  const base = ev.stars * 1000;
  const fill = Math.round((ev.filled / Math.max(1, ev.usable)) * 500);
  const speed = Math.max(0, 300 - Math.floor(timeMs / 1000) * 2);
  return { score: ev.complete ? base + fill + speed : 0, stars: ev.stars, fillPct: Math.round((ev.filled / Math.max(1, ev.usable)) * 100) };
}

export function buildDailyShareCard(dateStr, board, ev, streak = 0) {
  const rows = [];
  const glyph = {};
  const palette = ["🟧", "🟩", "🟫", "🟨", "⬜", "🟦", "⬛"];
  board.items.forEach((it, i) => { glyph[it.uid] = it.essential ? "🟧" : palette[(i % (palette.length - 1)) + 1]; });
  for (let y = 0; y < board.h; y++) {
    let row = "";
    for (let x = 0; x < board.w; x++) {
      const v = ev.grid[y][x];
      row += v === "#" ? "✖️" : v === null ? "⬛" : glyph[v] || "🟩";
    }
    rows.push(row);
  }
  return formatShareCard({
    title: "CampPack",
    dateStr,
    mode: "DAILY PACK",
    stars: ev.stars,
    score: scoreRun(board, ev).score,
    gridRows: rows,
    streak,
    tag: kg(ev.grams) + " / " + kg(board.weightLimit) + " base weight"
  });
}

export function publicBoard(board) {
  return JSON.parse(JSON.stringify(board));
}
