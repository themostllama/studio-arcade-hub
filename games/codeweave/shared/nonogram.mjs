// CodeWeave — rules-based generative punch-card nonogram engine (zero AI).
// Isomorphic: runs in Node (server, tests) and the browser (served at /shared/nonogram.mjs).

export const UNKNOWN = 0;
export const FILLED = 1;
export const CROSSED = 2;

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

// ---------------------------------------------------------------- clues

export function runsOf(line) {
  const runs = [];
  let cur = 0;
  for (const v of line) {
    if (v) cur++;
    else if (cur) { runs.push(cur); cur = 0; }
  }
  if (cur) runs.push(cur);
  return runs.length ? runs : [0];
}

export function computeClues(mask) {
  const n = mask.length;
  const m = mask[0].length;
  const rows = mask.map((r) => runsOf(r));
  const cols = [];
  for (let c = 0; c < m; c++) cols.push(runsOf(mask.map((r) => r[c])));
  return { rows, cols, height: n, width: m };
}

// ---------------------------------------------------------------- line solver

// Enumerate every placement of the clue runs on a line that agrees with the known cells.
// known: -1 unknown, 1 filled, 0 empty.
export function enumerateLine(n, clues, known) {
  const runs = clues.length === 1 && clues[0] === 0 ? [] : clues;
  const out = [];
  const line = new Array(n).fill(0);
  const ok = (i, v) => known[i] === -1 || known[i] === v;
  function place(k, start) {
    if (k === runs.length) {
      for (let i = start; i < n; i++) {
        if (!ok(i, 0)) return;
        line[i] = 0;
      }
      out.push(line.slice());
      return;
    }
    let tail = 0;
    for (let j = k; j < runs.length; j++) tail += runs[j];
    tail += runs.length - k - 1;
    for (let s = start; s + tail <= n; s++) {
      let gapOk = true;
      for (let i = start; i < s; i++) if (!ok(i, 0)) { gapOk = false; break; }
      if (!gapOk) break; // a filled known cell before s can never be skipped
      let runOk = true;
      for (let i = s; i < s + runs[k]; i++) if (!ok(i, 1)) { runOk = false; break; }
      if (runOk && k < runs.length - 1 && s + runs[k] < n && !ok(s + runs[k], 0)) runOk = false;
      if (!runOk) continue;
      for (let i = start; i < s; i++) line[i] = 0;
      for (let i = s; i < s + runs[k]; i++) line[i] = 1;
      if (k < runs.length - 1) {
        line[s + runs[k]] = 0;
        place(k + 1, s + runs[k] + 1);
      } else {
        place(k + 1, s + runs[k]);
      }
    }
  }
  place(0, 0);
  return out;
}

// Intersect all valid placements: returns deduced line (-1 where undecided) or null on contradiction.
export function deduceLine(n, clues, known) {
  const placements = enumerateLine(n, clues, known);
  if (!placements.length) return null;
  const res = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const first = placements[0][i];
    if (placements.every((p) => p[i] === first)) res[i] = first;
  }
  return res;
}

// Deterministic line-propagation solver. Solves only by logic; never guesses.
export function solveByPropagation(rowClues, colClues) {
  const h = rowClues.length;
  const w = colClues.length;
  const grid = Array.from({ length: h }, () => new Array(w).fill(-1));
  let changed = true;
  let passes = 0;
  let deductions = 0;
  while (changed) {
    changed = false;
    passes++;
    for (let r = 0; r < h; r++) {
      const d = deduceLine(w, rowClues[r], grid[r]);
      if (!d) return { solved: false, contradiction: true, grid, passes, deductions };
      for (let c = 0; c < w; c++) {
        if (d[c] !== -1 && grid[r][c] === -1) { grid[r][c] = d[c]; changed = true; deductions++; }
      }
    }
    for (let c = 0; c < w; c++) {
      const col = grid.map((row) => row[c]);
      const d = deduceLine(h, colClues[c], col);
      if (!d) return { solved: false, contradiction: true, grid, passes, deductions };
      for (let r = 0; r < h; r++) {
        if (d[r] !== -1 && grid[r][c] === -1) { grid[r][c] = d[r]; changed = true; deductions++; }
      }
    }
    if (passes > h * w + 4) break;
  }
  let unknown = 0;
  for (const row of grid) for (const v of row) if (v === -1) unknown++;
  let consistent = unknown === 0;
  if (consistent) {
    for (let r = 0; r < h; r++) if (runsOf(grid[r]).join(",") !== rowClues[r].join(",")) consistent = false;
    for (let c = 0; c < w; c++) if (runsOf(grid.map((row) => row[c])).join(",") !== colClues[c].join(",")) consistent = false;
  }
  return { solved: consistent, contradiction: false, grid, passes, deductions, unknown, logicOnly: true };
}

// Count solutions by backtracking (used to prove uniqueness independently of propagation).
export function countSolutions(rowClues, colClues, limit = 2) {
  const h = rowClues.length;
  const w = colClues.length;
  let count = 0;
  const rows = [];
  function rec(r) {
    if (count >= limit) return;
    if (r === h) {
      for (let c = 0; c < w; c++) {
        if (runsOf(rows.map((row) => row[c])).join(",") !== colClues[c].join(",")) return;
      }
      count++;
      return;
    }
    const known = new Array(w).fill(-1);
    for (const cand of enumerateLine(w, rowClues[r], known)) {
      rows.push(cand);
      // partial column pruning
      let feasible = true;
      for (let c = 0; c < w && feasible; c++) {
        const partial = rows.map((row) => row[c]);
        if (r === h - 1) continue;
        // check partial runs cannot exceed clues
        const pr = runsOf(partial).filter((x, i, a) => !(i === a.length - 1 && partial[partial.length - 1] === 0));
        const clue = colClues[c];
        const closed = partial[partial.length - 1] === 0 ? pr : pr.slice(0, -1);
        for (let i = 0; i < closed.length; i++) if (closed[i] !== clue[i]) feasible = false;
        if (pr.length > clue.length) feasible = false;
        if (!feasible) break;
        if (partial[partial.length - 1] === 1 && pr[pr.length - 1] > (clue[pr.length - 1] ?? -1)) feasible = false;
      }
      if (feasible) rec(r + 1);
      rows.pop();
      if (count >= limit) return;
    }
  }
  rec(0);
  return count;
}

// ---------------------------------------------------------------- blueprint masks

function blank(n) { return Array.from({ length: n }, () => new Array(n).fill(0)); }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }
function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }

export const FAMILIES = {
  diamond(n, rng) {
    const g = blank(n);
    const c = (n - 1) / 2;
    const rad = c + (rng() < 0.5 ? 0.5 : 0);
    const hollow = rng() < 0.45;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = Math.abs(x - c) + Math.abs(y - c);
      if (d <= rad && (!hollow || d >= rad - 1.5)) g[y][x] = 1;
    }
    return g;
  },
  frame(n, rng) {
    const g = blank(n);
    const t = 1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (x < t || y < t || x >= n - t || y >= n - t) g[y][x] = 1;
    }
    if (n >= 7 && rng() < 0.6) {
      for (let y = 3; y < n - 3; y++) for (let x = 3; x < n - 3; x++) g[y][x] = 1;
    } else {
      const cx = Math.floor(n / 2);
      g[cx][cx] = 1;
      if (rng() < 0.5) { g[cx - 1][cx] = 1; g[cx + 1][cx] = 1; }
      else { g[cx][cx - 1] = 1; g[cx][cx + 1] = 1; }
    }
    return g;
  },
  cross(n, rng) {
    const g = blank(n);
    const a = Math.floor((n - 1) / 2);
    const thick = n >= 7 && rng() < 0.5 ? 2 : 1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if ((x >= a && x < a + thick) || (y >= a && y < a + thick)) g[y][x] = 1;
    }
    if (rng() < 0.5) for (let i = 0; i < n; i++) { g[i][i] = 1; g[i][n - 1 - i] = 1; }
    else { for (let i = 0; i < n; i++) { g[0][i] = 1; g[n - 1][i] = 1; } }
    return g;
  },
  chevron(n, rng) {
    const g = blank(n);
    const dir = rng() < 0.5 ? 1 : -1;
    const mid = (n - 1) / 2;
    // Plot the chevron as a connected plotter stroke: interpolate x between rows so
    // every column is crossed, then double the stroke for a drafted line weight.
    const xs = [];
    const minOff = n % 2 === 0 ? 0.5 : 0;
    for (let y = 0; y < n; y++)       xs.push(Math.round(((Math.abs(y - mid) - minOff) / (mid - minOff)) * (n - 1)));
    for (let y = 0; y < n; y++) {
      const pts = [xs[y]];
      if (y > 0) pts.push(xs[y - 1]);
      if (y < n - 1) pts.push(xs[y + 1]);
      const lo = Math.min(...pts), hi = Math.max(...pts);
      for (let x = lo; x <= Math.min(n - 1, hi + 1); x++) g[y][dir > 0 ? x : n - 1 - x] = 1;
    }
    for (let y = 0; y < n; y++) g[y][dir > 0 ? n - 1 : 0] = 1;
    return g;
  },
  stairs(n, rng) {
    const g = blank(n);
    const step = rng() < 0.5 ? 1 : 2;
    for (let y = 0; y < n; y++) {
      const reach = Math.min(n, Math.floor(y / step) + 1 + (step === 2 ? 1 : 0));
      for (let x = 0; x < reach; x++) g[y][x] = 1;
    }
    return g;
  },
  arrow(n, rng) {
    const g = blank(n);
    const c = Math.floor(n / 2);
    for (let y = 0; y < n; y++) {
      const half = y <= c ? y : 0;
      if (y <= c) for (let x = c - half; x <= c + half; x++) g[y][x] = 1;
    }
    const shaft = n >= 7 ? 1 : 0;
    for (let y = c; y < n; y++) for (let x = c - shaft; x <= c + shaft; x++) g[y][x] = 1;
    for (let x = 0; x < n; x++) g[n - 1][x] = rng() < 0.5 ? 1 : g[n - 1][x];
    return g;
  },
  brackets(n, rng) {
    const g = blank(n);
    const arm = Math.max(2, Math.floor(n / 3));
    for (let y = 0; y < n; y++) { g[y][0] = 1; g[y][n - 1] = 1; }
    for (let x = 0; x < arm; x++) { g[0][x] = 1; g[n - 1][x] = 1; g[0][n - 1 - x] = 1; g[n - 1][n - 1 - x] = 1; }
    const c = Math.floor(n / 2);
    for (let x = 1; x < n - 1; x++) if (rng() < 0.7) g[c][x] = 1;
    g[c][c] = 1;
    return g;
  },
  zigzag(n, rng) {
    const g = blank(n);
    const period = Math.max(2, Math.floor((n - 1) / 2));
    const xs = [];
    for (let y = 0; y < n; y++) {
      const phase = y % (period * 2);
      const t = phase < period ? phase / period : (period * 2 - phase) / period;
      xs.push(Math.round(t * (n - 2)));
    }
    for (let y = 0; y < n; y++) {
      const pts = [xs[y]];
      if (y > 0) pts.push(xs[y - 1]);
      if (y < n - 1) pts.push(xs[y + 1]);
      const lo = Math.min(...pts), hi = Math.max(...pts);
      for (let x = lo; x <= Math.min(n - 2, hi + 1); x++) g[y][x] = 1;
    }
    for (let y = 0; y < n; y++) if (y % 2 === 0) g[y][0] = 1; else g[y][n - 1] = 1;
    // registration notch breaks mirror ambiguity
    g[0][n - 1] = 1;
    return g;
  },
  lattice(n, rng) {
    const g = blank(n);
    const k = rng() < 0.5 ? 2 : 3;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (x % k === 0 || y % k === 0) g[y][x] = 1;
    }
    return g;
  },
  ring(n, rng) {
    const g = blank(n);
    const c = (n - 1) / 2;
    const outer = c + 0.4;
    const inner = Math.max(0.6, c - 1.6);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d <= outer && d >= inner) g[y][x] = 1;
    }
    if (rng() < 0.5) g[Math.round(c)][Math.round(c)] = 1;
    return g;
  },
  hourglass(n, rng) {
    const g = blank(n);
    const c = (n - 1) / 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (Math.abs(x - c) <= Math.abs(y - c) + 0.01) g[y][x] = 1;
    }
    return g;
  },
  gear(n, rng) {
    const g = blank(n);
    const c = Math.floor(n / 2);
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) g[y][x] = 1;
    for (let i = 0; i < n; i += 2) { g[0][i] = 1; g[n - 1][i] = 1; g[i][0] = 1; g[i][n - 1] = 1; }
    const hole = rng() < 0.6;
    if (hole) { g[c][c] = 0; if (n >= 8) { g[c][c - 1] = 0; g[c - 1][c] = 0; g[c - 1][c - 1] = 0; } }
    return g;
  }
};

export const FAMILY_NAMES = Object.keys(FAMILIES);

function transform(g, t) {
  const n = g.length;
  const out = blank(n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let yy = y, xx = x;
    if (t & 4) xx = n - 1 - xx;
    const r = t & 3;
    for (let k = 0; k < r; k++) { const tmp = xx; xx = n - 1 - yy; yy = tmp; }
    out[yy][xx] = g[y][x];
  }
  return out;
}

export function maskStats(g) {
  const n = g.length;
  let filled = 0;
  let emptyRows = 0;
  let emptyCols = 0;
  for (const row of g) {
    let s = 0;
    for (const v of row) { s += v; filled += v; }
    if (!s) emptyRows++;
  }
  for (let c = 0; c < n; c++) {
    let s = 0;
    for (let r = 0; r < n; r++) s += g[r][c];
    if (!s) emptyCols++;
  }
  return { filled, density: filled / (n * n), emptyRows, emptyCols };
}

function balanced(g) {
  const s = maskStats(g);
  return s.emptyRows === 0 && s.emptyCols === 0 && s.density >= 0.28 && s.density <= 0.9;
}

function key(g) { return g.map((r) => r.join("")).join("/"); }

// Try to repair a mask that the line solver cannot finish: flip one cell, keep balance, re-check.
function repair(g, rng) {
  const n = g.length;
  const cells = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) cells.push([y, x]);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  for (const [y, x] of cells) {
    const c = g.map((r) => r.slice());
    c[y][x] = c[y][x] ? 0 : 1;
    if (!balanced(c)) continue;
    const clues = computeClues(c);
    if (solveByPropagation(clues.rows, clues.cols).solved) return c;
  }
  return null;
}

export function generateBlueprint(seed, size, { family = null } = {}) {
  if (![5, 7, 8].includes(size)) throw new Error("size must be 5, 7 or 8");
  const base = typeof seed === "number" ? seed >>> 0 : hashString(String(seed));
  for (let attempt = 0; attempt < 120; attempt++) {
    const rng = mulberry32((base + Math.imul(attempt + 1, 0x9e3779b1)) >>> 0);
    // after 40 failed attempts with a requested family, fall back to any family
    const fam = family && attempt < 40 ? family : pick(rng, FAMILY_NAMES);
    let g = FAMILIES[fam](size, rng);
    g = transform(g, ri(rng, 0, 7));
    if (!balanced(g)) continue;
    const clues = computeClues(g);
    const proof = solveByPropagation(clues.rows, clues.cols);
    let mask = g;
    let repaired = false;
    if (!proof.solved) {
      mask = repair(g, rng);
      if (!mask) continue;
      repaired = true;
    }
    const finalClues = computeClues(mask);
    const finalProof = solveByPropagation(finalClues.rows, finalClues.cols);
    if (!finalProof.solved) continue;
    // the propagation result must equal the mask
    let same = true;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (finalProof.grid[y][x] !== mask[y][x]) same = false;
    if (!same) continue;
    return {
      size,
      family: fam,
      repaired,
      attempts: attempt + 1,
      mask,
      clues: finalClues,
      stats: maskStats(mask),
      proof: { passes: finalProof.passes, deductions: finalProof.deductions, logicOnly: true }
    };
  }
  throw new Error("Could not generate a solvable blueprint for seed " + seed);
}

// ---------------------------------------------------------------- modes

export const CAMPAIGN = [
  { id: 1, name: "Registration Mark", size: 5, family: "cross", seed: "cw-campaign-01", brief: "Learn the punch: a filled run is a cobalt block, a cross is a hole you leave alone." },
  { id: 2, name: "Bracket Plate", size: 5, family: "brackets", seed: "cw-campaign-02", brief: "Edge clues stack. Read the column numbers top to bottom." },
  { id: 3, name: "Diamond Die", size: 5, family: "diamond", seed: "cw-campaign-03", brief: "Symmetric dies decode from the middle outward." },
  { id: 4, name: "Stair Jig", size: 7, family: "stairs", seed: "cw-campaign-04", brief: "Seven columns. Long runs leave little slack — place them first." },
  { id: 5, name: "Chevron Guide", size: 7, family: "chevron", seed: "cw-campaign-05", brief: "Split clues (like 2 2) need at least one gap between runs." },
  { id: 6, name: "Ring Gauge", size: 7, family: "ring", seed: "cw-campaign-06", brief: "Hollow forms: cross the core once the rim is punched." },
  { id: 7, name: "Gear Blank", size: 8, family: "gear", seed: "cw-campaign-07", brief: "Eight-wide cards. Finish every line you can before moving on." },
  { id: 8, name: "Lattice Master", size: 8, family: "lattice", seed: "cw-campaign-08", brief: "The master card. Every deduction is forced — no guessing required." }
];

const cache = new Map();
function memo(k, fn) {
  if (!cache.has(k)) cache.set(k, fn());
  return cache.get(k);
}

function decorate(bp, extra) {
  return { ...bp, ...extra, par: parFor(bp) };
}

export function parFor(bp) {
  // Par = filled cells (minimum punches) — a clean decode punches each cobalt cell once.
  return bp.stats.filled;
}

export function getCampaignBlueprint(id) {
  const spec = CAMPAIGN.find((c) => c.id === Number(id));
  if (!spec) return null;
  return memo("c" + spec.id, () => decorate(generateBlueprint(spec.seed, spec.size, { family: spec.family }), {
    mode: "campaign", id: spec.id, key: "campaign:" + spec.id, name: spec.name, brief: spec.brief
  }));
}

export function getDailyBlueprint(dateStr = utcDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) throw new Error("date must be YYYY-MM-DD");
  return memo("d" + dateStr, () => {
    const seed = hashString("codeweave-daily::" + dateStr);
    const size = [5, 7, 7, 8][seed % 4];
    return decorate(generateBlueprint(seed, size), {
      mode: "daily", date: dateStr, key: "daily:" + dateStr, name: "Daily Card " + dateStr,
      brief: "One punch-card per UTC day. Same card for everyone."
    });
  });
}

export function getEndlessBlueprint(round = 1, seed = "deck") {
  const r = Math.max(1, Math.min(999, Math.floor(Number(round) || 1)));
  const s = String(seed || "deck").slice(0, 40);
  return memo("e" + r + ":" + s, () => {
    const size = r <= 3 ? 5 : r <= 8 ? 7 : 8;
    return decorate(generateBlueprint(hashString("codeweave-endless::" + s + "::" + r), size), {
      mode: "endless", round: r, seed: s, key: "endless:" + s + ":" + r, name: "Deck Card " + String(r).padStart(2, "0"),
      brief: size === 5 ? "Warm-up card." : size === 7 ? "Mid-deck card." : "Deep-deck 8×8 card."
    });
  });
}

// ---------------------------------------------------------------- play state helpers

export function emptyMarks(n) {
  return Array.from({ length: n }, () => new Array(n).fill(UNKNOWN));
}

export function isDecoded(marks, mask) {
  const n = mask.length;
  if (!Array.isArray(marks) || marks.length !== n) return false;
  for (let y = 0; y < n; y++) {
    if (!Array.isArray(marks[y]) || marks[y].length !== n) return false;
    for (let x = 0; x < n; x++) {
      if ((marks[y][x] === FILLED) !== (mask[y][x] === 1)) return false;
    }
  }
  return true;
}

export function lineSatisfied(marksLine, clue) {
  const filled = marksLine.map((v) => (v === FILLED ? 1 : 0));
  return runsOf(filled).join(",") === clue.join(",");
}

export function countMistakes(marks, mask) {
  let wrong = 0;
  for (let y = 0; y < mask.length; y++) for (let x = 0; x < mask.length; x++) {
    if (marks[y][x] === FILLED && mask[y][x] !== 1) wrong++;
  }
  return wrong;
}

export function scoreRun(bp, { punches = 0, mistakes = 0, hints = 0, timeMs = 0 } = {}) {
  const extra = Math.max(0, punches - bp.par);
  let stars = 3;
  if (mistakes > 0 || hints > 0 || extra > 0) stars = 2;
  if (mistakes >= 3 || hints >= 2 || extra >= Math.ceil(bp.par / 2)) stars = 1;
  const score = Math.max(100, 1000 + bp.size * 50 - mistakes * 120 - hints * 150 - extra * 20 - Math.floor(timeMs / 1000) * 2);
  return { stars, score, extra };
}

export function formatTime(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

// Spoiler-free share card: shows decode stats, never the blueprint.
export function buildDailyShareCard(dateStr, bp, { mistakes = 0, hints = 0, timeMs = 0, streak = 0 } = {}) {
  const lines = [];
  lines.push("CODEWEAVE ▦ DAILY CARD " + dateStr);
  lines.push(bp.size + "×" + bp.size + " punch-card · " + bp.family.toUpperCase() + " BLUEPRINT");
  const clean = mistakes === 0 && hints === 0;
  lines.push((clean ? "▰" : "▱").repeat(bp.size) + "  DECODED");
  lines.push("TIME " + formatTime(timeMs) + " · ERRORS " + mistakes + " · HINTS " + hints + (streak ? " · STREAK " + streak : ""));
  lines.push("Logic-only · zero guesses");
  return lines.join("\n");
}
