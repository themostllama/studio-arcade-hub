// GridFlip core — rules-based generative orthogonal polarity-flip matrix (Lights-Out family).
// Zero AI: every board starts fully calibrated (all shutters open) and receives K distinct seeded
// orthogonal flip clicks. Because each click is an involution and clicks commute over GF(2),
// re-pressing exactly those K cells restores calibration, so every board is solvable within Par = K.
// A GF(2) Gaussian solver additionally computes the true minimum (optimal) flip count for hints/QA.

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

export function calibratedGrid(n) {
  return Array.from({ length: n }, () => Array(n).fill(0));
}

export function isCalibrated(grid) {
  return grid.every((row) => row.every((v) => v === 0));
}

export function lockedCount(grid) {
  let k = 0;
  for (const row of grid) for (const v of row) if (v === 1) k++;
  return k;
}

// Orthogonal flip: toggles the clicked cell plus its up/down/left/right neighbors.
export function affectedCells(n, r, c) {
  const out = [[r, c]];
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < n && cc >= 0 && cc < n) out.push([rr, cc]);
  }
  return out;
}

export function applyFlip(grid, r, c) {
  const n = grid.length;
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= n || c >= n) throw new Error("Flip out of bounds");
  const g = cloneGrid(grid);
  for (const [rr, cc] of affectedCells(n, r, c)) g[rr][cc] ^= 1;
  return g;
}

export function replay(grid, clicks) {
  let g = cloneGrid(grid);
  for (const k of clicks) g = applyFlip(g, k.r, k.c);
  return g;
}

function shuffledCells(n, rng) {
  const cells = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) cells.push({ r, c });
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells;
}

// Seeded reverse scramble from the calibrated matrix using K non-repeating clicks.
// Rejects scrambles that land back on the calibrated matrix (e.g. linear dependencies).
export function scrambleFromCalibrated(n, k, seed) {
  if (k < 1 || k > n * n) throw new Error("K must be between 1 and n*n");
  let attempt = 0;
  while (attempt < 500) {
    const rng = mulberry32((seed + Math.imul(attempt, 0x9e3779b1)) >>> 0);
    const picks = shuffledCells(n, rng).slice(0, k);
    const grid = replay(calibratedGrid(n), picks);
    if (!isCalibrated(grid) && lockedCount(grid) >= Math.min(n, k)) {
      return { grid, clicks: picks, attempts: attempt + 1 };
    }
    attempt++;
  }
  throw new Error("Could not scramble without returning to calibrated");
}

// ---- GF(2) solver: finds the minimum-weight set of presses that calibrates the board ----
export function solveOptimal(grid) {
  const n = grid.length;
  const N = n * n;
  // rows: equations (one per cell), columns 0..N-1 presses, column N = rhs
  const rows = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const row = new Uint8Array(N + 1);
      for (const [rr, cc] of affectedCells(n, r, c)) row[rr * n + cc] = 1; // press at (rr,cc) affects (r,c)
      row[N] = grid[r][c] & 1;
      rows.push(row);
    }
  }
  const pivotCols = [];
  let rank = 0;
  for (let col = 0; col < N && rank < N; col++) {
    let p = -1;
    for (let i = rank; i < N; i++) if (rows[i][col]) { p = i; break; }
    if (p < 0) continue;
    [rows[rank], rows[p]] = [rows[p], rows[rank]];
    for (let i = 0; i < N; i++) {
      if (i !== rank && rows[i][col]) for (let j = col; j <= N; j++) rows[i][j] ^= rows[rank][j];
    }
    pivotCols.push(col);
    rank++;
  }
  for (let i = rank; i < N; i++) if (rows[i][N]) return null; // unsolvable
  const isPivot = new Set(pivotCols);
  const freeCols = [];
  for (let c = 0; c < N; c++) if (!isPivot.has(c)) freeCols.push(c);
  if (freeCols.length > 20) throw new Error("Kernel too large to enumerate");
  let best = null;
  const combos = 1 << freeCols.length;
  for (let mask = 0; mask < combos; mask++) {
    const x = new Uint8Array(N);
    for (let f = 0; f < freeCols.length; f++) x[freeCols[f]] = (mask >> f) & 1;
    for (let i = 0; i < rank; i++) {
      let v = rows[i][N];
      for (const fc of freeCols) if (rows[i][fc]) v ^= x[fc];
      x[pivotCols[i]] = v;
    }
    let w = 0;
    for (let i = 0; i < N; i++) w += x[i];
    if (!best || w < best.weight) best = { weight: w, x };
  }
  const clicks = [];
  for (let i = 0; i < N; i++) if (best.x[i]) clicks.push({ r: Math.floor(i / n), c: i % n });
  return { clicks, optimal: best.weight, kernelDim: freeCols.length };
}

export const CAMPAIGN = [
  { id: 1, name: "Aperture One", size: 3, k: 2, teaches: "Tap a shutter: it and its orthogonal neighbors flip" },
  { id: 2, name: "Twin Blades", size: 3, k: 3, teaches: "Order never matters; a second tap undoes a flip" },
  { id: 3, name: "Cross Curtain", size: 4, k: 4, teaches: "Chase the crimson locks downward" },
  { id: 4, name: "Brass Iris", size: 4, k: 5, teaches: "Edge taps touch fewer neighbors" },
  { id: 5, name: "Focal Plane", size: 5, k: 6, teaches: "5\u00d75 shutter curtain" },
  { id: 6, name: "Leaf Stack", size: 5, k: 8, teaches: "Plan overlapping crosses" },
  { id: 7, name: "Mirror Box", size: 5, k: 10, teaches: "Deep polarity chains" },
  { id: 8, name: "Master Shutter", size: 6, k: 12, teaches: "6\u00d76 master calibration" }
];

function pack(mode, key, name, n, k, seed, extra = {}) {
  const scr = scrambleFromCalibrated(n, k, seed);
  const opt = solveOptimal(scr.grid);
  return {
    mode,
    key,
    name,
    size: n,
    start: scr.grid,
    scramble: scr.clicks,
    solution: scr.clicks.map((p) => ({ r: p.r, c: p.c })),
    optimal: opt ? opt.clicks : scr.clicks,
    optimalCount: opt ? opt.optimal : k,
    par: k,
    seed: seed >>> 0,
    ...extra
  };
}

export function getCampaignMatrix(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  const seed = hashString("gridflip::campaign::" + spec.id + "::" + spec.size + "::" + spec.k);
  return pack("campaign", "campaign:" + spec.id, spec.name, spec.size, spec.k, seed, { id: spec.id, teaches: spec.teaches });
}

export function getDailyMatrix(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("Daily date must be YYYY-MM-DD");
  const seed = hashString("gridflip::daily::" + dateStr);
  const size = 5;
  const k = 7 + (seed % 4); // 7..10
  return pack("daily", "daily:" + dateStr, "Daily Shutter", size, k, seed, { date: dateStr });
}

export function endlessDepth(round, size) {
  return Math.min(size * size - 2, 2 + Math.ceil(round * 1.2));
}

export function endlessSize(round) {
  return round < 3 ? 4 : round < 8 ? 5 : 6;
}

export function getEndlessMatrix(round = 1, seed = "shutter") {
  const r = Math.max(1, Math.min(99, Math.floor(Number(round) || 1)));
  const s = hashString("gridflip::endless::" + String(seed) + "::" + r);
  const size = endlessSize(r);
  return pack("endless", "endless:" + r, "Calibration " + r, size, endlessDepth(r, size), s, { round: r, runSeed: String(seed) });
}

export function scoreRun(matrix, moves, timeMs = 0) {
  const par = matrix.par;
  const over = Math.max(0, moves - par);
  const stars = over === 0 ? 3 : over <= Math.ceil(par / 2) ? 2 : 1;
  const base = 800 + matrix.size * 120;
  const score = Math.max(100, base + (par - moves) * 50 - Math.floor(Math.max(0, timeMs) / 5000) * 10) + (stars === 3 ? 250 : 0);
  return { stars, score, par, moves, withinPar: moves <= par, optimal: matrix.optimalCount };
}

export function buildDailyShareCard(dateStr, matrix, moves) {
  const sc = scoreRun(matrix, moves);
  const stars = "\u2605".repeat(sc.stars) + "\u2606".repeat(3 - sc.stars);
  // Spoiler-free: shows the calibrated result curtain, never the scrambled start.
  const curtain = matrix.start.map(() => "\u25C9".repeat(matrix.size).split("").join(" ")).join("\n");
  return [
    "GRIDFLIP \u00b7 DAILY SHUTTER " + dateStr,
    matrix.size + "\u00d7" + matrix.size + " \u00b7 ORTHOGONAL POLARITY",
    "FLIPS " + moves + " / PAR " + matrix.par + (sc.withinPar ? " \u2713" : ""),
    stars,
    curtain
  ].join("\n");
}

export function cellLabel(k) {
  return "R" + (k.r + 1) + "C" + (k.c + 1);
}
