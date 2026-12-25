// PipeSurge — rules-based (zero AI) pressurized-steam pipe generator + flow simulator.
// Isomorphic: runs in Node (server, tests) and in the browser via /shared/pipes.mjs.

export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [
  { bit: N, dx: 0, dy: -1, opp: S },
  { bit: E, dx: 1, dy: 0, opp: W },
  { bit: S, dx: 0, dy: 1, opp: N },
  { bit: W, dx: -1, dy: 0, opp: E }
];

export const BASE = { straight: N | S, elbow: N | E, tee: E | S | W, cross: N | E | S | W, stub: N };

export function rotateMask(mask, rot) {
  let m = mask & 15;
  const r = ((rot % 4) + 4) % 4;
  for (let i = 0; i < r; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function popcount(m) {
  let c = 0;
  for (let b = m & 15; b; b >>= 1) c += b & 1;
  return c;
}

export function hashString(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function utcDateKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function randInt(rng, n) { return Math.floor(rng() * n); }
function pick(rng, arr) { return arr[randInt(rng, arr.length)]; }
function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cellMask(cell) {
  if (!cell || !cell.piece) return 0;
  return rotateMask(BASE[cell.piece], cell.rot || 0);
}

export function shapeForMask(mask) {
  const m = mask & 15;
  const c = popcount(m);
  if (c === 4) return { piece: "cross", rot: 0 };
  for (const piece of ["straight", "elbow", "tee", "stub"]) {
    for (let rot = 0; rot < 4; rot++) {
      if (rotateMask(BASE[piece], rot) === m) return { piece, rot };
    }
  }
  return null;
}

export function symmetry(piece) {
  if (piece === "cross") return 1;
  if (piece === "straight") return 2;
  return 4;
}

const key = (x, y) => x + "," + y;

// ---------------------------------------------------------------------------
// Flow analysis: flood steam from the inlet through mutually connected openings.
// ---------------------------------------------------------------------------
export function analyzeFlow(level, cells) {
  const { w, h } = level;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? null : cells[y * w + x]);
  const inlet = level.inlet;
  const startMask = cellMask(at(inlet.x, inlet.y));
  const visited = new Set();
  const dist = new Map();
  const leaks = [];
  const queue = [];
  const ik = key(inlet.x, inlet.y);
  visited.add(ik);
  dist.set(ik, 0);
  queue.push([inlet.x, inlet.y]);
  let edges = 0;
  let head = 0;
  while (head < queue.length) {
    const [x, y] = queue[head++];
    const cell = at(x, y);
    const mask = cellMask(cell);
    const d = dist.get(key(x, y));
    for (const dir of DIRS) {
      if (!(mask & dir.bit)) continue;
      const nx = x + dir.dx, ny = y + dir.dy;
      const nb = at(nx, ny);
      if (!nb || !nb.piece) {
        leaks.push({ x, y, dir: dir.bit, nx, ny, reason: nb ? "open" : "wall" });
        continue;
      }
      if (!(cellMask(nb) & dir.opp)) {
        leaks.push({ x, y, dir: dir.bit, nx, ny, reason: "mismatch" });
        continue;
      }
      const nk = key(nx, ny);
      if (dir.bit === E || dir.bit === S) edges++;
      if (!visited.has(nk)) {
        visited.add(nk);
        dist.set(nk, d + 1);
        queue.push([nx, ny]);
      }
    }
  }
  void startMask;
  const turbines = level.turbines.map((t) => ({ ...t, reached: visited.has(key(t.x, t.y)) }));
  const gauges = (level.gauges || []).map((g) => ({ ...g, reached: visited.has(key(g.x, g.y)) }));
  const reachedTurbines = turbines.filter((t) => t.reached).length;
  const loops = Math.max(0, edges - visited.size + 1);
  const connected = reachedTurbines === turbines.length;
  return {
    visited: [...visited],
    dist: Object.fromEntries(dist),
    leaks,
    turbines,
    gauges,
    reachedTurbines,
    turbineCount: turbines.length,
    gaugesReached: gauges.filter((g) => g.reached).length,
    loops,
    filled: visited.size,
    connected,
    sealed: leaks.length === 0,
    solved: connected && leaks.length === 0
  };
}

// ---------------------------------------------------------------------------
// Level construction
// ---------------------------------------------------------------------------
function neighborsOf(w, h, x, y) {
  const out = [];
  for (const d of DIRS) {
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < w && ny < h) out.push({ x: nx, y: ny, bit: d.bit, opp: d.opp });
  }
  return out;
}

function randomPath(rng, w, h, sx, sy, tx, ty, blocked) {
  // Randomized DFS self-avoiding walk with a mild bias toward the target.
  const seen = new Set(blocked);
  const path = [[sx, sy]];
  seen.add(key(sx, sy));
  let steps = 0;
  const limit = w * h * 30;
  function dfs(x, y) {
    if (++steps > limit) return false;
    if (x === tx && y === ty) return true;
    let opts = neighborsOf(w, h, x, y).filter((n) => !seen.has(key(n.x, n.y)));
    opts = shuffle(rng, opts);
    // Bias: sometimes prefer the option closest to target, and prefer winding.
    if (rng() < 0.45) {
      opts.sort((a, b) => (Math.abs(a.x - tx) + Math.abs(a.y - ty)) - (Math.abs(b.x - tx) + Math.abs(b.y - ty)));
    }
    for (const n of opts) {
      seen.add(key(n.x, n.y));
      path.push([n.x, n.y]);
      if (dfs(n.x, n.y)) return true;
      path.pop();
    }
    return false;
  }
  return dfs(sx, sy) ? path : null;
}

function dirBitBetween(ax, ay, bx, by) {
  if (bx === ax && by === ay - 1) return N;
  if (bx === ax + 1 && by === ay) return E;
  if (bx === ax && by === ay + 1) return S;
  if (bx === ax - 1 && by === ay) return W;
  return 0;
}

function tryBuild(rng, spec) {
  const { w, h } = spec;
  const inletRow = randInt(rng, h);
  const inlet = { x: 0, y: inletRow };
  const turbineRows = shuffle(rng, [...Array(h).keys()]);
  const turbines = [];
  for (let i = 0; i < spec.turbines; i++) turbines.push({ x: w - 1, y: turbineRows[i] });

  const conn = new Map(); // key -> mask of solution connections
  const addConn = (x, y, bit) => conn.set(key(x, y), (conn.get(key(x, y)) || 0) | bit);
  const link = (ax, ay, bx, by) => {
    const bit = dirBitBetween(ax, ay, bx, by);
    const opp = DIRS.find((d) => d.bit === bit).opp;
    addConn(ax, ay, bit);
    addConn(bx, by, opp);
  };

  const blocked = new Set(turbines.map((t) => key(t.x, t.y)));
  const main = randomPath(rng, w, h, 1, inletRow, w - 2, turbines[0].y, blocked);
  if (!main || main.length < Math.max(4, w)) return null;
  const order = [];
  const inNet = new Set();
  const pushNet = (x, y) => { const k = key(x, y); if (!inNet.has(k)) { inNet.add(k); order.push([x, y]); } };
  pushNet(inlet.x, inlet.y);
  link(inlet.x, inlet.y, main[0][0], main[0][1]);
  for (let i = 0; i < main.length; i++) {
    pushNet(main[i][0], main[i][1]);
    if (i > 0) link(main[i - 1][0], main[i - 1][1], main[i][0], main[i][1]);
  }
  link(main[main.length - 1][0], main[main.length - 1][1], turbines[0].x, turbines[0].y);
  pushNet(turbines[0].x, turbines[0].y);

  // Extra turbines: branch from a network cell to the turbine through free cells.
  for (let ti = 1; ti < turbines.length; ti++) {
    const t = turbines[ti];
    const approach = [t.x - 1, t.y];
    if (inNet.has(key(approach[0], approach[1]))) {
      link(approach[0], approach[1], t.x, t.y);
      pushNet(t.x, t.y);
      continue;
    }
    const sources = shuffle(rng, order.filter(([x]) => x > 0 && x < w - 1));
    let branch = null;
    for (const [sx, sy] of sources) {
      const blk = new Set([...inNet].filter((k) => k !== key(sx, sy)));
      for (const tt of turbines) blk.add(key(tt.x, tt.y));
      branch = randomPath(rng, w, h, sx, sy, approach[0], approach[1], blk);
      if (branch && branch.length >= 2) break;
      branch = null;
    }
    if (!branch) return null;
    for (let i = 0; i < branch.length; i++) {
      pushNet(branch[i][0], branch[i][1]);
      if (i > 0) link(branch[i - 1][0], branch[i - 1][1], branch[i][0], branch[i][1]);
    }
    link(approach[0], approach[1], t.x, t.y);
    pushNet(t.x, t.y);
  }

  // Bonus loops: join two network cells through a short path of free cells.
  let loopsMade = 0;
  for (let attempt = 0; attempt < 40 && loopsMade < spec.loops; attempt++) {
    const cand = shuffle(rng, order.filter(([x]) => x > 0 && x < w - 1));
    if (cand.length < 2) break;
    const [ax, ay] = cand[0];
    const targets = cand.slice(1).filter(([bx, by]) => {
      const md = Math.abs(ax - bx) + Math.abs(ay - by);
      return md >= 2 && md <= 4 && !(conn.get(key(ax, ay)) & dirBitBetween(ax, ay, bx, by));
    });
    if (!targets.length) continue;
    const [bx, by] = pick(rng, targets);
    const blk = new Set([...inNet].filter((k) => k !== key(ax, ay) && k !== key(bx, by)));
    for (const tt of turbines) blk.add(key(tt.x, tt.y));
    const lp = randomPath(rng, w, h, ax, ay, bx, by, blk);
    if (!lp || lp.length < 3 || lp.length > 7) continue;
    for (let i = 0; i < lp.length; i++) {
      pushNet(lp[i][0], lp[i][1]);
      if (i > 0) link(lp[i - 1][0], lp[i - 1][1], lp[i][0], lp[i][1]);
    }
    loopsMade++;
  }

  // Build cells
  const cells = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) cells.push({ x, y, piece: null, rot: 0, fixed: false, role: "empty" });
  const cellAt = (x, y) => cells[y * w + x];
  const solution = {};
  for (const [x, y] of order) {
    const m = conn.get(key(x, y)) || 0;
    const shp = shapeForMask(m);
    if (!shp) return null;
    const c = cellAt(x, y);
    c.piece = shp.piece;
    c.rot = shp.rot;
    c.role = "pipe";
    solution[key(x, y)] = { piece: shp.piece, rot: shp.rot };
  }
  const ic = cellAt(inlet.x, inlet.y);
  ic.role = "inlet"; ic.fixed = true;
  for (const t of turbines) { const c = cellAt(t.x, t.y); c.role = "turbine"; c.fixed = true; }

  // Gauges on interior network pipes
  const gaugeSpots = shuffle(rng, order.filter(([x, y]) => {
    const c = cellAt(x, y);
    return c.role === "pipe" && x > 0;
  }));
  const gauges = gaugeSpots.slice(0, spec.gauges).map(([x, y]) => ({ x, y }));
  for (const g of gauges) cellAt(g.x, g.y).role = "gauge";

  // Decoy branches: dead-end stubs / junk pipes off the network, solution keeps them detached.
  const freeCells = () => {
    const out = [];
    for (const c of cells) if (!c.piece && c.x > 0 && c.x < w - 1) out.push(c);
    return out;
  };
  const decoys = [];
  for (const c of shuffle(rng, freeCells())) {
    if (decoys.length >= spec.decoys) break;
    const piece = pick(rng, ["stub", "elbow", "straight", "tee", "stub"]);
    c.piece = piece;
    c.rot = randInt(rng, 4);
    c.role = "decoy";
    decoys.push({ x: c.x, y: c.y });
    solution[key(c.x, c.y)] = { piece, rot: c.rot, decoy: true };
  }

  // Remove some network pipes -> they become queued fittings (in steam order).
  const removable = order.filter(([x, y]) => {
    const c = cellAt(x, y);
    return c.role === "pipe" || c.role === "gauge";
  });
  const bfsIndex = new Map();
  {
    // order network by distance from inlet for queue ordering
    const lvl = { w, h, inlet, turbines, gauges };
    const flow = analyzeFlow(lvl, cells);
    for (const [k, d] of Object.entries(flow.dist)) bfsIndex.set(k, d);
  }
  const chosen = shuffle(rng, removable).slice(0, Math.min(spec.removals, Math.max(0, removable.length - 2)));
  chosen.sort((a, b) => (bfsIndex.get(key(a[0], a[1])) || 0) - (bfsIndex.get(key(b[0], b[1])) || 0));
  const queue = [];
  const placements = [];
  for (const [x, y] of chosen) {
    const c = cellAt(x, y);
    queue.push({ piece: c.piece, role: c.role });
    placements.push({ x, y, piece: c.piece, rot: c.rot, role: c.role });
    c.piece = null;
    c.role = "socket";
    c.rot = 0;
  }

  // Scramble rotations of remaining rotatable network pipes.
  let scrambled = 0;
  for (const [x, y] of order) {
    const c = cellAt(x, y);
    if (!c.piece || c.fixed) continue;
    const sym = symmetry(c.piece);
    if (sym === 1) continue;
    if (rng() < spec.scramble) {
      const turn = 1 + randInt(rng, sym - 1);
      c.rot = (c.rot + turn) % 4;
      scrambled++;
    }
  }

  const level = {
    w, h, inlet, turbines, gauges, decoys,
    cells,
    queue,
    solution: { rotations: solution, placements },
    loopsPlanned: loopsMade
  };
  return { level, scrambled, removed: chosen.length };
}

export const CAMPAIGN = [
  { tier: 1, name: "Pilot Burner", w: 5, h: 5, turbines: 1, loops: 0, gauges: 1, decoys: 1, removals: 1, scramble: 0.7, stepMs: 2600, graceMs: 9000, seed: "boiler-tier-1" },
  { tier: 2, name: "Copper Riser", w: 6, h: 5, turbines: 1, loops: 0, gauges: 1, decoys: 2, removals: 2, scramble: 0.8, stepMs: 2300, graceMs: 8000, seed: "boiler-tier-2" },
  { tier: 3, name: "Return Loop", w: 6, h: 6, turbines: 1, loops: 1, gauges: 2, decoys: 2, removals: 2, scramble: 0.85, stepMs: 2100, graceMs: 7500, seed: "boiler-tier-3" },
  { tier: 4, name: "Twin Turbines", w: 7, h: 6, turbines: 2, loops: 0, gauges: 2, decoys: 3, removals: 3, scramble: 0.9, stepMs: 1900, graceMs: 7000, seed: "boiler-tier-4" },
  { tier: 5, name: "Gauge Gallery", w: 7, h: 7, turbines: 2, loops: 1, gauges: 3, decoys: 3, removals: 3, scramble: 0.9, stepMs: 1700, graceMs: 6500, seed: "boiler-tier-5" },
  { tier: 6, name: "Manifold Row", w: 8, h: 7, turbines: 2, loops: 1, gauges: 3, decoys: 4, removals: 4, scramble: 0.95, stepMs: 1500, graceMs: 6000, seed: "boiler-tier-6" },
  { tier: 7, name: "Burst Threshold", w: 8, h: 8, turbines: 3, loops: 2, gauges: 3, decoys: 5, removals: 5, scramble: 1, stepMs: 1350, graceMs: 5500, seed: "boiler-tier-7" }
];

function fallbackLevel(spec) {
  // Straight run from inlet to turbine with one elbow detour; always solvable.
  const { w, h } = spec;
  const y = Math.floor(h / 2);
  const cells = [];
  for (let yy = 0; yy < h; yy++) for (let x = 0; x < w; x++) cells.push({ x, y: yy, piece: null, rot: 0, fixed: false, role: "empty" });
  const at = (x, yy) => cells[yy * w + x];
  const rotations = {};
  Object.assign(at(0, y), { piece: "stub", rot: 1, role: "inlet", fixed: true });
  rotations[key(0, y)] = { piece: "stub", rot: 1 };
  for (let x = 1; x < w - 1; x++) {
    Object.assign(at(x, y), { piece: "straight", rot: 1, role: "pipe" });
    rotations[key(x, y)] = { piece: "straight", rot: 1 };
  }
  Object.assign(at(w - 1, y), { piece: "stub", rot: 3, role: "turbine", fixed: true });
  rotations[key(w - 1, y)] = { piece: "stub", rot: 3 };
  const placements = [];
  const queue = [];
  if (spec.removals > 0) {
    const c = at(2, y);
    queue.push({ piece: "straight", role: "pipe" });
    placements.push({ x: 2, y, piece: "straight", rot: 1, role: "pipe" });
    c.piece = null; c.role = "socket"; c.rot = 0;
  }
  for (let x = 1; x < w - 1; x++) { const c = at(x, y); if (c.piece) c.rot = 0; }
  const gauges = [];
  if (spec.gauges > 0 && at(1, y).piece) { at(1, y).role = "gauge"; gauges.push({ x: 1, y }); }
  return {
    w, h, inlet: { x: 0, y }, turbines: [{ x: w - 1, y }], gauges, decoys: [], cells, queue,
    solution: { rotations, placements }, loopsPlanned: 0, fallback: true
  };
}

export function generateLevel(seed, spec) {
  const rng = mulberry32(hashString("pipesurge::" + seed));
  for (let attempt = 0; attempt < 60; attempt++) {
    const built = tryBuild(rng, spec);
    if (!built) continue;
    const lvl = built.level;
    const check = verifyLevelSolution(lvl);
    if (!check.ok) continue;
    if (built.removed < Math.min(spec.removals, 1)) continue;
    if (spec.loops > 0 && lvl.loopsPlanned < 1 && attempt < 40) continue;
    if (analyzeFlow(lvl, lvl.cells).solved) continue; // don't ship pre-solved boards
    return finalize(lvl, seed, spec);
  }
  return finalize(fallbackLevel(spec), seed, spec);
}

function finalize(lvl, seed, spec) {
  lvl.seed = String(seed);
  lvl.stepMs = spec.stepMs;
  lvl.graceMs = spec.graceMs;
  lvl.name = spec.name || "Manifold";
  lvl.par = lvl.solution.placements.length + Object.keys(lvl.solution.rotations).length;
  return lvl;
}

export function getCampaignLevel(tier) {
  const spec = CAMPAIGN.find((c) => c.tier === Number(tier));
  if (!spec) return null;
  const lvl = generateLevel(spec.seed, spec);
  lvl.tier = spec.tier;
  lvl.mode = "campaign";
  return lvl;
}

export function getDailyLevel(dateStr) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr)) ? String(dateStr) : utcDateKey();
  const spec = { name: "Daily Manifold", w: 7, h: 6, turbines: 2, loops: 1, gauges: 2, decoys: 3, removals: 3, scramble: 0.9, stepMs: 1800, graceMs: 7000 };
  const lvl = generateLevel("daily::" + date, spec);
  lvl.mode = "daily";
  lvl.date = date;
  return lvl;
}

export function endlessSpec(round) {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  return {
    name: "Pressure " + r,
    w: Math.min(8, 5 + Math.floor((r - 1) / 2)),
    h: Math.min(8, 5 + Math.floor((r - 1) / 3)),
    turbines: r >= 9 ? 3 : r >= 4 ? 2 : 1,
    loops: r >= 3 ? 1 + (r >= 8 ? 1 : 0) : 0,
    gauges: Math.min(3, 1 + Math.floor(r / 3)),
    decoys: Math.min(5, 1 + Math.floor(r / 2)),
    removals: Math.min(5, 1 + Math.floor(r / 2)),
    scramble: Math.min(1, 0.6 + r * 0.05),
    stepMs: Math.max(900, 2500 - r * 110),
    graceMs: Math.max(3500, 8500 - r * 300)
  };
}

export function getEndlessLevel(round, seed = "boiler") {
  const r = Math.max(1, Math.min(60, Math.floor(Number(round) || 1)));
  const lvl = generateLevel("endless::" + seed + "::" + r, endlessSpec(r));
  lvl.mode = "endless";
  lvl.round = r;
  return lvl;
}

export function cloneCells(cells) {
  return cells.map((c) => ({ ...c }));
}

// Apply the stored construction solution: rotate network/decoy pieces, then place queued fittings in order.
export function applySolution(level) {
  const cells = cloneCells(level.cells);
  const at = (x, y) => cells[y * level.w + x];
  for (const [k, s] of Object.entries(level.solution.rotations)) {
    const [x, y] = k.split(",").map(Number);
    const c = at(x, y);
    if (c.piece) c.rot = s.rot;
  }
  const queue = level.queue.map((q) => q.piece);
  for (const p of level.solution.placements) {
    const c = at(p.x, p.y);
    if (c.piece) return { cells, ok: false, reason: "placement target occupied" };
    const front = queue.shift();
    if (front !== p.piece) return { cells, ok: false, reason: "queue mismatch" };
    c.piece = p.piece;
    c.rot = p.rot;
    c.role = p.role || "pipe";
  }
  return { cells, ok: true };
}

export function verifyLevelSolution(level) {
  const applied = applySolution(level);
  if (!applied.ok) return { ok: false, reason: applied.reason };
  const flow = analyzeFlow(level, applied.cells);
  if (!flow.solved) return { ok: false, reason: "solution does not seal turbines", flow };
  return { ok: true, flow };
}

// Player-rule replay: actions are {type:"rotate",x,y} or {type:"place",x,y}. Placement consumes queue front.
export function replayActions(level, actions) {
  const cells = cloneCells(level.cells);
  const queue = level.queue.map((q) => ({ ...q }));
  let rotations = 0, placements = 0;
  for (const a of Array.isArray(actions) ? actions : []) {
    const x = Math.floor(Number(a?.x)), y = Math.floor(Number(a?.y));
    if (!(x >= 0 && y >= 0 && x < level.w && y < level.h)) return { ok: false, reason: "action out of bounds" };
    const c = cells[y * level.w + x];
    if (a.type === "rotate") {
      if (!c.piece || c.fixed) return { ok: false, reason: "cannot rotate that fitting" };
      c.rot = (c.rot + 1) % 4;
      rotations++;
    } else if (a.type === "place") {
      if (c.piece) return { ok: false, reason: "socket occupied" };
      const q = queue.shift();
      if (!q) return { ok: false, reason: "queue empty" };
      c.piece = q.piece;
      c.role = q.role === "gauge" ? "gauge" : "pipe";
      c.rot = 0;
      placements++;
    } else {
      return { ok: false, reason: "unknown action" };
    }
    if (rotations + placements > 2000) return { ok: false, reason: "too many actions" };
  }
  return { ok: true, cells, queue, rotations, placements };
}

export function scoreRun(level, flow, stats = {}) {
  const base = flow.reachedTurbines * 250;
  const pipe = flow.filled * 40;
  const loopBonus = flow.loops * 300;
  const gaugeBonus = flow.gaugesReached * 200;
  const moves = (stats.rotations || 0) + (stats.placements || 0);
  const efficiency = Math.max(0, 300 - Math.max(0, moves - level.par) * 15);
  const timeBonus = Math.max(0, Math.round((stats.timeLeftRatio || 0) * 250));
  const winBonus = flow.solved ? 500 : 0;
  const score = base + pipe + loopBonus + gaugeBonus + (flow.solved ? efficiency + timeBonus + winBonus : 0);
  let stars = 0;
  if (flow.solved) {
    stars = 1;
    if (flow.gaugesReached === (level.gauges || []).length) stars = 2;
    if (stars === 2 && moves <= level.par + 4) stars = 3;
  }
  return { score, stars, base, pipe, loopBonus, gaugeBonus, efficiency, timeBonus, winBonus, moves };
}

export function buildShareCard(level, flow, scoring, streak = 0) {
  const rows = [];
  const vis = new Set(flow.visited);
  for (let y = 0; y < level.h; y++) {
    let row = "";
    for (let x = 0; x < level.w; x++) {
      const c = level.cells[y * level.w + x];
      const k = key(x, y);
      if (c.role === "inlet") row += "🟧";
      else if (level.turbines.some((t) => t.x === x && t.y === y)) row += flow.turbines.find((t) => t.x === x && t.y === y)?.reached ? "🟦" : "⬜";
      else if (level.gauges.some((g) => g.x === x && g.y === y) && vis.has(k)) row += "🟨";
      else if (vis.has(k)) row += "🔷";
      else row += "⬛";
    }
    rows.push(row);
  }
  const starStr = "★".repeat(scoring.stars) + "☆".repeat(3 - scoring.stars);
  const lines = [
    "PipeSurge DAILY MANIFOLD " + (level.date || ""),
    starStr + " | SCORE " + scoring.score + " | PSI " + Math.round(flow.filled * 12.5) + (streak > 0 ? " | STREAK " + streak + "d" : ""),
    ...rows,
    "LOOPS " + flow.loops + " · GAUGES " + flow.gaugesReached + "/" + (level.gauges || []).length + " · TURBINES " + flow.reachedTurbines + "/" + flow.turbineCount
  ];
  return lines.join("\n");
}
