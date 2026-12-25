// RuneSlide core — rules-based reverse-scramble generator, slide mechanics, scoring, share cards.
// Zero AI: every matrix is produced by applying seeded, non-canceling row/column shifts to a solved sigil,
// so the reversed scramble is always a valid solution and Par is an exact upper bound.

export const GLYPHS = [
  { id: 0, name: "Sun", key: "sun" },
  { id: 1, name: "Moon", key: "moon" },
  { id: 2, name: "Peak", key: "peak" },
  { id: 3, name: "Eye", key: "eye" },
  { id: 4, name: "Cross", key: "cross" },
  { id: 5, name: "Spiral", key: "spiral" }
];

export const GLYPH_MARKS = ["\u25C9", "\u263D", "\u25B2", "\u25C8", "\u271A", "\u25CE"];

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

export function cloneGrid(g) {
  return g.map((r) => r.slice());
}

export function gridsEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let r = 0; r < a.length; r++) {
    if (a[r].length !== b[r].length) return false;
    for (let c = 0; c < a[r].length; c++) if (a[r][c] !== b[r][c]) return false;
  }
  return true;
}

// move = { axis: "row" | "col", index, dir }
// row dir +1 = slide right, -1 = slide left. col dir +1 = slide down, -1 = slide up. Edges wrap.
export function applyMove(grid, move) {
  const n = grid.length;
  const g = cloneGrid(grid);
  const i = move.index;
  if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error("Bad line index");
  const dir = move.dir === -1 ? -1 : 1;
  if (move.axis === "row") {
    const row = grid[i];
    for (let c = 0; c < n; c++) g[i][(c + dir + n) % n] = row[c];
  } else if (move.axis === "col") {
    for (let r = 0; r < n; r++) g[(r + dir + n) % n][i] = grid[r][i];
  } else {
    throw new Error("Bad axis");
  }
  return g;
}

export function invertMove(m) {
  return { axis: m.axis, index: m.index, dir: -m.dir };
}

export function replay(grid, moves) {
  let g = cloneGrid(grid);
  for (const m of moves) g = applyMove(g, m);
  return g;
}

export function isSolved(grid, target) {
  return gridsEqual(grid, target);
}

export function lineMatches(grid, target) {
  const n = grid.length;
  const rows = [];
  const cols = [];
  for (let r = 0; r < n; r++) rows.push(grid[r].every((v, c) => v === target[r][c]));
  for (let c = 0; c < n; c++) {
    let ok = true;
    for (let r = 0; r < n; r++) if (grid[r][c] !== target[r][c]) ok = false;
    cols.push(ok);
  }
  return { rows, cols };
}

export function matchedCells(grid, target) {
  let k = 0;
  for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid.length; c++) if (grid[r][c] === target[r][c]) k++;
  return k;
}

function cancels(a, b) {
  return a && b && a.axis === b.axis && a.index === b.index && a.dir === -b.dir;
}

// Reverse-scramble: start from target, apply exactly `depth` unit shifts.
// Rejects: immediate cancellation of the previous shift, shifts that leave a line unchanged
// (uniform line), and any prefix that returns to the solved sigil.
export function reverseScramble(target, depth, seed) {
  const n = target.length;
  const rng = mulberry32(seed >>> 0);
  let grid = cloneGrid(target);
  const scramble = [];
  let guard = 0;
  while (scramble.length < depth && guard < depth * 200 + 500) {
    guard++;
    const axis = rng() < 0.5 ? "row" : "col";
    const index = Math.floor(rng() * n);
    const dir = rng() < 0.5 ? -1 : 1;
    const mv = { axis, index, dir };
    const prev = scramble[scramble.length - 1];
    if (cancels(prev, mv)) continue;
    const next = applyMove(grid, mv);
    if (gridsEqual(next, grid)) continue;
    if (gridsEqual(next, target)) continue;
    grid = next;
    scramble.push(mv);
  }
  if (scramble.length < depth) throw new Error("Scramble failed to reach depth");
  const solution = scramble.slice().reverse().map(invertMove);
  return { grid, scramble, solution, par: solution.length };
}

// ---- Sigil targets -------------------------------------------------------

function sigilFrom(n, fn) {
  const g = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(fn(r, c, n));
    g.push(row);
  }
  return g;
}

export const SIGILS = {
  sunGate: { name: "Sun Gate", grid: sigilFrom(4, (r, c) => (r === 0 || r === 3 ? (c === 1 || c === 2 ? 0 : 1) : c === 0 || c === 3 ? 2 : 0)) },
  tideEye: { name: "Tide Eye", grid: sigilFrom(4, (r, c) => ((r + c) % 2 === 0 ? 3 : 1)) },
  peakRoad: { name: "Peak Road", grid: sigilFrom(4, (r, c) => (r === c ? 4 : r < c ? 2 : 5)) },
  twinMoons: { name: "Twin Moons", grid: sigilFrom(4, (r, c) => (Math.abs(r - 1.5) + Math.abs(c - 1.5) < 2 ? 1 : (r + c) % 3 === 0 ? 3 : 0)) },
  spiralKeep: { name: "Spiral Keep", grid: sigilFrom(5, (r, c) => { const d = Math.max(Math.abs(r - 2), Math.abs(c - 2)); return d === 0 ? 5 : d === 1 ? (r + c) % 2 ? 4 : 5 : c % 2 ? 2 : 0; }) },
  crossroads: { name: "Crossroads", grid: sigilFrom(5, (r, c) => (r === 2 || c === 2 ? 4 : (r < 2) === (c < 2) ? 3 : 1)) },
  basaltCrown: { name: "Basalt Crown", grid: sigilFrom(5, (r, c) => (r === 0 ? (c % 2 ? 2 : 0) : r === 4 ? 5 : Math.abs(c - 2) === 4 - r ? 2 : (r + c) % 2 ? 1 : 3)) },
  monolithHeart: { name: "Monolith Heart", grid: sigilFrom(5, (r, c) => { const ring = Math.min(r, c, 4 - r, 4 - c); return [0, 4, 3][ring]; }) }
};

export const CAMPAIGN = [
  { id: 1, name: "First Groove", sigil: "sunGate", depth: 3, teaches: "Slide a row; edges wrap" },
  { id: 2, name: "Tide Eye", sigil: "tideEye", depth: 5, teaches: "Columns slide up and down" },
  { id: 3, name: "Peak Road", sigil: "peakRoad", depth: 7, teaches: "Rows and columns interlock" },
  { id: 4, name: "Twin Moons", sigil: "twinMoons", depth: 9, teaches: "Undo and plan two lines ahead" },
  { id: 5, name: "Spiral Keep", sigil: "spiralKeep", depth: 10, teaches: "5\u00d75 monolith" },
  { id: 6, name: "Crossroads", sigil: "crossroads", depth: 11, teaches: "Longer scramble chains" },
  { id: 7, name: "Basalt Crown", sigil: "basaltCrown", depth: 14, teaches: "Deep mixed shifts" },
  { id: 8, name: "Monolith Heart", sigil: "monolithHeart", depth: 18, teaches: "Master lock-matrix" }
];

function pack(mode, key, name, sigilName, target, depth, seed, extra = {}) {
  const scr = reverseScramble(target, depth, seed);
  return {
    mode,
    key,
    name,
    sigilName,
    size: target.length,
    target: cloneGrid(target),
    start: scr.grid,
    scramble: scr.scramble,
    solution: scr.solution,
    par: scr.par,
    seed: seed >>> 0,
    ...extra
  };
}

export function getCampaignMatrix(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const sig = SIGILS[spec.sigil];
  const seed = hashString("runeslide::campaign::" + spec.id + "::" + spec.sigil);
  return pack("campaign", "campaign:" + spec.id, spec.name, sig.name, sig.grid, spec.depth, seed, { id: spec.id, teaches: spec.teaches });
}

const DAILY_SIGILS = ["sunGate", "tideEye", "peakRoad", "twinMoons", "spiralKeep", "crossroads", "basaltCrown", "monolithHeart"];

export function getDailyMatrix(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  const seed = hashString("runeslide::daily::" + dateStr);
  const pick = DAILY_SIGILS[seed % DAILY_SIGILS.length];
  const sig = SIGILS[pick];
  const depth = 8 + (seed % 7); // 8..14
  return pack("daily", "daily:" + dateStr, "Daily Sigil", sig.name, sig.grid, depth, seed, { date: dateStr });
}

export function endlessDepth(round) {
  return Math.min(24, 3 + Math.floor(round * 1.5));
}

export function getEndlessMatrix(round = 1, seed = "monolith") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = hashString("runeslide::endless::" + String(seed) + "::" + r);
  const pool = r < 4 ? DAILY_SIGILS.slice(0, 4) : DAILY_SIGILS;
  const pick = pool[s % pool.length];
  const sig = SIGILS[pick];
  return pack("endless", "endless:" + r, "Scramble " + r, sig.name, sig.grid, endlessDepth(r), s, { round: r, runSeed: String(seed) });
}

export function scoreRun(matrix, moves, timeMs = 0) {
  const par = matrix.par;
  const over = Math.max(0, moves - par);
  const stars = over === 0 ? 3 : over <= Math.ceil(par / 2) ? 2 : 1;
  const base = 1000 + matrix.size * 100;
  const score = Math.max(100, base + (par - moves) * 60 - Math.floor(Math.max(0, timeMs) / 5000) * 10) + (stars === 3 ? 250 : 0);
  return { stars, score, par, moves, withinPar: moves <= par };
}

export function buildDailyShareCard(dateStr, matrix, moves) {
  const sc = scoreRun(matrix, moves);
  const stars = "\u2605".repeat(sc.stars) + "\u2606".repeat(3 - sc.stars);
  const lines = [
    "RUNESLIDE \u00b7 DAILY SIGIL " + dateStr,
    matrix.sigilName + " \u00b7 " + matrix.size + "\u00d7" + matrix.size,
    "MOVES " + moves + " / PAR " + matrix.par + (sc.withinPar ? " \u2713" : ""),
    stars
  ];
  for (const row of matrix.target) lines.push(row.map((g) => GLYPH_MARKS[g]).join(" "));
  return lines.join("\n");
}

export function moveLabel(m) {
  if (m.axis === "row") return "Row " + (m.index + 1) + (m.dir > 0 ? " \u2192" : " \u2190");
  return "Col " + (m.index + 1) + (m.dir > 0 ? " \u2193" : " \u2191");
}
